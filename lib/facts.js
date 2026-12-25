// What we ask Document AI to read, and how its answer becomes checkable facts.
const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const exact = 'Copy the full sentence or table row exactly as printed. Null if absent.';

export const SCHEMA = {
  type: 'object',
  properties: {
    product_type: str('What kind of contract this is, e.g. life insurance, health insurance, bank deposit'),
    premium_amount: str('Instalment premium amount payable each time'),
    premium_frequency: str('How often the premium is paid: single, yearly, half-yearly, quarterly or monthly'),
    paying_term: num('Premium paying term: number of years premiums must be paid'),
    policy_term: num('Policy term in years'),
    start_date: str('Date of commencement, as printed'),
    maturity_date: str('Date of maturity, as printed'),
    sum_assured: str('Basic sum assured amount'),
    surrender: str(`The rule on surrendering the policy or taking money out early. ${exact}`),
    returns: str(`The statement on whether bonuses, maturity benefit or returns are guaranteed. Ignore statements that are only about the surrender value or loans. ${exact}`),
    free_look: num('Free look period in days: how long the customer has to return the policy'),
    loan: str(`The rule on taking a loan against this policy. ${exact}`),
  },
};

const LOW_CONFIDENCE = 0.6;

/** Turn a Document AI result into { key: { value, confidence, page, region, low } }. */
export function toFacts(result) {
  const facts = {};
  for (const key of Object.keys(SCHEMA.properties)) {
    const value = result.result?.[key];
    if (value === null || value === undefined || String(value).trim() === '') continue;
    const note = result.annotations?.[key] ?? {};
    const src = note.sources?.[0];
    // Uploads are renamed "<index>.<ext>", so the name tells us which photo it was.
    const file = Number.parseInt(src?.filename, 10);
    facts[key] = {
      value: typeof value === 'string' ? value.trim() : value,
      confidence: note.confidence ?? 0,
      low: (note.confidence ?? 0) < LOW_CONFIDENCE,
      file: Number.isInteger(file) ? file : null,
      page: src?.page_num ?? null,
      region: src?.bbox_norm ?? src?.region_norm ?? null,
    };
  }
  return facts;
}

/** "Rs. 5,00,000" or "5 lakh" to a number, or null. */
export function amount(v) {
  if (typeof v === 'number') return v;
  const m = String(v ?? '').match(/\d[\d,]*(?:\.\d+)?/);
  if (!m) return null;
  let n = Number(m[0].replaceAll(',', ''));
  if (/lakh|lac/i.test(v)) n *= 1e5;
  if (/crore/i.test(v)) n *= 1e7;
  return n;
}

export function frequency(v) {
  const s = String(v ?? '').toLowerCase();
  if (/single|one[- ]?time|once|lump/.test(s)) return 'single';
  if (/half|semi/.test(s)) return 'half_yearly';
  if (/quarter/.test(s)) return 'quarterly';
  if (/month/.test(s)) return 'monthly';
  if (/year|annual/.test(s)) return 'yearly';
  return null;
}

export const PER_YEAR = { yearly: 1, half_yearly: 2, quarterly: 4, monthly: 12 };
export const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');
