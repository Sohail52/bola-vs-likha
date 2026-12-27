import { json, route, UserError } from '../lib/http.js';
import { labelPromises } from '../lib/promises.js';
import { compare, needsClause } from '../lib/compare.js';
import { checkClauses } from '../lib/clauses.js';
import { parsedPages } from '../lib/sarvam.js';
import { SCHEMA } from '../lib/facts.js';

export const POST = route('compare', { minute: 6, day: 40, total: 600, bytes: 60_000 }, async (body) => {
  const { statement, facts, blanks, id } = await body.json();
  if (typeof statement !== 'string' || !statement.trim() || statement.length > 1500) throw new UserError('no_promise');
  if (!/^[0-9a-f-]{36}_[0-9a-f-]{36}$/.test(id ?? '')) throw new UserError('general');
  const known = {}, empty = {};
  for (const k of Object.keys(SCHEMA.properties)) {
    if (facts?.[k]?.value !== undefined) known[k] = facts[k];
    else if (blanks?.[k]) empty[k] = blanks[k];
  }
  // The page text is fetched again from Sarvam, so the browser never has to send it back.
  const [promises, pages] = await Promise.all([labelPromises(statement), parsedPages(id.split('_')[1])]);
  if (!promises.length) throw new UserError('no_promise');
  const open = promises.filter((p) => needsClause(p, known));
  const answers = await checkClauses(open.map((p) => p.claim), pages);
  const clauses = promises.map((p) => answers[open.indexOf(p)]);
  return json(compare(promises, known, { clauses, blanks: empty }));
});
