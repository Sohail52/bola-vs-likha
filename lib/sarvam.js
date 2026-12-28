// Thin client for the Sarvam APIs this app uses.
import { strFromU8, unzipSync } from 'fflate';
import { record } from './usage.js';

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

/** Saaras: speech (up to 30 seconds) to text. `seconds` is only for the usage record. */
export async function transcribe(file, lang, seconds) {
  const form = new FormData();
  form.append('file', file, file.name || 'promise.webm');
  form.append('model', 'saaras:v4');
  form.append('language_code', lang);
  const r = await call('/speech-to-text', { method: 'POST', body: form });
  record('Hear the promise', 'Speech to text', seconds);
  return r.transcript ?? '';
}

/** Bulbul: text to speech. Returns base64 MP3. */
export async function speak(text, lang) {
  const r = await call('/text-to-speech', json({
    text, target_language_code: lang, model: 'bulbul:v3', speaker: 'priya', output_audio_codec: 'mp3',
  }));
  record('Listen', 'Bulbul v3', [...text].length);
  return r.audios[0];
}

/** Sarvam Translate: used only for the policy's own lines. */
export async function translate(text, lang) {
  const r = await call('/translate', json({
    input: text, source_language_code: 'en-IN', target_language_code: lang, model: 'sarvam-translate:v1',
  }));
  record('Translate policy lines', 'Translate', [...text].length);
  return r.translated_text;
}

/** Sarvam 105B, served by Token Factory (v2). Reasoning is off unless asked for: most of these are short labelling jobs. `step` names the job in the usage record. */
export async function chat(step, system, user, maxTokens = 3000, effort = 'none') {
  const body = json({
    model: 'sarvam-105b', temperature: 0, max_tokens: maxTokens, reasoning_effort: effort,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  });
  for (let wait = 1500; ; wait *= 2) {
    try {
      const r = await call('/v2/chat/completions', body);
      record(step, 'Sarvam 105B', r.usage);
      return r.choices[0].message.content ?? '';
    } catch (e) {
      if (e.status !== 429 || wait > 12_000) throw e; // busy for a moment: wait and try again, four times at most
      await new Promise((ok) => setTimeout(ok, wait + Math.random() * 500));
    }
  }
}

const pagesForm = (files) => {
  const form = new FormData();
  for (const f of files) form.append('file', f, f.name);
  form.append('language', 'en-IN');
  return form;
};

/** Document AI Parse: the full text of every page, used to check the evidence. */
export async function startParse(files, pages) {
  const form = pagesForm(files);
  form.append('output_format', 'md');
  const { job_id } = await call('/doc-ai/v1/job/parse', { method: 'POST', body: form });
  record('Read the full pages', 'Document AI Parse', pages);
  return job_id;
}

/** Returns [{ file, page, blocks: [{ text, region }] }]. */
export async function parsedPages(id) {
  const { url } = await call(`/doc-ai/v1/job/${id}/download-url`);
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new SarvamError(res.status, 'page text download failed');
  const zip = unzipSync(new Uint8Array(await res.arrayBuffer()), { filter: (f) => /page_\d+\.json$/.test(f.name) });
  return Object.entries(zip).map(([name, data]) => {
    const p = JSON.parse(strFromU8(data));
    return { file: Number.parseInt(name, 10), page: p.page_num, blocks: (p.blocks ?? []).map((b) => ({ text: b.text ?? '', region: b.bbox_norm ?? null })) };
  });
}

/** Document AI Extract: start reading the policy's details. */
export async function startExtract(files, schema, pages) {
  const form = pagesForm(files);
  form.append('schema', JSON.stringify(schema));
  const { job_id } = await call('/doc-ai/v1/job/extract', { method: 'POST', body: form });
  record('Read the policy details', 'Document AI Extract', pages);
  return job_id;
}

export const extractStatus = async (id) => (await call(`/doc-ai/v1/job/${id}/status`)).status;
export const extractResults = (id) => call(`/doc-ai/v1/job/${id}/results`);
