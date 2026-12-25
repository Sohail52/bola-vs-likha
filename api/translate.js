// Puts the policy's own lines into the user's language. The original is always shown beside it.
import { json, route, UserError } from '../lib/http.js';
import { translate } from '../lib/sarvam.js';
import { LANGS } from '../lib/text.js';

const digits = (s) => (s.normalize('NFKC').replace(/\p{Nd}/gu, (d) => {
  let zero = d.codePointAt(0);
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && d.codePointAt(0) - zero < 9) zero--;
  return String(d.codePointAt(0) - zero);
}).match(/\d+/g) ?? []).sort().join();

export const POST = route('translate', { minute: 6, day: 40, total: 200, bytes: 20_000 }, async (body) => {
  const { texts, lang } = await body.json();
  if (!Array.isArray(texts) || texts.length > 4 || !LANGS.includes(lang)) throw new UserError('general');
  const out = await Promise.all(texts.map(async (t) => {
    const s = String(t).slice(0, 700);
    try {
      const r = await translate(s, lang);
      return digits(r) === digits(s) ? r : null; // a changed number is worse than no translation
    } catch { return null; }
  }));
  return json({ texts: out });
});
