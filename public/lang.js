// Languages, shared by the landing page and the app.
export const NAMES = { 'hi-IN': 'हिन्दी', 'en-IN': 'English', 'bn-IN': 'বাংলা', 'gu-IN': 'ગુજરાતી', 'kn-IN': 'ಕನ್ನಡ', 'ml-IN': 'മലയാളം', 'mr-IN': 'मराठी', 'od-IN': 'ଓଡ଼ିଆ', 'pa-IN': 'ਪੰਜਾਬੀ', 'ta-IN': 'தமிழ்', 'te-IN': 'తెలుగు' };

/** The language chosen before, else the browser's, else Hindi. */
export function startLang() {
  try { const saved = localStorage.getItem('lang'); if (NAMES[saved]) return saved; } catch { /* private mode */ }
  for (const l of navigator.languages ?? []) {
    const code = l.slice(0, 2) === 'or' ? 'od' : l.slice(0, 2);
    if (NAMES[`${code}-IN`]) return `${code}-IN`;
  }
  return 'hi-IN';
}

const ENGLISH = { 'hi-IN': 'Hindi', 'en-IN': 'English', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam', 'mr-IN': 'Marathi', 'od-IN': 'Odia', 'pa-IN': 'Punjabi', 'ta-IN': 'Tamil', 'te-IN': 'Telugu' };
const COLUMNS = 2; // the same as in lang.css
const htmlLang = (code) => code.replace('od', 'or');

/** The language menu inside #lang. Calls pick(code) on a choice; set(code) shows the language in use. */
export function languageMenu(pick) {
  const box = document.getElementById('lang'), button = box.querySelector('button'), list = box.querySelector('ul'), current = document.getElementById('lang-now');
  const options = Object.entries(NAMES).map(([code, name]) => {
    const li = document.createElement('li');
    li.dataset.code = code;
    li.tabIndex = -1;
    li.setAttribute('role', 'option');
    li.append(Object.assign(document.createElement('b'), { lang: htmlLang(code), textContent: name }));
    if (name !== ENGLISH[code]) li.append(Object.assign(document.createElement('small'), { lang: 'en', textContent: ENGLISH[code] }));
    li.onclick = () => { close(true); pick(code); };
    return li;
  });
  list.append(...options);

  const close = (refocus = false) => {
    list.hidden = true;
    button.setAttribute('aria-expanded', false);
    if (refocus) button.focus();
  };
  const open = () => {
    list.hidden = false;
    button.setAttribute('aria-expanded', true);
    (options.find((o) => o.getAttribute('aria-selected') === 'true') ?? options[0]).focus();
  };
  button.onclick = () => (list.hidden ? open() : close());
  button.onkeydown = (e) => { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); open(); } };
  list.onkeydown = (e) => {
    const at = options.indexOf(document.activeElement), last = options.length - 1;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + COLUMNS, ArrowUp: at - COLUMNS, Home: 0, End: last }[e.key];
    if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') return close(true); // the browser then moves on from the button
    else if (e.key === 'Enter' || e.key === ' ') options[at]?.click();
    else if (to !== undefined) options[to]?.focus();
    else if (/^[a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      [...options.slice(at + 1), ...options.slice(0, at + 1)].find((o) => ENGLISH[o.dataset.code][0] === e.key.toUpperCase())?.focus();
    } else return;
    e.preventDefault();
  };
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) close(); });

  return {
    set(code) {
      current.textContent = NAMES[code];
      current.lang = htmlLang(code);
      for (const o of options) o.setAttribute('aria-selected', o.dataset.code === code);
    },
  };
}
