// Shared by every API route: size limits, usage limits and error replies.
import { createHash } from 'node:crypto';
import { SarvamError } from './sarvam.js';

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export class UserError extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }

/* Counters live in Redis when it is connected, so they hold across all server instances.
   Without it they live in memory: still useful, but each instance counts alone. */
const memory = new Map();
function countInMemory(key, by, ttl) {
  const now = Date.now();
  if (memory.size > 5000) for (const [k, v] of memory) if (v.until < now) memory.delete(k);
  const old = memory.get(key);
  const entry = old && old.until > now ? old : { n: 0, until: now + ttl * 1000 };
  entry.n += by;
  memory.set(key, entry);
  return entry.n;
}
async function count(key, by, ttl) {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return countInMemory(key, by, ttl);
  try {
    const res = await fetch(`${url}/pipeline`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000),
      body: JSON.stringify([['INCRBY', key, by], ['EXPIRE', key, ttl, 'NX']]),
    });
    const n = (await res.json())[0]?.result;
    if (typeof n !== 'number') throw new Error('unexpected reply');
    return n;
  } catch (e) {
    console.error('limit store:', e.message);
    return countInMemory(key, by, ttl);
  }
}

const today = () => new Date().toISOString().slice(0, 10);
const visitor = (request) => {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
  return createHash('sha256').update(today() + ip).digest('hex').slice(0, 16); // the address itself is never stored
};

/** Spend `by` units of a daily budget. Throws when it is used up. */
export async function spend(name, by, max) {
  if (await count(`bvl:day:${name}:${today()}`, by, 90_000) > max) throw new UserError('busy', 429);
}

async function limit(request, name, { minute, day, total }) {
  const who = visitor(request);
  if (await count(`bvl:min:${name}:${who}:${Math.floor(Date.now() / 60_000)}`, 1, 120) > minute) throw new UserError('busy', 429);
  if (day) await spend(`${name}:${who}`, 1, day);
  if (total) await spend(`${name}:all`, 1, total);
}

/** Read the body ourselves, so an oversized one is dropped before it is all in memory. */
async function readBody(request, max) {
  if (Number(request.headers.get('content-length') ?? 0) > max) throw new UserError('files', 413);
  const parts = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > max) throw new UserError('files', 413);
    parts.push(chunk);
  }
  return new Response(Buffer.concat(parts), { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } });
}

/** Other websites must not use our API from their visitors' browsers. */
function sameSite(request) {
  const origin = request.headers.get('origin');
  if (origin && URL.canParse(origin) && new URL(origin).host !== request.headers.get('host')) throw new UserError('general', 403);
}

/** limits: { minute, day, total, bytes }. The handler gets (body, request). */
export const route = (name, limits, fn) => async (request) => {
  try {
    sameSite(request);
    const body = limits.bytes ? await readBody(request, limits.bytes) : null;
    await limit(request, name, limits);
    return await fn(body, request);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.code }, e.status);
    if (e instanceof SyntaxError || e instanceof TypeError) return json({ error: 'general' }, 400);
    console.error(name, e.message);
    return json({ error: e instanceof SarvamError && e.status === 429 ? 'busy' : 'general' }, 502);
  }
};
