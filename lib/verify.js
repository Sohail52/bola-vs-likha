// Second look at the evidence. Document AI Extract tells us each detail and its page.
// A separate Document AI Parse job gives the full text of every page. A detail is only
// trusted if its words are really on the page it points to. If they are on another page,
// the reference is corrected. If they are on none, the detail is marked low and can
// never support a "matches" or "does not match" answer.
import { amount, frequency } from './facts.js';

export const plain = (s) => String(s ?? '').normalize('NFKC').replace(/<[^>]*>/g, ' ').toLowerCase()
  .replace(/(\d),(?=\d)/g, '$1').replace(/[^\p{L}\p{M}\p{N}./]+/gu, ' ').replace(/(?<!\d)[./]|[./](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();

const near = (text, label, value, span) => {
  for (const m of text.matchAll(label)) {
    if (value.test(text.slice(m.index + m[0].length, m.index + m[0].length + span))) return true;
  }
  return false;
};
const whole = (n) => new RegExp(`(?<![\\d.])${String(n).replace('.', '\\.')}(?:\\.0+)?(?![\\d]|\\.\\d)`);
const WORDS = { 10: 'ten', 15: 'fifteen', 30: 'thirty' };
const FREQ = { single: /single|one time|lump/, yearly: /(?<!half )(yearly|annual)/, half_yearly: /half yearly|semi annual/, quarterly: /quarterly/, monthly: /monthly/ };

/** Exact text, or nearly all of its four-word runs, so one misread letter does not fail it. */
function hasClause(text, value) {
  const v = plain(value);
  if (v.length < 12) return false;
  if (text.includes(v)) return true;
  const w = v.split(' ');
  if (w.length < 8) return false;
  const runs = w.slice(0, -3).map((_, i) => w.slice(i, i + 4).join(' '));
  if (runs.filter((r) => text.includes(r)).length / runs.length < 0.8) return false;
  // Numbers and negatives carry the meaning. In the same stretch of the page they must be
  // identical, so a dropped "not" or a changed year is never passed as evidence.
  const found = runs.map((r) => text.indexOf(r)).filter((i) => i >= 0);
  const mid = found.sort((x, y) => x - y)[found.length >> 1];
  const close = found.filter((i) => Math.abs(i - mid) < v.length * 1.5);
  const end = Math.max(...close);
  const part = text.slice(Math.min(...close), end + runs.find((r) => text.startsWith(r, end)).length);
  const weighty = (s) => s.split(' ').filter((x) => /\d/.test(x) || /^(no|not|never|non|only|without|nil)$/.test(x)).join(' ');
  return weighty(part) === weighty(v);
}

const FINDERS = {
  surrender: hasClause, returns: hasClause, loan: hasClause,
  product_type: (t, v) => ['insurance', 'assurance', 'annuity', 'endowment', 'ulip', 'deposit'].some((k) => plain(v).includes(k) && t.includes(k)),
  premium_amount: (t, v) => amount(v) && near(t, /premium|purchase price/g, whole(amount(v)), 120),
  premium_frequency: (t, v) => FREQ[frequency(v)] && (near(t, /mode|frequency|premium/g, FREQ[frequency(v)], 80) || near(t, FREQ_ANY, /premium/, 20) && FREQ[frequency(v)].test(t)),
  paying_term: (t, v) => near(t, /premium (paying|payment) (term|period)|period during which premium payable/g, whole(v), 60),
  policy_term: (t, v) => near(t, /policy term|term of (the )?policy/g, whole(v), 60),
  start_date: (t, v) => t.includes(plain(v)),
  maturity_date: (t, v) => t.includes(plain(v)),
  sum_assured: (t, v) => amount(v) && near(t, /sum assured/g, whole(amount(v)), 80),
  free_look: (t, v) => /free ?look|cooling|return|disagree/.test(t) && new RegExp(`(?<!\\d)(${v}|${WORDS[v] ?? v})( \\w+)? days`).test(t),
};
const FREQ_ANY = /single|yearly|annual|quarterly|monthly/g;

const middle = ([, y0, , y1]) => (y0 + y1) / 2;

/**
 * Document AI sometimes boxes the right word on the wrong table row: "years" from "20 years"
 * for a value of 10. Details with distinctive text (dates, amounts, "Yearly") show where the
 * rows really are, so a number's box that sits on another row is moved to its own. With too
 * few of them, or rows of uneven height, the box is left alone.
 */
function fixRows(facts, pages) {
  for (const page of pages) {
    for (const { text, region } of page.blocks) {
      const rows = [...text.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map((m) => plain(m[1]));
      if (rows.length < 3 || !region) continue;
      const tall = (region[3] - region[1]) / rows.length;
      const boxed = Object.entries(facts).flatMap(([key, f]) => {
        const r = f.region;
        if (!r || f.file !== page.file || f.page !== page.page) return [];
        if (r[3] - r[1] > 1.5 * tall || middle(r) < region[1] || middle(r) > region[3]) return [];
        const at = rows.flatMap((row, i) => (FINDERS[key](row, f.value) ? [i] : []));
        return at.length === 1 ? [{ f, row: at[0], y: middle(r) }] : [];
      });
      const sure = boxed.filter(({ f }) => typeof f.value === 'string' && rows.filter((row) => row.includes(plain(f.value))).length === 1);
      if (new Set(sure.map((s) => s.row)).size < 2) continue;
      const mean = (k) => sure.reduce((n, s) => n + s[k], 0) / sure.length;
      const row0 = mean('row'), y0 = mean('y');
      const step = sure.reduce((n, s) => n + (s.row - row0) * (s.y - y0), 0) / sure.reduce((n, s) => n + (s.row - row0) ** 2, 0);
      const line = (row) => y0 + (row - row0) * step;
      if (step < 0.5 * tall || step > 1.5 * tall || sure.some((s) => Math.abs(s.y - line(s.row)) > 0.3 * step)) continue;
      for (const { f, row, y } of boxed) {
        const by = line(row) - y;
        if (typeof f.value !== 'number' || Math.abs(by) < 0.6 * step) continue;
        // Start where the column's other values start, so the number is covered as well as its unit.
        f.region = [Math.min(f.region[0], ...sure.map((s) => s.f.region[0])), f.region[1] + by, f.region[2], f.region[3] + by];
      }
    }
  }
}

/** pages: [{ file, page, blocks: [{ text, region }] }] */
export function verify(facts, pages) {
  const all = pages.map((p) => ({ ...p, text: plain(p.blocks.map((b) => b.text).join(' ')) }));
  const out = {};
  for (const [key, fact] of Object.entries(facts)) {
    const find = FINDERS[key];
    const cited = all.find((p) => p.file === fact.file && p.page === fact.page);
    const hit = cited && find(cited.text, fact.value) ? cited : all.find((p) => find(p.text, fact.value));
    if (!hit) { out[key] = { ...fact, verified: false, low: true, region: null }; continue; }
    const block = hit.blocks.find((b) => find(plain(b.text), fact.value));
    out[key] = {
      ...fact, verified: true, file: hit.file, page: hit.page,
      region: hit === cited ? fact.region ?? block?.region ?? null : block?.region ?? null,
    };
  }
  fixRows(out, pages);
  // "No surrender value is available. However, in these cases..." The line alone would mislead.
  for (const key of ['surrender', 'returns', 'loan']) {
    const f = out[key];
    if (!f?.verified) continue;
    const { text } = all.find((p) => p.file === f.file && p.page === f.page);
    const v = plain(f.value), at = text.indexOf(v);
    if (at >= 0 && /^.{0,60}\b(however|except|provided that|unless|notwithstanding)\b/.test(text.slice(at + v.length))) f.exception = true;
  }
  // Many policies give 15 days, or 30 if bought online. Which one applies is not ours to guess.
  if (out.free_look?.verified) {
    const page = all.find((p) => p.file === out.free_look.file && p.page === out.free_look.page);
    const at = page.text.search(/free ?look|disagree|days/);
    const part = page.text.slice(Math.max(0, at - 200), at + 700);
    if (/\b(15|fifteen) days/.test(part) && /\b(30|thirty) days/.test(part)) out.free_look.ambiguous = true;
  }
  return out;
}

const SPACES = {
  premium_amount: /instal?lment premium|premium amount/, premium_frequency: /mode of (premium )?payment|mode of premium|premium mode|payment frequency/,
  paying_term: /premium (paying|payment) (term|period)/, policy_term: /policy term/, sum_assured: /(basic )?sum assured/,
};
const FILLED = /\d|\b(single|yearly|annual|annually|quarterly|monthly|half)\b/;

/**
 * Details the paper has a labelled space for, but which are empty, as in a sample policy.
 * Only tables and "Label:" lines count, and only when nothing that could be the value follows.
 */
export function blanks(facts, pages) {
  const out = {};
  for (const [key, label] of Object.entries(SPACES)) {
    if (facts[key]) continue;
    const found = [];
    for (const p of pages) {
      for (const b of p.blocks) {
        const text = b.text.replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
        // A schedule has several of these labels. A table of rates that mentions one of them is not a schedule.
        const table = /<table/i.test(b.text) && Object.values(SPACES).filter((l) => l.test(text)).length > 1;
        for (const m of text.matchAll(new RegExp(label.source, 'g'))) {
          const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
          // "Label:" or "Label (Rs.):" and then the next label, a line to write on, or nothing.
          if (!/^[^:.|]{0,20}(\(rs\.?\))?[^:.|]{0,20}(:|\|)/.test(rest) || (!table && !/^[^:]{0,20}:[\s._…-]*$/.test(rest))) continue;
          found.push({ filled: FILLED.test(rest.replace(/^[^:|]*[:|]/, '').split(':')[0]), file: p.file, page: p.page, region: b.region });
        }
      }
    }
    if (found.length && !found.some((x) => x.filled)) { const { filled, ...at } = found[0]; out[key] = at; }
  }
  return out;
}
