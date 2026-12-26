import { NAMES, startLang } from './lang.js';

const select = document.getElementById('lang');

async function setLang(lang, save = true) {
  const words = await (await fetch(`/locales/${lang}.json`)).json();
  if (save) try { localStorage.setItem('lang', lang); } catch { /* private mode */ }
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = words[n.dataset.t] ?? n.textContent;
  dots.forEach((d, i) => d.setAttribute('aria-label', words[`land.said${i + 1}`]));
  select.value = lang;
  fit();
}

/* Some languages need more words. Shrink the big text a little until the page fits the window. */
function fit() {
  const root = document.documentElement, over = () => root.scrollHeight > innerHeight + 1;
  root.classList.remove('tight');
  root.style.setProperty('--k', 1);
  for (let k = 0.94; over() && k > 0.76; k -= 0.06) root.style.setProperty('--k', k);
  root.classList.toggle('tight', over());
}
addEventListener('resize', fit);
document.fonts.addEventListener('loadingdone', fit);

/* The demo plays the three promises once, then rests on the first. A tap takes over. */
const cases = [...document.querySelectorAll('.case')];
let timer;
const dots = cases.map((_, i) => {
  const d = Object.assign(document.createElement('button'), { type: 'button' });
  d.onclick = () => { clearTimeout(timer); show(i); };
  document.getElementById('dots').append(d);
  return d;
});
function show(i) {
  cases.forEach((c, n) => { c.classList.toggle('on', n === i); c.inert = n !== i; });
  dots.forEach((d, n) => d.setAttribute('aria-pressed', n === i));
}
function play(i = 0) {
  show(i % cases.length);
  if (i < cases.length) timer = setTimeout(play, 4800, i + 1);
}
document.querySelector('.stage').onclick = () => { clearTimeout(timer); show((cases.findIndex((c) => c.classList.contains('on')) + 1) % cases.length); };

for (const [value, textContent] of Object.entries(NAMES)) select.append(Object.assign(document.createElement('option'), { value, textContent }));
select.onchange = () => setLang(select.value);
await setLang(startLang(), false).catch(() => {});
if (matchMedia('(prefers-reduced-motion: reduce)').matches) show(0); else play();
