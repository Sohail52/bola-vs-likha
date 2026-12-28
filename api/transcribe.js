import { json, route, UserError } from '../lib/http.js';
import { transcribe } from '../lib/sarvam.js';
import { LANGS } from '../lib/text.js';

export const POST = route('transcribe', { minute: 8, day: 40, total: 600, bytes: 2.5e6 }, async (body) => {
  const form = await body.formData();
  const audio = form.get('audio'), lang = form.get('lang');
  if (!(audio instanceof File) || !audio.size || !LANGS.includes(lang)) throw new UserError('general');
  const said = Number(form.get('seconds')); // timed by the browser, only for the usage record
  const seconds = said > 0 && said <= 30 ? said : 30;
  const text = (await transcribe(audio, lang, seconds)).trim();
  if (!text) throw new UserError('empty_speech');
  return json({ text });
});
