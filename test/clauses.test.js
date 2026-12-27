import test from 'node:test';
import assert from 'node:assert/strict';
import { passages } from '../lib/clauses.js';
import { compare, needsClause } from '../lib/compare.js';
import { blanks } from '../lib/verify.js';

const page = (n, ...texts) => ({ file: 0, page: n, blocks: texts.map((text) => ({ text, region: [0, 0, 1, 1] })) });
// Wording from LIC's public sample policy for Dhan Sanchay.
const INCOME = 'Under Option A, Option C & Option D, Guaranteed Income Benefit shall remain constant during the Payout Period. Under Option B, Guaranteed Income Benefit shall be increased yearly by a simple rate of 5% per annum on completion of each year of Payout Period.';
const SCHEDULE = '<table><tr><td>Plan &amp; Policy Term:</td><td>Age of the Life Assured:</td></tr><tr><td>Premium Paying Term:</td><td>Whether age Admitted:</td></tr><tr><td>Mode of payment of premium:</td><td>Date of Issuance of Policy:</td></tr></table>';
const RATES = '<table><tr><td>Policy Year</td><td>Policy Term 10</td><td>15</td></tr><tr><td>1</td><td>0.00%</td><td>0.00%</td></tr></table>';

test('each sentence is its own line, with its page', () => {
  const list = passages([page(7, INCOME), page(4, SCHEDULE)]);
  const b = list.find((l) => l.text.startsWith('Under Option B'));
  assert.equal(b.page, 7); assert.ok(!b.text.includes('Option A'));
});
test('a bullet keeps the line it hangs from, and "this" keeps what it refers to', () => {
  const list = passages([page(1, 'The Guaranteed Surrender Value shall be:', '• After the third policy year: 90% of the Single Premium', 'The cover increases by 10% each year. This increase will stop after ten years.')]);
  assert.ok(list.some((l) => /^The Guaranteed Surrender Value shall be: • After.*90%/.test(l.text)));
  assert.ok(list.some((l) => /cover increases.*This increase will stop/.test(l.text)));
  const chain = passages([page(1, 'The amount paid on death stays equal at first. Thereafter, it increases by 10%. This increase stops in year fifteen.')]);
  assert.ok(chain.every((l) => l.text.includes('paid on death')));
});
test('empty spaces in a sample schedule are noticed, a filled one and a table of rates are not', () => {
  assert.deepEqual(Object.keys(blanks({}, [page(4, SCHEDULE), page(11, RATES)])).sort(), ['paying_term', 'policy_term', 'premium_frequency']);
  assert.equal(blanks({}, [page(4, SCHEDULE)]).paying_term.page, 4);
  const filled = SCHEDULE.replace('Whether age Admitted:', '10 years').replace('Date of Issuance of Policy:', 'Yearly');
  assert.deepEqual(Object.keys(blanks({}, [page(4, filled)])), ['policy_term']);
});
test('a promise about an empty space is "not clear", and is asked about once', () => {
  const empty = blanks({}, [page(4, SCHEDULE)]);
  const promises = [{ quote: 'I pay one premium only', type: 'pay_once' }, { quote: 'I pay for one year', type: 'pay_years', value: 1 }];
  const r = compare(promises, {}, { blanks: empty });
  assert.deepEqual(r.checks.map((c) => c.verdict), ['unclear', 'unclear']);
  assert.equal(r.checks[0].say.key, 'say.blank'); assert.equal(r.checks[0].evidence[0].page, 4);
  assert.equal(r.questions.filter((q) => q.key === 'ask.blank').length, 1);
  assert.ok(!r.questions.some((q) => /pay_once|pay_years|paying_term|premium_frequency|policy_term/.test(q.key)));
  assert.equal(compare(promises, {}).checks[0].verdict, 'not_found');
});
test('a policy line decides promises that no single detail can answer', () => {
  const other = { quote: 'Option B grows 5% a year', type: 'other', value: null };
  const evidence = [{ fact: 'clause', value: 'x', file: 0, page: 7 }];
  assert.equal(needsClause(other, {}), true);
  assert.equal(needsClause({ type: 'pay_once' }, {}), false);
  for (const v of ['match', 'mismatch', 'unclear', 'not_found']) {
    const r = compare([other], {}, { clauses: [{ verdict: v, evidence: v === 'not_found' ? [] : evidence }] });
    assert.equal(r.checks[0].verdict, v);
    assert.equal(r.checks[0].evidence.length, v === 'not_found' ? 0 : 1);
  }
});
test('the same subject is not asked about twice', () => {
  const r = compare([{ quote: 'a', type: 'pay_once' }, { quote: 'b', type: 'pay_years', value: 5 }, { quote: 'Same words.', type: 'other' }, { quote: 'same words', type: 'other' }], {});
  const keys = r.questions.map((q) => q.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!keys.includes('ask.pay_years') && !keys.includes('ask.gap.paying_term'));
});
