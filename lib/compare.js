// The verdicts. Plain code, so the same paper and promise always give the same answer.
// Text is returned as { key, params } and turned into words by lib/text.js.
import { amount, frequency, PER_YEAR, rupees } from './facts.js';

// Term plans: nothing is paid if the person outlives the policy.
const NO_MATURITY = /\bno (maturity|survival) (benefit|value|amount)|(maturity|survival) benefit[^.]{0,30}(not (be )?payable|nil)/i;
const VAGUE = /\b(may|might|subject to|at the discretion|as decided by|from time to time|as applicable|depending on)\b/i;

// Names as printed on Indian policy schedules, shown beside short values such as "10".
const LABELS = {
  product_type: 'Type of contract', premium_amount: 'Instalment Premium', premium_frequency: 'Mode of Premium Payment',
  paying_term: 'Premium Paying Term (years)', policy_term: 'Policy Term (years)', start_date: 'Date of Commencement',
  maturity_date: 'Date of Maturity', sum_assured: 'Basic Sum Assured', free_look: 'Free Look Period (days)',
};
const cite = (facts, k) => ({ fact: k, ...(LABELS[k] ? { label: LABELS[k] } : {}), ...facts[k] });

const blankLine = (blanks, k) => ({ fact: k, ...blanks[k], label: LABELS[k], value: '________' });

const out = (verdict, key, factKeys = [], params = {}) => ({ verdict, key, factKeys, params });
const missing = (...keys) => out('not_found', 'say.not_found', keys);

