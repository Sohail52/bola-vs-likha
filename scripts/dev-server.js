// Local server only. It must not be named server.js in the root: Vercel would run it as the whole site.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';

const ROOT = join(import.meta.dirname, '../public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const API = new Set(['transcribe', 'policy', 'compare', 'translate', 'speak', 'report']);

// Same as "cleanUrls" in vercel.json: /check is check.html.
const page = (p) => (p === '/' ? 'index.html' : extname(p) ? p : `${p}.html`);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const name = url.pathname.match(/^\/api\/(\w+)$/)?.[1];
  if (name && API.has(name)) {
    const handler = (await import(`../api/${name}.js`))[req.method];
    if (!handler) return res.writeHead(405).end();
    const hasBody = req.method !== 'GET';
    const r = await handler(new Request(url, { method: req.method, headers: req.headers, ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const file = normalize(join(ROOT, page(decodeURIComponent(url.pathname))));
  if (!file.startsWith(ROOT)) return res.writeHead(404).end();
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(data);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(process.env.PORT ?? 3000, () => console.log(`http://localhost:${process.env.PORT ?? 3000}`));
