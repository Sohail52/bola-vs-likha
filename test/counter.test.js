import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { ADD, CLEAN, TABLE, count } from '../lib/counter.js';

test('the counter SQL works on real Postgres', async () => {
  const db = new PGlite();
  await db.query(TABLE); await db.query(TABLE);
  const add = async (k, by, ttl) => (await db.query(ADD, [k, by, ttl])).rows[0].n;
  assert.equal(await add('a', 1, 60), 1);
  assert.equal(await add('a', 5, 60), 6);
  assert.equal(await add('b', 2, 60), 2);
  await db.query("UPDATE bvl_limits SET until = now() - interval '1 second' WHERE key = 'a'");
  assert.equal(await add('a', 3, 60), 3, 'an expired count starts again');
  await db.query("UPDATE bvl_limits SET until = now() - interval '1 second' WHERE key = 'b'");
  await db.query(CLEAN);
  assert.equal((await db.query('SELECT count(*)::int AS c FROM bvl_limits')).rows[0].c, 1);
  await db.close();
});
test('without a database it counts in memory', async () => {
  assert.equal(await count('m', 1, 60), 1); assert.equal(await count('m', 2, 60), 3);
});