const RULES = {
  is_deposit(f) {
    if (!f.product_type) return missing('product_type');
    const s = f.product_type.value.toLowerCase();
    if (/insur|assur|endow|ulip|annuity/.test(s)) return out('mismatch', 'say.is_deposit.mismatch', ['product_type']);
    if (/deposit/.test(s)) return out('match', 'say.is_deposit.match', ['product_type']);
    return out('unclear', 'say.unclear', ['product_type']);
  },
  pay_once(f) {
    const q = frequency(f.premium_frequency?.value);
    if (!f.premium_frequency) return missing('premium_frequency');
    if (!q) return out('unclear', 'say.unclear', ['premium_frequency']);
    if (q === 'single') return out('match', 'say.pay_once.match', ['premium_frequency']);
    if (f.paying_term) {
      return out('mismatch', `say.pay_once.mismatch_${q}`, ['premium_frequency', 'paying_term'], { years: f.paying_term.value });
    }
    return out('mismatch', 'say.pay_once.mismatch', ['premium_frequency']);
  },
  premium_amount(f, v) {
    if (!f.premium_amount) return missing('premium_amount');
    const said = amount(v), paper = amount(f.premium_amount.value);
    if (!said || !paper) return out('unclear', 'say.unclear', ['premium_amount']);
    return out(said === paper ? 'match' : 'mismatch', `say.premium_amount.${said === paper ? 'match' : 'mismatch'}`,
      ['premium_amount'], { amount: rupees(paper) });
  },
  pay_frequency(f, v) {
    if (!f.premium_frequency) return missing('premium_frequency');
    const said = frequency(v), paper = frequency(f.premium_frequency.value);
    if (!said || !paper) return out('unclear', 'say.unclear', ['premium_frequency']);
    return said === paper ? out('match', 'say.same', ['premium_frequency'])
      : out('mismatch', `say.pay_frequency.${paper}`, ['premium_frequency']);
  },
  pay_years: (f, v) => years(f, v, 'paying_term', 'pay_years'),
  policy_years: (f, v) => years(f, v, 'policy_term', 'policy_years'),
  withdraw_anytime(f) {
    if (!f.surrender) return missing('surrender');
    const s = f.surrender.value;
    if (/\b(no|not any|nil) surrender (value|benefit)|not acquire any surrender/i.test(s)) return out('mismatch', 'say.withdraw_anytime.never', ['surrender']);
    if (/only (after|if|when)|\bafter (the )?(completion|payment|expiry|receipt)|\bafter (the )?(first |\w+ )?(policy )?(\d+ )?(\w+ )?(year|month)s?\b|provided|at least|not (acquire|be allowed|be permitted|permitted|allowed|available)|lock[- ]?in|no surrender|minimum of/i.test(s)) {
      return out('mismatch', 'say.withdraw_anytime.mismatch', ['surrender']);
    }
    return out('unclear', 'say.withdraw_anytime.unclear', ['surrender']);
  },
  returns_guaranteed(f) {
    if (!f.returns) return missing('returns');
    const s = f.returns.value;
    if (NO_MATURITY.test(s)) return out('mismatch', 'say.no_maturity', ['returns']);
    // "The surrender value is not guaranteed" says nothing about the promised returns.
    if (/surrender value/i.test(s) && !/bonus|maturity|return|benefit|addition/i.test(s)) return out('unclear', 'say.returns_guaranteed.unclear', ['returns']);
    const not = /not (be )?guaranteed|non-guaranteed|no guarantee/i.test(s);
    const yes = /guaranteed/i.test(s.replace(/not (be )?guaranteed|non-guaranteed/gi, ''));
    if (not && !yes) return out('mismatch', 'say.returns_guaranteed.mismatch', ['returns']);
    if (yes && !not && !VAGUE.test(s)) return out('match', 'say.returns_guaranteed.match', ['returns']);
    return out('unclear', 'say.returns_guaranteed.unclear', ['returns']);
  },
  payout_amount(f, v) {
    if (f.returns && NO_MATURITY.test(f.returns.value)) return out('mismatch', 'say.no_maturity', ['returns']);
    // The paper's own line about what is paid at the end, when it names one amount.
    const named = [...(f.returns?.value ?? '').matchAll(/(?:₹|\brs\.?|\binr)\s*[\d,]+(?:\.\d+)?(?:\s*(?:lakh|lac|crore))?/gi)].map((m) => amount(m[0]));
    if (named.length === 1 && amount(v) && /maturity|completion|end of|survival/i.test(f.returns.value) && !VAGUE.test(f.returns.value)) {
      const same = named[0] === amount(v);
      return out(same ? 'match' : 'mismatch', `say.payout_amount.${same ? 'match' : 'mismatch'}`, ['returns'], { amount: rupees(named[0]) });
    }
    // A sum assured is not a promise of what the customer gets back, so never call this a match.
    if (!f.sum_assured) return missing('sum_assured');
    const paper = amount(f.sum_assured.value);
    if (!paper) return out('unclear', 'say.unclear', ['sum_assured']);
    return out('unclear', 'say.payout_amount.unclear', ['sum_assured'], { amount: rupees(paper) });
  },
  free_look(f, v) {
    if (!f.free_look) return missing('free_look');
    const same = amount(v) === f.free_look.value;
    if (!amount(v)) return out('unclear', 'say.unclear', ['free_look']);
    return out(same ? 'match' : 'mismatch', `say.free_look.${same ? 'match' : 'mismatch'}`, ['free_look'], { days: f.free_look.value });
  },
  loan(f) {
    if (!f.loan) return missing('loan');
    if (/\bno loan|not (be )?(available|allowed|permitted|granted)/i.test(f.loan.value)) return out('mismatch', 'say.loan.mismatch', ['loan']);
    return out('unclear', 'say.loan.unclear', ['loan']);
  },
  other: () => out('not_found', 'say.other', []),
};

function years(f, v, fact, name) {
  if (!f[fact]) return missing(fact);
  const said = amount(v);
  if (!said) return out('unclear', 'say.unclear', [fact]);
  const same = said === f[fact].value;
  return out(same ? 'match' : 'mismatch', `say.${name}.${same ? 'match' : 'mismatch'}`, [fact], { years: f[fact].value });
}

// Details that are filled in for each customer. A general rule elsewhere in the policy cannot replace them.
const FILLED_IN = { pay_once: ['premium_frequency', 'paying_term'], premium_amount: ['premium_amount'], pay_frequency: ['premium_frequency'], pay_years: ['paying_term'], policy_years: ['policy_term'], payout_amount: ['sum_assured'] };
const BY_CLAUSE = ['other', 'withdraw_anytime', 'returns_guaranteed', 'payout_amount', 'loan'];

