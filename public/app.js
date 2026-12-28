import { NAMES, startLang } from './lang.js';

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 4e6;
const state = { lang: 'hi-IN', words: {}, pages: [], result: null, statement: '', isPdf: false, meanings: {}, open: {}, recorder: null, audio: null };

const t = (key, params = {}) => (state.words[key] ?? '').replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
const say = (m) => t(m.key, m.params);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
class AppError extends Error { constructor(code) { super(code); this.code = code; } }
const message = (e) => t(`ui.err.${e.code}`) || t('ui.err.general');

async function api(name, body, { query = '', signal } = {}) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`/api/${name}${query}`, { signal, ...(body ? { method: 'POST', body: isForm ? body : JSON.stringify(body), headers: isForm ? {} : { 'Content-Type': 'application/json' } } : {}) });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new AppError('offline');
  }
  if (!res.ok) throw new AppError((await res.json().catch(() => ({}))).error ?? 'general');
  return res;
}
const call = async (...a) => (await api(...a)).json();

async function setLang(lang) {
  state.words = await (await fetch(`/locales/${lang}.json`)).json();
  state.lang = lang;
  try { localStorage.setItem('lang', lang); } catch { /* private mode */ }
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = t(n.dataset.t);
  $('mic-text').textContent = t(state.recorder ? 'ui.stop' : 'ui.record');
  if (state.stage) stage(state.stage, state.slow);
  stopAudio();
  drawPages();
  if (state.result) { drawResult(); explainClauses(); }
}

/* Speaking */
async function toggleMic() {
  if (state.recorder) return state.recorder.stop();
  $('error').textContent = '';
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { $('error').textContent = t('ui.err.mic'); return; }
  const rec = new MediaRecorder(stream), parts = [];
  state.recorder = rec;
  rec.ondataavailable = (e) => parts.push(e.data);
  const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), 29_000);
  const began = performance.now();
  rec.onstop = async () => {
    const seconds = (performance.now() - began) / 1000;
    clearTimeout(timer);
    stream.getTracks().forEach((x) => x.stop());
    state.recorder = null;
    mic(false);
    $('mic').disabled = true;
    $('mic-status').textContent = t('ui.transcribing');
    try {
      const type = (rec.mimeType || 'audio/webm').split(';')[0];
      const form = new FormData();
      form.append('audio', new File(parts, `promise.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`, { type }));
      form.append('lang', state.lang);
      form.append('seconds', seconds.toFixed(1));
      const { text } = await call('transcribe', form);
      $('statement').value = [$('statement').value.trim(), text].filter(Boolean).join(' ');
    } catch (e) { $('error').textContent = message(e); }
    $('mic-status').textContent = '';
    $('mic').disabled = false;
  };
  rec.start();
  mic(true);
}
function mic(on) {
  $('mic').setAttribute('aria-pressed', on);
  $('mic-text').textContent = t(on ? 'ui.stop' : 'ui.record');
  $('mic-status').textContent = on ? t('ui.listening') : '';
}

/* Pages */
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1800 / Math.max(img.width, img.height));
  const c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  return new File([blob], 'page.jpg', { type: 'image/jpeg' });
}
async function addFiles(list) {
  $('error').textContent = '';
  try {
    for (const f of list) {
      const pdf = f.type === 'application/pdf';
      const file = pdf ? f : await shrink(f);
      // A PDF is read on its own, so its page numbers stay correct.
      if (pdf || state.pages.some((p) => p.pdf)) { state.pages.forEach((p) => p.url && URL.revokeObjectURL(p.url)); state.pages = []; }
      state.pages = [...state.pages, { file, pdf, url: pdf ? null : URL.createObjectURL(file) }];
    }
  } catch { $('error').textContent = t('ui.err.files'); }
  drawPages();
}
function drawPages() {
  $('pages').replaceChildren(...state.pages.map((p, i) => {
    const label = p.pdf ? 'PDF' : `${t('ui.photo')} ${i + 1}`;
    const rm = el('button', { type: 'button', textContent: t('ui.remove') });
    rm.setAttribute('aria-label', `${t('ui.remove')}: ${label}`);
    rm.onclick = () => { if (p.url) URL.revokeObjectURL(p.url); state.pages = state.pages.filter((x) => x !== p); drawPages(); };
    return el('li', {}, p.pdf ? el('div', { className: 'pdf', textContent: 'PDF' }) : el('img', { src: p.url, alt: label }), el('div', { textContent: p.pdf ? p.file.name : label }), rm);
  }));
}

