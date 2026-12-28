// Shared by every API route: size limits, usage limits and error replies.
import { createHmac } from 'node:crypto';
import { count, store } from './counter.js';
import { SarvamError } from './sarvam.js';
import { tracked } from './usage.js';

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export class UserError extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }

const today = () => new Date().toISOString().slice(0, 10);
// The code changes every day. It is keyed with a server secret, because a plain hash of an address can be guessed back.
const SECRET = process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? process.env.NEON_DATABASE_URL ?? 'local';
const visitor = (request) => {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
  return createHmac('sha256', SECRET).update(today() + ip).digest('hex').slice(0, 16); // the address itself is never stored
};

/** Spend `by` units of a daily budget. Throws when it is used up. */
export async function spend(name, by, max) {
  if (await count(`bvl:day:${name}:${today()}`, by, 90_000) > max) throw new UserError('busy', 429);
}

async function limit(request, name, { minute, day, total, shared }, headers) {
  const who = visitor(request);
  const used = await count(`bvl:min:${name}:${who}:${Math.floor(Date.now() / 60_000)}`, 1, 120, { shared });
  headers.set('RateLimit-Remaining', String(Math.max(0, minute - used)));
  headers.set('X-Limit-Store', shared === false ? 'memory' : store);
  if (used > minute) throw new UserError('busy', 429);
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

/** limits: { minute, day, total, bytes, shared }. shared: false keeps a cheap, frequent route off the database. The handler gets (body, request). */
export const route = (name, limits, fn) => async (request) => {
  const headers = new Headers();
  const res = await handle(name, limits, fn, request, headers);
  for (const [k, v] of headers) res.headers.set(k, v);
  return res;
};

async function handle(name, limits, fn, request, headers) {
  try {
    sameSite(request);
    const body = limits.bytes ? await readBody(request, limits.bytes) : null;
    await limit(request, name, limits, headers);
    return await tracked(visitor(request), () => fn(body, request));
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.code }, e.status);
    if (e instanceof SyntaxError || e instanceof TypeError) return json({ error: 'general' }, 400);
    console.error(name, e.message);
    return json({ error: e instanceof SarvamError && e.status === 429 ? 'busy' : 'general' }, 502);
  }
}
