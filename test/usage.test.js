import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { FORGET, measure, record, tracked } from '../lib/usage.js';

const until = async (ok) => { for (let i = 0; i < 200 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 10)); };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const chat = { prompt_tokens: 1000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 400 } };

test('costs follow the published prices', () => {
  near(measure('Speech to text', 60).cost_inr, 0.49);
  near(measure('Bulbul v3', 1000).cost_inr, 3);
  near(measure('Translate', 500).cost_inr, 1);
  near(measure('Document AI Extract', 4).cost_inr + measure('Document AI Parse', 4).cost_inr, 6);
  near(measure('Sarvam 105B', chat).cost_inr, 0.006 + 0.0001 + 0.005); // cached tokens are not charged twice
  assert.equal(measure('Sarvam 105B', undefined).amount, 0, 'a reply without usage does not break');
});

test('each call is saved with its step and visitor, and old rows go', async () => {
  const db = new PGlite();
  const run = (text, values) => db.query(text, values);
  const answer = await tracked('abc', async () => {
    record('Hear the promise', 'Speech to text', 12);
    await Promise.all(Array.from({ length: 30 }, async () => { await null; record('Compare with the policy', 'Sarvam 105B', chat); }));
    setTimeout(() => record('Listen', 'Bulbul v3', 10), 30); // finishes after the answer
    return 'ok';
  }, run);
  assert.equal(answer, 'ok');
  const total = async () => (await db.query('SELECT count(*)::int AS n FROM bvl_usage').catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;
  await until(async () => await total() === 32);
  assert.equal(await total(), 32);
  const { rows } = await db.query("SELECT DISTINCT visitor, amount::int AS amount, tokens_in, tokens_cached, tokens_out FROM bvl_usage WHERE step = 'Compare with the policy'");
  assert.deepEqual(rows, [{ visitor: 'abc', amount: 1200, tokens_in: 1000, tokens_cached: 400, tokens_out: 200 }]);
  await db.query("UPDATE bvl_usage SET at = now() - interval '91 days' WHERE step = 'Listen'");
  await db.query(FORGET);
  assert.equal(await total(), 31);
  await db.close();
});

test('a broken or stuck database never reaches or slows the visitor', async () => {
  const work = async () => { record('Listen', 'Bulbul v3', 10); return 'ok'; };
  assert.equal(await tracked('a', work, () => Promise.reject(new Error('down'))), 'ok');
  assert.equal(await tracked('a', work, () => { throw new Error('down'); }), 'ok');
  const start = Date.now();
  assert.equal(await tracked('a', work, () => new Promise(() => {})), 'ok');
  assert.ok(Date.now() - start < 100);
  await assert.rejects(tracked('a', async () => { record('Listen', 'Bulbul v3', 10); throw new Error('mine'); }, () => Promise.reject(new Error('down'))), /mine/);
});

test('outside a request nothing is noted', () => { record('Listen', 'Bulbul v3', 10); });
