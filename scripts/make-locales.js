// Translates public/locales/en-IN.json with Sarvam 105B. Run: npm run locales [lang ...]
// Hindi is corrected by hand, so it is only regenerated when named.
// Every line must keep its {placeholders}; lines that do not are retried, then reported.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chat } from '../lib/sarvam.js';
import { LANGS } from '../lib/text.js';

const NAMES = { 'hi-IN': 'Hindi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam', 'mr-IN': 'Marathi', 'od-IN': 'Odia', 'pa-IN': 'Punjabi (Gurmukhi script)', 'ta-IN': 'Tamil', 'te-IN': 'Telugu' };
const path = (l) => new URL(`../public/locales/${l}.json`, import.meta.url);
const en = JSON.parse(readFileSync(path('en-IN'), 'utf8'));
const marks = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();

async function batch(lang, entries) {
  const sys = `Translate the values of this JSON from English to simple, everyday spoken ${NAMES[lang]} that an elderly person with little schooling understands. Address the reader politely.
The text is from an app that compares what an insurance agent said with the policy paper. "agent", "policy", "premium", "FD", "PDF" stay as the commonly used loanwords in ${NAMES[lang]} script (FD and PDF may stay in Latin).
Keep keys unchanged. Keep placeholders such as {years} and {amount} exactly as they are. Keep negatives and conditions exact. Return ONLY the JSON object.`;
  const text = await chat('Translate the app wording', sys, JSON.stringify(Object.fromEntries(entries)), 8000);
  return JSON.parse(text.match(/\{[\s\S]*\}/)[0]);
}

async function make(lang) {
  // Lines already translated are kept. Use --all to redo everything.
  const done = !all && existsSync(path(lang)) ? JSON.parse(readFileSync(path(lang), 'utf8')) : {};
  for (let round = 0; round < 4; round++) {
    const todo = Object.entries(en).filter(([k]) => !done[k]);
    if (!todo.length) break;
    const groups = [];
    for (let i = 0; i < todo.length; i += 15) groups.push(todo.slice(i, i + 15));
    await Promise.all(groups.map(async (g) => {
      try {
        const r = await batch(lang, g);
        for (const [k, v] of g) if (typeof r[k] === 'string' && r[k].trim() && marks(r[k]) === marks(v)) done[k] = r[k].trim();
      } catch (e) { console.error(lang, 'retrying a group:', e.message.slice(0, 120)); }
    }));
  }
  const left = Object.keys(en).filter((k) => !done[k]);
  writeFileSync(path(lang), JSON.stringify(Object.fromEntries(Object.keys(en).filter((k) => done[k]).map((k) => [k, done[k]])), null, 1) + '\n');
  console.log(lang, Object.keys(done).length, 'lines', left.length ? `MISSING: ${left}` : '');
}

const all = process.argv.includes('--all');
const want = process.argv.slice(2).filter((a) => a !== '--all');
for (const l of LANGS.filter((l) => l !== 'en-IN' && (want.length ? want.includes(l) : l !== 'hi-IN'))) await make(l);
