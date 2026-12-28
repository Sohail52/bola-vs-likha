// Usage counters. They live in Postgres (Neon) when it is connected, so they hold across all
// server instances. Without it, or if it is down, they live in memory and each instance counts alone.
import { neon } from '@neondatabase/serverless';

export const TABLE = `CREATE TABLE IF NOT EXISTS bvl_limits (
  key text PRIMARY KEY, n integer NOT NULL, until timestamptz NOT NULL)`;
export const ADD = `INSERT INTO bvl_limits AS l (key, n, until)
  VALUES ($1, $2::int, now() + make_interval(secs => $3::int))
  ON CONFLICT (key) DO UPDATE SET
    n = CASE WHEN l.until < now() THEN excluded.n ELSE l.n + excluded.n END,
    until = CASE WHEN l.until < now() THEN excluded.until ELSE l.until END
  RETURNING n`;
export const CLEAN = 'DELETE FROM bvl_limits WHERE until < now()';

const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? process.env.NEON_DATABASE_URL;
export let query = null;
try { if (url) query = ((sql) => (text, values) => sql.query(text, values))(neon(url)); } catch { console.error('counter: the database address is not valid'); }

/** 'shared', 'memory' (no address set) or 'memory-fallback' (address set, database not answering). */
export let store = query ? 'shared' : 'memory';

const memory = new Map();
function inMemory(key, by, ttl) {
  const now = Date.now();
  if (memory.size > 5000) for (const [k, v] of memory) if (v.until < now) memory.delete(k);
  const old = memory.get(key);
  const entry = old && old.until > now ? old : { n: 0, until: now + ttl * 1000 };
  entry.n += by;
  memory.set(key, entry);
  return entry.n;
}

/** Give up on the database after five seconds. */
export const soon = (p) => {
  let timer;
  return Promise.race([p, new Promise((_, no) => { timer = setTimeout(() => no(new Error('too slow')), 5000); })]).finally(() => clearTimeout(timer));
};
let ready;

/** Add `by` to a counter that lasts `ttl` seconds. Returns the new total. */
export async function count(key, by, ttl, { shared = true } = {}) {
  if (!shared || !query) return inMemory(key, by, ttl);
  try {
    ready ??= query(TABLE, []);
    await soon(ready);
    const rows = await soon(query(ADD, [key, by, ttl]));
    store = 'shared';
    if (Math.random() < 0.01) query(CLEAN, []).catch(() => {});
    return Number(rows[0].n);
  } catch (e) {
    ready = undefined;
    store = 'memory-fallback';
    console.error('counter:', e.code ?? '', e.message.slice(0, 120));
    return inMemory(key, by, ttl);
  }
}