/** True when no single detail answers the promise, so the policy's own lines must be searched. */
export const needsClause = (promise, facts) => BY_CLAUSE.includes(promise.type) && RULES[promise.type](facts, promise.value).verdict === 'not_found';

function check(promise, facts, blanks, clause) {
  let r = RULES[promise.type](facts, promise.value);
  const base = { quote: promise.quote, type: promise.type };
  if (r.verdict === 'not_found') {
    if (clause && clause.verdict !== 'not_found') {
      return { ...base, by: 'clause', verdict: clause.verdict, say: { key: `say.clause.${clause.verdict}`, params: {} }, evidence: clause.evidence };
    }
    // The paper has a space for this detail, but it is empty. That proves nothing either way.
    const empty = (FILLED_IN[promise.type] ?? []).filter((k) => blanks[k]);
    if (empty.length) return { ...base, by: 'blank', verdict: 'unclear', say: { key: 'say.blank', params: {} }, evidence: empty.map((k) => blankLine(blanks, k)) };
  }
  // The paper gives two answers for this, depending on how the policy was bought.
  if (r.factKeys.some((k) => facts[k]?.ambiguous)) r = out('unclear', 'say.unclear', r.factKeys);
  // The paper lists exceptions right after this line, so the line alone does not settle it.
  if (['match', 'mismatch'].includes(r.verdict) && r.factKeys.some((k) => facts[k]?.exception)) {
    r = out('unclear', r.factKeys.includes('surrender') ? 'say.withdraw_anytime.unclear' : 'say.unclear', r.factKeys);
  }
  // Never give a firm answer on something we could not read well, or could not find again on the page.
  if (['match', 'mismatch'].includes(r.verdict) && r.factKeys.some((k) => facts[k]?.low)) {
    r = out('unclear', 'say.low_confidence', r.factKeys);
  }
  return {
    ...base, verdict: r.verdict,
    say: { key: r.key, params: r.params },
    evidence: r.factKeys.filter((k) => facts[k]).map((k) => cite(facts, k)),
  };
}

/** The policy in plain words, using only details we are sure of. */
function terms(all) {
  const f = Object.fromEntries(Object.entries(all).filter(([, v]) => !v.low && !v.ambiguous));
  const list = [];
  const add = (key, facts, params = {}) => list.push({ say: { key, params }, evidence: facts.map((k) => cite(f, k)) });
  if (f.product_type && /insur|assur|endow|ulip|annuity/i.test(f.product_type.value)) add('term.insurance', ['product_type']);
  const amt = amount(f.premium_amount?.value), freq = frequency(f.premium_frequency?.value), yrs = f.paying_term?.value;
  if (amt && freq === 'single') add('term.single', ['premium_amount', 'premium_frequency'], { amount: rupees(amt) });
  else if (amt && freq && yrs) {
    add(`term.pay_${freq}`, ['premium_amount', 'premium_frequency', 'paying_term'], { amount: rupees(amt), years: yrs });
    add('term.total', ['premium_amount', 'premium_frequency', 'paying_term'], { amount: rupees(amt * PER_YEAR[freq] * yrs) });
  }
  if (f.policy_term) add('term.length', ['policy_term'], { years: f.policy_term.value });
  if (f.maturity_date) add('term.maturity', ['maturity_date'], { date: f.maturity_date.value });
  if (f.free_look) add('term.free_look', ['free_look'], { days: f.free_look.value });
  return list;
}

const KEY_FACTS = ['product_type', 'premium_amount', 'premium_frequency', 'paying_term', 'policy_term', 'surrender', 'returns', 'free_look'];

