// The PDF report. Text is real, selectable text in the user's script.
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { locale, say } from './text.js';

const SCRIPTS = [
  ['Devanagari', /[\u0900-\u097F]/], ['Bengali', /[\u0980-\u09FF]/], ['Gurmukhi', /[\u0A00-\u0A7F]/],
  ['Gujarati', /[\u0A80-\u0AFF]/], ['Oriya', /[\u0B00-\u0B7F]/], ['Tamil', /[\u0B80-\u0BFF]/],
  ['Telugu', /[\u0C00-\u0C7F]/], ['Kannada', /[\u0C80-\u0CFF]/], ['Malayalam', /[\u0D00-\u0D7F]/],
];
const font = (name) => fileURLToPath(new URL(`../public/fonts/NotoSans${name}.ttf`, import.meta.url));
const INK = '#1c2440', MUTED = '#5b6275', RULE = '#cfd3dd';
const TONE = { mismatch: '#b3261e', unclear: '#8a5a00', not_found: '#5b6275', match: '#1d6b45' };
const clean = (v, max = 1200) => String(v ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u200B]/g, ' ').slice(0, max);

/** Split text into runs, each in one script, so every run gets a font that has its letters. */
export function runs(text) {
  const list = [];
  for (const ch of text) {
    const script = SCRIPTS.find(([, re]) => re.test(ch))?.[0] ?? (/[\u200c\u200d\u0964\u0965\s]/.test(ch) ? null : '');
    const last = list.at(-1);
    if (last && (script === null || script === last.script)) last.text += ch;
    else list.push({ script: script ?? '', text: ch });
  }
  return list;
}

export function makeReport({ lang, statement, result, translations = {}, isPdf }) {
  const L = locale(lang);
  const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 60, left: 50, right: 50 }, bufferPages: true, info: { Title: 'Bola vs Likha report' } });
  const done = new Promise((ok, bad) => {
    const parts = [];
    doc.on('data', (b) => parts.push(b)).on('end', () => ok(Buffer.concat(parts))).on('error', bad);
  });
  const width = doc.page.width - 100;

  const write = (text, { size = 10.5, color = INK, indent = 0, gap = 4 } = {}) => {
    if (doc.y > doc.page.height - 100) doc.addPage();
    const parts = runs(clean(text));
    doc.fontSize(size).fillColor(color);
    doc.y += size * 1.07; // fonts differ in height, so place every run on a shared baseline
    parts.forEach((p, i) => {
      doc.font(font(p.script));
      const opt = { width: width - indent, continued: i < parts.length - 1, lineGap: 2, baseline: 'alphabetic' };
      if (i === 0) doc.text(p.text, 50 + indent, doc.y, opt); else doc.text(p.text, opt);
    });
    doc.y += gap - size * 1.07;
  };
  const heading = (text) => {
    if (doc.y > doc.page.height - 160) doc.addPage();
    doc.y += 10;
    write(text, { size: 14, gap: 6 });
  };
  const rule = () => { doc.moveTo(50, doc.y).lineTo(50 + width, doc.y).lineWidth(0.7).strokeColor(RULE).stroke(); doc.y += 8; };
  const place = (e) => {
    if (isPdf) return e.page ? `${L['ui.page']} ${e.page}` : '';
    return Number.isInteger(e.file) ? `${L['ui.photo']} ${e.file + 1}` : '';
  };
  const evidence = (list) => {
    for (const e of list ?? []) {
      const ref = place(e);
      write(`${L['ui.written']}: ${e.label ? `${clean(e.label, 60)}: ${clean(e.value, 200)}` : `“${clean(e.value, 700)}”`}${ref ? `  (${ref})` : ''}`, { indent: 14, gap: 2 });
      const t = translations[e.value];
      if (t && lang !== 'en-IN') write(`${L['ui.meaning']}: ${clean(t, 900)}`, { indent: 14, color: MUTED, size: 9.5 });
    }
  };

  write('Bola vs Likha', { size: 11, color: MUTED, gap: 0 });
  write(L['ui.report_title'], { size: 20, gap: 2 });
  write(`${L['ui.date']}: ${new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}`, { color: MUTED });
  rule();
  write(L['ui.your_words'], { size: 9.5, color: MUTED, gap: 1 });
  write(`“${clean(statement, 3000)}”`, { gap: 6 });

  heading(L['ui.results']);
  result.checks.slice(0, 15).forEach((c, i) => {
    if (doc.y > doc.page.height - 170) doc.addPage();
    write(`${i + 1}. ${L[`ui.verdict.${c.verdict}`] ?? ''}`, { color: TONE[c.verdict] ?? INK, size: 11.5, gap: 1 });
    write(`${L['ui.said']}: “${c.quote}”`, { indent: 14, gap: 2 });
    evidence(c.evidence);
    write(say(lang, c.say), { indent: 14, gap: 6 });
    rule();
  });

  if (result.terms?.length) {
    heading(L['ui.terms']);
    for (const t of result.terms) {
      const refs = [...new Set((t.evidence ?? []).map(place).filter(Boolean))].join(', ');
      write(`•  ${say(lang, t.say)}${refs ? `  (${refs})` : ''}`, { gap: 3 });
    }
  }
  heading(L['ui.gaps']);
  if (!result.gaps?.length) write(L['ui.no_gaps']);
  for (const g of result.gaps ?? []) { write(`•  ${say(lang, g.say)}`, { gap: 2 }); evidence(g.evidence); }

  if (result.questions?.length) {
    heading(L['ui.questions']);
    result.questions.forEach((q, i) => write(`${i + 1}. ${say(lang, q)}${q.key === 'ask.other' && q.quote ? `  “${q.quote}”` : ''}`, { gap: 4 }));
  }
  doc.y += 8; rule();
  write(L['ui.disclaimer'], { size: 9, color: MUTED });

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font(font('')).fontSize(8.5).fillColor(MUTED).text(`${i + 1} / ${count}`, 50, doc.page.height - 36, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