/* Comparing */
const STAGES = ['sending', 'reading', 'comparing'];
/** Each stage is shown only when that work has really started. */
function stage(name, slow = false) {
  Object.assign(state, { stage: name, slow });
  $('loading').dataset.stage = name ?? '';
  if (!name) return;
  $('load-title').textContent = t(`ui.load.${name}`);
  $('load-note').textContent = t(slow ? 'ui.load.long' : 'ui.load.wait');
  [...$('stages').children].forEach((li, i) => { li.className = i < STAGES.indexOf(name) ? 'done' : i === STAGES.indexOf(name) ? 'now' : ''; });
}
function view(id) {
  for (const s of ['input', 'loading', 'results']) $(s).hidden = s !== id;
  scrollTo(0, 0);
}
const pause = (ms, signal) => new Promise((ok, no) => {
  const timer = setTimeout(ok, ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); no(new DOMException('stopped', 'AbortError')); }, { once: true });
});

async function readPolicy(signal) {
  const form = new FormData();
  state.pages.forEach((p) => form.append('pages', p.file));
  const { id } = await call('policy', form, { signal });
  stage('reading');
  const started = Date.now();
  for (let failed = 0; ;) {
    await pause(2000, signal);
    if (Date.now() - started > 120_000) throw new AppError('slow');
    if (Date.now() - started > 25_000 && !state.slow) stage('reading', true);
    try {
      const r = await call('policy', null, { query: `?id=${id}`, signal });
      if (r.done) return { id, facts: r.facts, blanks: r.blanks };
      failed = 0;
    } catch (e) {
      // One lost request on a weak connection should not throw away the whole reading.
      if (!['offline', 'general'].includes(e.code) || ++failed > 3) throw e;
    }
  }
}

async function run() {
  if (state.stage) return;
  $('error').textContent = '';
  const statement = $('statement').value.trim();
  const fail = (code) => { $('error').textContent = t(`ui.err.${code}`); };
  if (!statement) return fail('no_promise');
  if (!state.pages.length || state.pages.length > 8 || state.pages.reduce((n, p) => n + p.file.size, 0) > MAX_BYTES) return fail('files');
  const job = state.job = new AbortController();
  stage('sending');
  view('loading');
  $('loading').focus({ preventScroll: true });
  try {
    // After an error in the last step, the same pages are not sent and read again.
    if (state.read?.pages !== state.pages) state.read = { pages: state.pages, ...await readPolicy(job.signal) };
    stage('comparing');
    const { id, facts, blanks } = state.read;
    const note = setTimeout(() => stage('comparing', true), 25_000);
    try { state.result = await call('compare', { statement, facts, blanks, id }, { signal: job.signal }); } finally { clearTimeout(note); }
    state.statement = statement;
    state.isPdf = state.pages[0].pdf;
    state.meanings = {};
    state.open = {};
    for (const d of document.querySelectorAll('[data-wide]')) d.open = wide.matches;
    drawResult();
    view('results');
    $('results-title').focus({ preventScroll: true });
    explainClauses();
  } catch (e) {
    view('input');
    if (e.name !== 'AbortError') {
      $('error').textContent = message(e);
      $('error').scrollIntoView({ block: 'center' });
    } else $('go').focus();
  }
  stage(null);
}

