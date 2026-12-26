import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { verify } from '../lib/verify.js';
import { compare } from '../lib/compare.js';
import { checkUpload } from '../lib/upload.js';
import { route, json } from '../lib/http.js';

const fact = (value, file = 0, page = 1) => ({ value, confidence: 0.95, low: false, file, page, region: [0, 0, 1, 1] });
const page = (file, n, ...texts) => ({ file, page: n, blocks: texts.map((text, i) => ({ text, region: [0, i / 10, 1, (i + 1) / 10] })) });
const RULE = 'The Policy shall acquire a Surrender Value only after premiums for at least one full Policy Year have been paid.';
const pages = [
  page(0, 1, '<table><tr><td>Premium Paying Term</td><td>10 years</td></tr><tr><td>Mode of Premium Payment</td><td>Yearly</td></tr><tr><td>Instalment Premium</td><td>Rs. 50,000</td></tr><tr><td>Policy Term</td><td>20 years</td></tr></table>'),
  page(0, 2, '4. Premium.', `7. Surrender. ${RULE}`),
];

test('a line that is on the cited page is kept', () => {
  const f = verify({ surrender: fact(RULE, 0, 2), paying_term: fact(10), premium_amount: fact('Rs. 50,000'), premium_frequency: fact('Yearly'), policy_term: fact(20) }, pages);
  for (const k in f) { assert.equal(f[k].verified, true, k); assert.equal(f[k].low, false, k); }
});
test('a wrong page reference is corrected, and so is the highlight', () => {
  const f = verify({ surrender: fact(RULE, 0, 1) }, pages);
  assert.equal(f.surrender.page, 2); assert.deepEqual(f.surrender.region, [0, 0.1, 1, 0.2]);
});
test('a line that is on no page cannot support a verdict', () => {
  const f = verify({ surrender: fact('Surrender is not allowed at any time under this policy whatsoever by anyone.'), paying_term: fact(12), premium_frequency: fact('Monthly') }, pages);
  for (const k in f) assert.equal(f[k].low, true, k);
  const said = (type, value = null) => compare([{ quote: 'q', type, value }], f).checks[0].verdict;
  assert.equal(said('withdraw_anytime'), 'unclear'); assert.equal(said('pay_years', 5), 'unclear'); assert.equal(said('pay_once'), 'unclear');
});
test('a dropped "not" or a changed number is caught, even in a long clause', () => {
  const line = 'Bonuses under this participating policy will be declared each year on the basis of the valuation carried out by the Company and are not guaranteed for any of the 12 years that remain, as described in the conditions that follow in this policy document.';
  const real = [page(0, 1, line)];
  const low = (value) => verify({ returns: fact(value) }, real).returns.low;
  assert.equal(low(line), false);
  assert.equal(low(line.replace('participating', 'particlpating')), false);
  assert.equal(low(line.replace(' not ', ' ')), true);
  assert.equal(low(line.replace('12', '10')), true);
});
test('15 or 30 free look days is unclear, not a verdict', () => {
  const p = [page(0, 1, 'Free Look Period: you may return the policy within 15 days (30 days if purchased online) of receipt.')];
  const f = verify({ free_look: fact(15) }, p);
  assert.equal(f.free_look.ambiguous, true);
  const r = compare([{ quote: 'q', type: 'free_look', value: 30 }], f);
  assert.equal(r.checks[0].verdict, 'unclear'); assert.ok(!r.terms.some((t) => t.say.key === 'term.free_look'));
});
test('"surrender value is not guaranteed" is not read as "returns are not guaranteed"', () => {
  const f = { returns: fact('The surrender value method given above is not guaranteed.') };
  assert.equal(compare([{ quote: 'q', type: 'returns_guaranteed', value: null }], f).checks[0].verdict, 'unclear');
});

