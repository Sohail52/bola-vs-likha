import { json, route, UserError } from '../lib/http.js';
import { speak } from '../lib/sarvam.js';
import { LANGS } from '../lib/text.js';

export const POST = route('speak', { minute: 6, day: 30, total: 150, bytes: 20_000 }, async (body) => {
  const { text, lang } = await body.json();
  if (typeof text !== 'string' || !text.trim() || text.length > 900 || !LANGS.includes(lang)) throw new UserError('general');
  return json({ audio: await speak(text, lang) });
});
