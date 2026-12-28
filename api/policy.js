// POST pages to start reading; GET ?id= until it is done.
import { json, route, spend, UserError } from '../lib/http.js';
import { extractResults, extractStatus, parsedPages, startExtract, startParse } from '../lib/sarvam.js';
import { SCHEMA, toFacts } from '../lib/facts.js';
import { checkUpload } from '../lib/upload.js';
import { blanks, verify } from '../lib/verify.js';

const PAGES_PER_DAY = 250; // across all visitors, about ₹1.50 a page
const ended = (s) => ['completed', 'partially_completed', 'failed', 'rejected'].includes(s);
const worked = (s) => s === 'completed' || s === 'partially_completed';

export const POST = route('policy', { minute: 3, day: 12, bytes: 4.3e6 }, async (body) => {
  const { files, pages } = await checkUpload((await body.formData()).getAll('pages'));
  await spend('pages:all', pages, PAGES_PER_DAY);
  return json({ id: (await Promise.all([startExtract(files, SCHEMA, pages), startParse(files, pages)])).join('_') });
});

export const GET = route('policy-status', { minute: 90, shared: false }, async (_, request) => {
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}_[0-9a-f-]{36}$/.test(id)) throw new UserError('general');
  const [extract, parse] = id.split('_');
  const [a, b] = await Promise.all([extractStatus(extract), extractStatus(parse)]);
  if (!ended(a) || !ended(b)) return json({ done: false });
  // Without the page text nothing can be checked, so ask for better pages instead of guessing.
  if (!worked(a) || !worked(b)) throw new UserError('read');
  const [result, pages] = await Promise.all([extractResults(extract), parsedPages(parse)]);
  const facts = verify(toFacts(result), pages);
  if (!Object.keys(facts).length) throw new UserError('read');
  return json({ done: true, facts, blanks: blanks(facts, pages) });
});