const jpg = () => new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])], 'my name.jpg', { type: 'image/jpeg' });
const pdf = async (n) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage(); return new File([await d.save()], 'a.pdf'); };
test('uploads are checked by content, count and pages', async () => {
  const ok = await checkUpload([jpg(), jpg()]);
  assert.equal(ok.pages, 2); assert.equal(ok.files[1].name, '1.jpg');
  await assert.rejects(checkUpload([new File(['PK\x03\x04 zip'], 'a.jpg', { type: 'image/jpeg' })]), { code: 'files' });
  await assert.rejects(checkUpload(Array.from({ length: 9 }, jpg)), { code: 'files' });
  assert.equal((await checkUpload([await pdf(25)])).pages, 25);
  await assert.rejects(checkUpload([await pdf(26)]), { code: 'pages' });
});
const req = (headers = {}, body = '{}') => new Request('http://x.test/api', { method: 'POST', body, headers: { host: 'x.test', ...headers } });
test('limits: size, per visitor, and all visitors together', async () => {
  const h = route('t1', { minute: 2, day: 5, bytes: 100 }, () => json({}));
  assert.equal((await h(req({ 'x-real-ip': '1' }, 'x'.repeat(101)))).status, 413);
  assert.deepEqual([(await h(req({ 'x-real-ip': '2' }))).status, (await h(req({ 'x-real-ip': '2' }))).status, (await h(req({ 'x-real-ip': '2' }))).status], [200, 200, 429]);
  assert.equal((await h(req({ 'x-real-ip': '3' }))).status, 200);
  const all = route('t2', { minute: 9, total: 1, bytes: 100 }, () => json({}));
  assert.equal((await all(req({ 'x-real-ip': '4' }))).status, 200); assert.equal((await all(req({ 'x-real-ip': '5' }))).status, 429);
});
test('other websites cannot call the API from a browser', async () => {
  const h = route('t3', { minute: 9, bytes: 100 }, () => json({}));
  assert.equal((await h(req({ origin: 'https://evil.test' }))).status, 403); assert.equal((await h(req({ origin: 'http://x.test' }))).status, 200);
});
test('an exception right after the cited line stops a firm verdict (real LIC wording)', () => {
  const line = 'No surrender value will be available under this Plan.';
  const said = (rest) => {
    const f = verify({ surrender: fact(line) }, [page(0, 1, line, rest)]);
    return compare([{ quote: 'q', type: 'withdraw_anytime', value: null }], f).checks[0].verdict;
  };
  assert.equal(said('However, in the following cases an amount shall be refunded as under.'), 'unclear');
  assert.equal(said('5. Policy Loan: No loan will be available under this policy.'), 'mismatch');
});

// Boxes as Document AI returned them for the sample policy, where "10" was boxed on the "20 years" row.
const schedule = '<table><tr><td>Policy Number</td><td>SPECIMEN-000123</td></tr><tr><td>Plan Name</td><td>Suraksha Dhan Endowment Plan</td></tr><tr><td>Policy Term</td><td>20 years</td></tr><tr><td>Premium Paying Term</td><td>10 years</td></tr><tr><td>Mode of Premium Payment</td><td>Yearly</td></tr><tr><td>Instalment Premium (excl. taxes)</td><td>Rs. 50,000</td></tr><tr><td>Basic Sum Assured</td><td>Rs. 5,00,000</td></tr><tr><td>Date of Commencement</td><td>01/12/2026</td></tr><tr><td>Date of Maturity</td><td>01/12/2046</td></tr></table>';
const schedulePage = [{ file: 0, page: 1, blocks: [{ text: schedule, region: [0.0998, 0.1574, 0.8757, 0.3676] }] }];
const boxed = (value, ...region) => ({ ...fact(value), region });

test('a number boxed on the wrong table row is moved to its own row', () => {
  const f = verify({
    paying_term: boxed(10, 0.4382, 0.2202, 0.4774, 0.2303), policy_term: boxed(20, 0.4167, 0.2197, 0.4774, 0.2303),
    premium_frequency: boxed('Yearly', 0.4183, 0.2603, 0.4635, 0.2714), premium_amount: boxed('Rs. 50,000', 0.4198, 0.2803, 0.4958, 0.2909),
    maturity_date: boxed('01/12/2046', 0.4221, 0.3432, 0.5019, 0.3537),
  }, schedulePage);
  const [x0, y0, , y1] = f.paying_term.region;
  assert.ok(Math.abs((y0 + y1) / 2 - 0.245) < 0.003, `middle at ${(y0 + y1) / 2}`);
  assert.equal(x0, 0.4183);
  assert.deepEqual(f.policy_term.region, [0.4167, 0.2197, 0.4774, 0.2303]);
  assert.deepEqual(f.premium_frequency.region, [0.4183, 0.2603, 0.4635, 0.2714]);
});

test('without enough other details to place the rows, the box is left alone', () => {
  const box = [0.4382, 0.2202, 0.4774, 0.2303];
  const f = verify({ paying_term: boxed(10, ...box), premium_frequency: boxed('Yearly', 0.4183, 0.2603, 0.4635, 0.2714) }, schedulePage);
  assert.deepEqual(f.paying_term.region, box);
});
