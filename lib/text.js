import { readFileSync } from 'node:fs';

export const LANGS = ['hi-IN', 'en-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'];
const cache = {};

export function locale(lang) {
  if (!LANGS.includes(lang)) throw new Error('Unknown language');
  return (cache[lang] ??= JSON.parse(readFileSync(new URL(`../public/locales/${lang}.json`, import.meta.url), 'utf8')));
}

export const fill = (s, params = {}) => s.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
export const say = (lang, m) => fill(locale(lang)[m.key] ?? locale('en-IN')[m.key] ?? '', m.params);
