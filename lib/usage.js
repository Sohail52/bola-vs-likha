// What each Sarvam call used and about what it cost, for the owner's private Grafana dashboard.
// Only numbers, the step's name and the daily visitor code are saved: never voice, policy text or addresses.
// Saving happens after the answer is sent, and a failure here never reaches the visitor.
import { AsyncLocalStorage } from 'node:async_hooks';
import { waitUntil } from '@vercel/functions';
import { query, soon } from './counter.js';

export const USAGE_TABLE = `CREATE TABLE IF NOT EXISTS bvl_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  step text NOT NULL, product text NOT NULL, visitor text NOT NULL,
  amount numeric NOT NULL, unit text NOT NULL,
  tokens_in integer, tokens_cached integer, tokens_out integer,
  cost_inr numeric NOT NULL)`;
export const SAVE = `INSERT INTO bvl_usage (at, step, product, visitor, amount, unit, tokens_in, tokens_cached, tokens_out, cost_inr)
  SELECT at, step, product, visitor, amount, unit, tokens_in, tokens_cached, tokens_out, cost_inr
  FROM json_to_recordset($1::json) AS r(at timestamptz, step text, product text, visitor text, amount numeric, unit text,
    tokens_in integer, tokens_cached integer, tokens_out integer, cost_inr numeric)`;
export const FORGET = "DELETE FROM bvl_usage WHERE at < now() - interval '90 days'";

// Rupees for one unit, pay as you go, without GST. Checked on 28 Dec 2026:
// https://docs.sarvam.ai/api/getting-started/pricing.md
const PRICE = {
  'Speech to text': ['seconds', 0.49 / 60],
  'Bulbul v3': ['characters', 3 / 1000],
  Translate: ['characters', 2 / 1000],
  'Document AI Extract': ['pages', 1], // "basic" mode, the default
  'Document AI Parse': ['pages', 0.5],
};
const CHAT = { in: 10 / 1e6, cached: 0.25 / 1e6, out: 25 / 1e6 };

/** The numbers to save for one call. `used` is an amount, or the `usage` object of a chat reply. */
export function measure(product, used) {
  if (product in PRICE) {
    const [unit, price] = PRICE[product];
    return { product, amount: used, unit, cost_inr: used * price };
  }
  const tokens_in = used?.prompt_tokens ?? 0, tokens_out = used?.completion_tokens ?? 0;
  const tokens_cached = used?.prompt_tokens_details?.cached_tokens ?? 0; // already counted in prompt_tokens
  return {
    product, amount: tokens_in + tokens_out, unit: 'tokens', tokens_in, tokens_cached, tokens_out,
    cost_inr: (tokens_in - tokens_cached) * CHAT.in + tokens_cached * CHAT.cached + tokens_out * CHAT.out,
  };
}

let ready;
async function save(rows, run) {
  try {
    ready ??= run(USAGE_TABLE, []);
    await soon(ready);
    await soon(run(SAVE, [JSON.stringify(rows)]));
    if (Math.random() < 0.01) await soon(run(FORGET, []));
  } catch (e) {
    ready = undefined;
    console.error('usage:', e.code ?? '', String(e.message).slice(0, 120));
  }
}

const current = new AsyncLocalStorage();
const BATCH = 25; // a long comparison saves as it goes, so a timeout does not lose everything

function flush(ctx) {
  if (!ctx.rows.length) return;
  try { waitUntil(save(ctx.rows.splice(0), ctx.run)); } catch (e) { console.error('usage:', e.message); }
}

/** Note one finished call. Outside a visitor's request, such as in a script, it does nothing. */
export function record(step, product, used) {
  const ctx = current.getStore();
  if (!ctx?.run) return;
  try {
    ctx.rows.push({ at: new Date().toISOString(), step, visitor: ctx.visitor, ...measure(product, used) });
    if (ctx.ended || ctx.rows.length >= BATCH) flush(ctx);
  } catch (e) { console.error('usage:', e.message); }
}

/** Run a request so that every Sarvam call inside it is noted under this visitor. */
export async function tracked(visitor, fn, run = query) {
  const ctx = { visitor, run, rows: [], ended: false };
  try { return await current.run(ctx, fn); } finally { ctx.ended = true; flush(ctx); }
}
