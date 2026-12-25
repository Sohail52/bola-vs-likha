// Small helpers shared by the API routes.
import { SarvamError } from './sarvam.js';

export const json = (data, status = 200) => Response.json(data, { status });
export class UserError extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }

// Best-effort limit per visitor, so one person cannot spend all the credits.
// It is per server instance, not a global guarantee.
const hits = new Map();
function limit(request, name, max) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
  const key = `${name}:${ip}`, now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= max) throw new UserError('busy', 429);
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(key, recent);
}

export const route = (name, max, fn) => async (request) => {
  try {
    limit(request, name, max);
    return await fn(request);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.code }, e.status);
    console.error(name, e.message);
    return json({ error: e instanceof SarvamError && e.status === 429 ? 'busy' : 'general' }, 502);
  }
};
