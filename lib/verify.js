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
