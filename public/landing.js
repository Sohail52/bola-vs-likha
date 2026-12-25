import { NAMES, startLang } from './lang.js';

const select = document.getElementById('lang'), names = document.getElementById('names');

async function setLang(lang, save = true) {
  const words = await (await fetch(`/locales/${lang}.json`)).json();
  if (save) try { localStorage.setItem('lang', lang); } catch { /* private mode */ }
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = words[n.dataset.t] ?? n.textContent;
  select.value = lang;
  for (const b of names.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.lang === lang);
}

for (const [code, name] of Object.entries(NAMES)) {
  select.append(Object.assign(document.createElement('option'), { value: code, textContent: name }));
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: name, lang: code });
  b.dataset.lang = code;
  b.onclick = () => setLang(code);
  const li = document.createElement('li');
  li.append(b);
  names.append(li);
}
select.onchange = () => setLang(select.value);
setLang(startLang(), false);
