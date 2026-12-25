// POST pages to start reading; GET ?id= until it is done.
import { json, route, UserError } from '../lib/http.js';
import { extractResults, extractStatus, startExtract } from '../lib/sarvam.js';
import { SCHEMA, toFacts } from '../lib/facts.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

export const POST = route('policy', 5, async (request) => {
  const files = (await request.formData()).getAll('pages');
  const size = files.reduce((n, f) => n + (f.size ?? 0), 0);
  if (!files.length || files.length > 8 || size > 4.2e6 || files.some((f) => !EXT[f.type])) throw new UserError('files');
  // Renamed so page references work, and so no personal file name is sent on.
  const pages = files.map((f, i) => new File([f], `${i}.${EXT[f.type]}`, { type: f.type }));
  return json({ id: await startExtract(pages, SCHEMA) });
});

export const GET = route('policy-status', 60, async (request) => {
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new UserError('general');
  const status = await extractStatus(id);
  if (status === 'failed' || status === 'rejected') throw new UserError('read');
  if (status !== 'completed' && status !== 'partially_completed') return json({ done: false });
  const facts = toFacts(await extractResults(id));
  if (!Object.keys(facts).length) throw new UserError('read');
  return json({ done: true, facts });
});
