import { json, route, UserError } from '../lib/http.js';
import { transcribe } from '../lib/sarvam.js';
import { LANGS } from '../lib/text.js';

export const POST = route('transcribe', 10, async (request) => {
  const form = await request.formData();
  const audio = form.get('audio'), lang = form.get('lang');
  if (!(audio instanceof File) || audio.size > 4e6 || !LANGS.includes(lang)) throw new UserError('general');
  const text = (await transcribe(audio, lang)).trim();
  if (!text) throw new UserError('empty_speech');
  return json({ text });
});