const place = (e) => (state.isPdf ? (e.page ? `${t('ui.page')} ${e.page}` : '') : Number.isInteger(e.file) ? `${t('ui.photo')} ${e.file + 1}` : '');
const wide = matchMedia('(min-width: 34.01rem)');
const quoted = (s) => `“${s}”`;
// Short values such as "Yearly" are already explained by the verdict sentence.
const isClause = (e) => typeof e.value === 'string' && e.value.length > 25;

const sameSpot = (a, b) => a.file === b.file && String(a.region) === String(b.region);

function clause(e, withPhoto = true) {
  const box = el('div', { className: 'clause' }, el('p', {}, e.label ? `${e.label}: ${e.value}` : quoted(e.value), ' ', el('span', { className: 'ref', textContent: place(e) })));
  const m = state.meanings[state.lang]?.[e.value];
  if (m) box.append(el('p', { className: 'meaning', textContent: `${t('ui.meaning')}: ${m}` }));
  if (withPhoto && !state.isPdf && e.region && state.pages[e.file]?.url) box.append(crop(e));
  return box;
}
/** The lines from the paper, folded on phones so the answers can be read quickly. The first one starts open. */
function proof(c, i) {
  if (!c.evidence.length) return null;
  const d = el('details', { className: 'proof', open: state.open[i] ?? (wide.matches || i === 0) }, el('summary', { textContent: t('ui.see_line') }),
    ...c.evidence.map((e, n) => clause(e, !c.evidence.slice(n + 1).some((x) => sameSpot(x, e)))));
  d.ontoggle = () => { state.open[i] = d.open; };
  return d;
}
/** Shows the line itself, cut from the user's own photo. */
function crop(e) {
  const c = el('canvas');
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', place(e));
  const img = new Image();
  img.onload = () => {
    const [x0, y0, x1, y1] = e.region, W = img.naturalWidth, H = img.naturalHeight;
    const padY = 0.025 * H, left = Math.max(0, Math.min(x0, 0.08) * W), right = Math.min(W, Math.max(x1 * W + 20, 0.9 * W));
    const top = Math.max(0, y0 * H - padY), bottom = Math.min(H, y1 * H + padY);
    c.width = right - left; c.height = bottom - top;
    const g = c.getContext('2d');
    g.drawImage(img, left, top, c.width, c.height, 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#ffe08a';
    g.fillRect(x0 * W - left - 4, y0 * H - top - 3, (x1 - x0) * W + 8, (y1 - y0) * H + 6);
  };
  img.src = state.pages[e.file].url;
  return c;
}

const headline = () => {
  const n = state.result.counts;
  const checked = n.mismatch + n.match, total = checked + n.unclear + n.not_found;
  return n.mismatch ? t('sum.mismatch', { n: n.mismatch }) : checked === total ? t('sum.all_match') : t('sum.no_mismatch');
};

function drawResult() {
  const r = state.result;
  $('summary').textContent = headline();
  const order = { mismatch: 0, unclear: 1, not_found: 2, match: 3 };
  $('checks').replaceChildren(...[...r.checks].sort((a, b) => order[a.verdict] - order[b.verdict]).map((c, i) =>
    el('article', { className: `check ${c.verdict}` },
      el('p', { className: 'verdict', textContent: t(`ui.verdict.${c.verdict}`) }),
      el('div', { className: 'pair' },
        el('div', { className: 'said' }, el('span', { className: 'tag', textContent: t('ui.said') }), el('p', { textContent: quoted(c.quote) })),
        el('div', { className: 'written' }, el('span', { className: 'tag', textContent: t('ui.written') }),
          el('p', { className: 'answer', textContent: say(c.say) }), proof(c, i))))));
  $('questions').replaceChildren(...r.questions.map((q) => el('li', {}, say(q), q.quote ? ` ${quoted(q.quote)}` : '')));
  $('gaps').replaceChildren(...(r.gaps.length ? r.gaps.map((g) => el('li', {}, say(g.say), ...g.evidence.map((e) => clause(e, false)))) : [el('li', { textContent: t('ui.no_gaps') })]));
  $('terms').replaceChildren(...r.terms.map((x) => el('li', {}, say(x.say), ' ', el('span', { className: 'ref', textContent: [...new Set(x.evidence.map(place).filter(Boolean))].join(', ') }))));
}

async function explainClauses() {
  const lang = state.lang, result = state.result;
  if (lang === 'en-IN' || state.meanings[lang]) return;
  const texts = [...new Set([...result.checks, ...result.gaps].flatMap((c) => c.evidence).filter(isClause).map((e) => e.value))].slice(0, 8);
  if (!texts.length) return;
  try {
    const r = await call('translate', { texts, lang });
    state.meanings[lang] = Object.fromEntries(texts.map((x, i) => [x, r.texts[i]]).filter(([, v]) => v));
    if (state.lang === lang && state.result === result) drawResult();
  } catch { /* the original line is still shown */ }
}

/* Listening and the report */
function stopAudio() { state.audio?.pause(); state.audio = null; $('listen').textContent = t('ui.listen'); }
async function listen() {
  if (state.audio) return stopAudio();
  const r = state.result;
  $('error2').textContent = '';
  $('listen').disabled = true;
  $('listen').textContent = t('ui.preparing');
  try {
    const bad = r.checks.filter((c) => c.verdict === 'mismatch').map((c) => say(c.say));
    const text = [headline(), ...new Set(bad), ...(r.questions.length ? [t('sum.see_questions')] : [])].join(' ').slice(0, 900);
    const lang = state.lang, { audio } = await call('speak', { text, lang });
    if (lang === state.lang && state.result === r) {
      state.audio = new Audio(`data:audio/mpeg;base64,${audio}`);
      state.audio.onended = stopAudio;
      await state.audio.play();
      $('listen').textContent = t('ui.stop');
    }
  } catch (e) { stopAudio(); $('error2').textContent = message(e); }
  $('listen').disabled = false;
}
async function download() {
  $('error2').textContent = '';
  $('download').disabled = true;
  $('download').textContent = t('ui.preparing');
  try {
    const res = await api('report', { lang: state.lang, statement: state.statement, result: state.result, translations: state.meanings[state.lang] ?? {}, isPdf: state.isPdf });
    const url = URL.createObjectURL(await res.blob());
    el('a', { href: url, download: 'bola-vs-likha-report.pdf' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) { $('error2').textContent = message(e); }
  $('download').textContent = t('ui.download');
  $('download').disabled = false;
}

async function sample() {
  $('statement').value = t('ui.sample_statement');
  const files = await Promise.all([1, 2].map(async (n) => new File([await (await fetch(`/samples/policy-${n}.jpg`)).blob()], `policy-${n}.jpg`, { type: 'image/jpeg' })));
  state.pages = [];
  await addFiles(files);
}
function again() {
  stopAudio();
  state.pages.forEach((p) => p.url && URL.revokeObjectURL(p.url));
  Object.assign(state, { pages: [], result: null, statement: '', meanings: {} });
  $('statement').value = '';
  drawPages();
  view('input');
}

$('lang').append(...Object.entries(NAMES).map(([v, n]) => el('option', { value: v, textContent: n })));
$('lang').onchange = (e) => setLang(e.target.value);
$('mic').onclick = toggleMic;
$('files').onchange = $('camera').onchange = async (e) => { await addFiles([...e.target.files]); e.target.value = ''; };
$('go').onclick = run;
$('cancel').onclick = () => state.job?.abort();
$('listen').onclick = listen;
$('download').onclick = download;
$('again').onclick = again;
$('sample').onclick = sample;
const first = startLang();
$('lang').value = first;
await setLang(first);
if (new URLSearchParams(location.search).has('sample')) sample();
