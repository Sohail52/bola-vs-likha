import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compare } from '../lib/compare.js';
import { amount, frequency, toFacts } from '../lib/facts.js';
import { parsePromises } from '../lib/promises.js';
import { LANGS } from '../lib/text.js';
import { makeReport, runs } from '../lib/report.js';

const F = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value, confidence: 0.95, low: false, file: 0, page: 1 }]));
const paper = F({
  product_type: 'Life Insurance', premium_amount: 'Rs. 50,000', premium_frequency: 'Yearly', paying_term: 10, policy_term: 20,
  start_date: '01/12/2026', maturity_date: '01/12/2046', sum_assured: 'Rs. 5,00,000', free_look: 30,
  surrender: 'The Policy shall acquire a Surrender Value only after premiums for at least one full Policy Year have been paid.',
  returns: 'Future bonuses are not guaranteed and depend on the experience of the Company.',
});
const verdict = (type, value = null, facts = paper) => compare([{ quote: 'q', type, value }], facts).checks[0].verdict;

test('false promises do not match', () => {
  for (const t of ['is_deposit', 'pay_once', 'withdraw_anytime', 'returns_guaranteed']) assert.equal(verdict(t), 'mismatch', t);
  assert.equal(verdict('premium_amount', 5000), 'mismatch');
  assert.equal(verdict('pay_frequency', 'monthly'), 'mismatch');
  assert.equal(verdict('pay_years', 5), 'mismatch');
});
test('true promises match', () => {
  assert.equal(verdict('premium_amount', 50000), 'match');
  assert.equal(verdict('pay_frequency', 'yearly'), 'match');
  assert.equal(verdict('pay_years', '10'), 'match');
  assert.equal(verdict('policy_years', 20), 'match');
  assert.equal(verdict('free_look', 30), 'match');
  assert.equal(verdict('pay_once', null, F({ premium_frequency: 'Single premium' })), 'match');
});
test('nothing is assumed when the paper is silent', () => {
  for (const t of ['is_deposit', 'pay_once', 'premium_amount', 'pay_years', 'withdraw_anytime', 'returns_guaranteed', 'payout_amount', 'loan']) {
    assert.equal(verdict(t, 1, {}), 'not_found', t);
  }
  assert.equal(verdict('other'), 'not_found');
});
test('ambiguous wording is unclear, not a verdict', () => {
  assert.equal(verdict('withdraw_anytime', null, F({ surrender: 'Surrender is subject to the rules of the Company.' })), 'unclear');
  assert.equal(verdict('returns_guaranteed', null, F({ returns: 'Guaranteed additions accrue; bonuses are not guaranteed.' })), 'unclear');
  assert.equal(verdict('payout_amount', 500000), 'unclear');
  assert.equal(verdict('loan', null, F({ loan: 'Loans may be granted after two years.' })), 'unclear');
});
test('poorly read facts never give a firm verdict', () => {
  const f = structuredClone(paper); f.premium_frequency.low = true;
  assert.equal(verdict('pay_once', null, f), 'unclear');
});
test('gaps list what is missing, vague or in conflict', () => {
  const f = structuredClone(paper);
  delete f.free_look; f.maturity_date.value = '01/12/2041'; f.surrender.value = 'Surrender may be allowed subject to conditions.';
  const { gaps, questions } = compare([], f);
  assert.deepEqual(gaps.map((g) => g.kind).sort(), ['conflict', 'missing', 'vague']);
  assert.ok(questions.some((q) => q.key === 'ask.gap.free_look'));
  assert.equal(compare([], paper).gaps.length, 0);
});
test('total premium is worked out in code', () => {
  assert.equal(compare([], paper).terms.find((t) => t.say.key === 'term.total').say.params.amount, '₹5,00,000');
});
test('amounts and frequencies are parsed', () => {
  assert.equal(amount('Rs. 5,00,000/-'), 500000);
  assert.equal(amount('2.5 lakh'), 250000);
  assert.equal(frequency('Half-Yearly'), 'half_yearly');
  assert.equal(frequency('Annual'), 'yearly');
});
test('page references come from the renamed uploads', () => {
  const f = toFacts({ result: { free_look: 30, loan: null }, annotations: { free_look: { confidence: 0.4, sources: [{ filename: '2.jpg', page_num: 1 }] } } });
  assert.equal(f.free_look.file, 2); assert.equal(f.free_look.low, true); assert.equal(f.loan, undefined);
});
test('unknown labels from the model become "other"', () => {
  assert.equal(parsePromises('ok {"promises":[{"quote":"x","type":"made_up"}]}')[0].type, 'other');
  assert.equal(parsePromises('no json'), null);
});
test('every language has every line, with its placeholders', () => {
  const read = (l) => JSON.parse(readFileSync(new URL(`../public/locales/${l}.json`, import.meta.url)));
  const en = read('en-IN'), marks = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const l of LANGS) { const d = read(l); for (const k in en) { assert.ok(d[k], `${l} ${k}`); assert.equal(marks(d[k]), marks(en[k]), `${l} ${k}`); } }
});
test('no translation changes a number', () => {
  const read = (l) => JSON.parse(readFileSync(new URL(`../public/locales/${l}.json`, import.meta.url)));
  const zero = [0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
  const nums = (s) => (s.replace(/\p{Nd}/gu, (d) => { const c = d.codePointAt(0), z = zero.find((x) => c >= x && c < x + 10); return z ? c - z : d; }).replace(/,/g, '').match(/\d+/g) ?? []).sort().join();
  const en = read('en-IN');
  for (const l of LANGS) { const d = read(l); for (const k in en) assert.equal(nums(d[k]), nums(en[k]), `${l} ${k}: ${d[k]}`); }
});
test('every message the engine can send exists in English', () => {
  const en = JSON.parse(readFileSync(new URL('../public/locales/en-IN.json', import.meta.url)));
  const src = readFileSync(new URL('../lib/compare.js', import.meta.url), 'utf8') + "'say.clause.match' 'say.clause.mismatch' 'say.clause.unclear' 'ask.clause.mismatch' 'ask.clause.unclear'";
  for (const [, k] of src.matchAll(/'((?:say|term|gap|ask)\.[\w.]+)'/g)) assert.ok(en[k], k);
});
test('the PDF is made in every language', async () => {
  const result = compare([{ quote: 'यह FD जैसा है', type: 'is_deposit', value: null }], paper);
  for (const lang of LANGS) {
    const pdf = await makeReport({ lang, statement: 'यह FD जैसा है', result });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  }
  assert.deepEqual(runs('यह FD है।').map((r) => r.script), ['Devanagari', '', 'Devanagari']);
});
test('real LIC Jeevan Amar wording: a plan that pays nothing back', () => {
  const lic = F({ surrender: 'No surrender value will be available under this Plan.', loan: 'No loan will be available under this policy',
    returns: 'No Maturity Benefit shall be payable on the Life Assured surviving the stipulated Date of Maturity.', product_type: 'Life Term Assurance Plan' });
  const key = (type) => compare([{ quote: 'q', type, value: 1 }], lic).checks[0];
  assert.equal(key('withdraw_anytime').say.key, 'say.withdraw_anytime.never');
  assert.equal(key('returns_guaranteed').say.key, 'say.no_maturity');
  assert.equal(key('payout_amount').say.key, 'say.no_maturity');
  for (const t of ['is_deposit', 'loan', 'withdraw_anytime', 'payout_amount']) assert.equal(key(t).verdict, 'mismatch', t);
});
test('wording from a paper tried on the live app: a wait before withdrawal, and a named maturity amount', () => {
  const f = F({ surrender: 'Withdrawals allowed anytime after 1 year, with guaranteed returns.', sum_assured: '₹10,00,000',
    returns: 'Maturity Benefit: On completion of 15 years, total benefit of ₹10,00,000 will be paid.' });
  assert.equal(verdict('withdraw_anytime', null, f), 'mismatch');
  assert.equal(verdict('payout_amount', 1000000, f), 'match');
  assert.equal(verdict('payout_amount', 2000000, f), 'mismatch');
  assert.equal(verdict('returns_guaranteed', null, f), 'unclear');
  assert.equal(verdict('withdraw_anytime', null, F({ surrender: 'You can withdraw at any time.' })), 'unclear');
});
