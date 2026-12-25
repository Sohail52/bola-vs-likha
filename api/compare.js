import { json, route, UserError } from '../lib/http.js';
import { labelPromises } from '../lib/promises.js';
import { compare } from '../lib/compare.js';
import { SCHEMA } from '../lib/facts.js';

export const POST = route('compare', { minute: 6, day: 40, total: 600, bytes: 60_000 }, async (body) => {
  const { statement, facts } = await body.json();
  if (typeof statement !== 'string' || !statement.trim() || statement.length > 1500) throw new UserError('no_promise');
  const known = {};
  for (const k of Object.keys(SCHEMA.properties)) if (facts?.[k]?.value !== undefined) known[k] = facts[k];
  const promises = await labelPromises(statement);
  if (!promises.length) throw new UserError('no_promise');
  return json(compare(promises, known));
});
