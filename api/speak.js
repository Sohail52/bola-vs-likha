import { json, route, UserError } from '../lib/http.js';
import { speak } from '../lib/sarvam.js';
import { LANGS } from '../lib/text.js';

export const POST = route('speak', 15, async (request) => {
  const { text, lang } = await request.json();
  if (typeof text !== 'string' || !text.trim() || text.length > 1500 || !LANGS.includes(lang)) throw new UserError('general');
  return json({ audio: await speak(text, lang) });
});
