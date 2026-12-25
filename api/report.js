import { route, UserError } from '../lib/http.js';
import { makeReport } from '../lib/report.js';
import { LANGS } from '../lib/text.js';

export const POST = route('report', { minute: 6, day: 40, bytes: 200_000 }, async (raw) => {
  const body = await raw.json();
  if (!LANGS.includes(body.lang) || !Array.isArray(body.result?.checks)) throw new UserError('general');
  const pdf = await makeReport(body);
  return new Response(pdf, {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="bola-vs-likha-report.pdf"' },
  });
});
