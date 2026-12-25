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