/** What the paper leaves out, says vaguely, or contradicts. */
function gaps(f, blanks) {
  const list = [];
  const empty = KEY_FACTS.filter((k) => !f[k] && blanks[k]);
  if (empty.length) list.push({ kind: 'blank', fact: null, say: { key: 'gap.blank', params: {} }, evidence: empty.map((k) => blankLine(blanks, k)) });
  for (const k of KEY_FACTS) {
    if (!f[k]) {
      if (blanks[k]) continue;
      if (k === 'paying_term' && frequency(f.premium_frequency?.value) === 'single') continue;
      list.push({ kind: 'missing', fact: k, say: { key: `gap.missing.${k}`, params: {} }, evidence: [] });
    } else if (f[k].low) {
      list.push({ kind: 'unreadable', fact: k, say: { key: 'gap.unreadable', params: {} }, evidence: [cite(f, k)] });
    } else if (f[k].ambiguous || f[k].exception || (typeof f[k].value === 'string' && VAGUE.test(f[k].value))) {
      list.push({ kind: 'vague', fact: k, say: { key: 'gap.vague', params: {} }, evidence: [cite(f, k)] });
    }
  }
  const y = (v) => Number(String(v ?? '').match(/\b(?:19|20)\d{2}\b/)?.[0]);
  const a = y(f.start_date?.value), b = y(f.maturity_date?.value);
  if (a && b && f.policy_term && b - a !== f.policy_term.value) {
    list.push({ kind: 'conflict', fact: 'policy_term', say: { key: 'gap.dates_conflict', params: {} },
      evidence: ['start_date', 'maturity_date', 'policy_term'].map((k) => cite(f, k)) });
  }
  return list;
}

// Promises and policy details that lead to the same question.
const TOPIC = {
  is_deposit: 'product', product_type: 'product', pay_once: 'years', pay_years: 'years', paying_term: 'years',
  pay_frequency: 'how often', premium_frequency: 'how often', premium_amount: 'amount', policy_years: 'length', policy_term: 'length',
  withdraw_anytime: 'leaving', surrender: 'leaving', returns_guaranteed: 'returns', returns: 'returns', free_look: 'free look',
};

/** Questions follow from the results, worst problems first. Each topic is asked about once. */
function questions(checks, gapList) {
  const list = [], seen = new Set();
  const add = (key, topic, quote) => {
    if (seen.has(topic)) return;
    seen.add(topic);
    list.push({ key, params: {}, ...(quote ? { quote } : {}) });
  };
  for (const v of ['mismatch', 'unclear', 'not_found']) {
    for (const c of checks.filter((x) => x.verdict === v)) {
      if (c.by === 'blank') continue; // covered by one question about the empty spaces
      const said = c.quote.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
      if (c.by === 'clause') add(`ask.clause.${v}`, said, c.quote);
      else if (c.type === 'other') add('ask.other', said, c.quote);
      else add(`ask.${c.type}`, TOPIC[c.type] ?? c.type);
    }
  }
  if (checks.some((c) => c.by === 'blank') || gapList.some((g) => g.kind === 'blank')) add('ask.blank', 'blank');
  // What the paper already settled needs no question.
  for (const c of checks) if (c.verdict === 'match' && TOPIC[c.type]) seen.add(TOPIC[c.type]);
  for (const g of gapList) {
    if (g.kind === 'conflict') add('ask.dates', 'dates');
    else if (g.kind !== 'blank') add(`ask.gap.${g.fact}`, TOPIC[g.fact] ?? g.fact);
  }
  return list.slice(0, 10);
}

/**
 * clauses: for promises where needsClause is true, the answer of lib/clauses.js at the same index.
 * blanks: details the paper has a space for, but which are not filled in.
 */
export function compare(promises, facts, { clauses = [], blanks = {} } = {}) {
  const checks = promises.map((p, i) => check(p, facts, blanks, clauses[i]));
  const gapList = gaps(facts, blanks);
  const count = (v) => checks.filter((c) => c.verdict === v).length;
  return {
    counts: { mismatch: count('mismatch'), unclear: count('unclear'), not_found: count('not_found'), match: count('match') },
    checks, terms: terms(facts), gaps: gapList, questions: questions(checks, gapList),
  };
}
