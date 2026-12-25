// Thin client for the Sarvam APIs this app uses.
const BASE = 'https://api.sarvam.ai';

export class SarvamError extends Error {
  constructor(status, detail) {
    super(`Sarvam API ${status}: ${detail}`);
    this.status = status;
  }
}

async function call(path, init = {}) {
  const key = process.env.SARVAM_API_KEY;
  if (!key) throw new SarvamError(500, 'SARVAM_API_KEY is not set');
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'api-subscription-key': key, ...init.headers },
    signal: AbortSignal.timeout(50_000),
  });
  const text = await res.text();
  if (!res.ok) throw new SarvamError(res.status, text.slice(0, 300));
  return JSON.parse(text);
}

const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Saaras: speech (up to 30 seconds) to text. */
export async function transcribe(file, lang) {
  const form = new FormData();
  form.append('file', file, file.name || 'promise.webm');
  form.append('model', 'saaras:v4');
  form.append('language_code', lang);
  return (await call('/speech-to-text', { method: 'POST', body: form })).transcript ?? '';
}

/** Bulbul: text to speech. Returns base64 MP3. */
export async function speak(text, lang) {
  const r = await call('/text-to-speech', json({
    text, target_language_code: lang, model: 'bulbul:v3', speaker: 'priya', output_audio_codec: 'mp3',
  }));
  return r.audios[0];
}

/** Sarvam Translate: used only for the policy's own lines. */
export async function translate(text, lang) {
  const r = await call('/translate', json({
    input: text, source_language_code: 'en-IN', target_language_code: lang, model: 'sarvam-translate:v1',
  }));
  return r.translated_text;
}

/** Sarvam 105B. Reasoning is off: these are short labelling jobs. */
export async function chat(system, user, maxTokens = 3000) {
  const r = await call('/v1/chat/completions', json({
    model: 'sarvam-105b', temperature: 0, max_tokens: maxTokens, reasoning_effort: null,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  }));
  return r.choices[0].message.content ?? '';
}

/** Document AI: start reading the policy. */
export async function startExtract(files, schema) {
  const form = new FormData();
  for (const f of files) form.append('file', f, f.name);
  form.append('schema', JSON.stringify(schema));
  form.append('language', 'en-IN');
  return (await call('/doc-ai/v1/job/extract', { method: 'POST', body: form })).job_id;
}

export const extractStatus = async (id) => (await call(`/doc-ai/v1/job/${id}/status`)).status;
export const extractResults = (id) => call(`/doc-ai/v1/job/${id}/results`);
