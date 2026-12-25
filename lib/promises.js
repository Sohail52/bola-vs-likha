// Sarvam 105B only labels what was said. It never decides whether it is true.
import { chat } from './sarvam.js';

export const TYPES = [
  'is_deposit', 'pay_once', 'premium_amount', 'pay_frequency', 'pay_years', 'policy_years',
  'withdraw_anytime', 'returns_guaranteed', 'payout_amount', 'free_look', 'loan', 'other',
];

const SYSTEM = `You label what an insurance or bank agent told a customer. The statement can be in any Indian language or mixed with English.
List every separate promise. If one sentence holds several promises, list each one.
Return ONLY JSON: {"promises":[{"quote":"","type":"","value":null}]}
"quote" is the exact words from the statement, in the same script.
"type" is one of:
is_deposit: it is, or is like, an FD, deposit or savings account
pay_once: pay only one time
premium_amount: how much each payment is (value = rupees as a plain number)
pay_frequency: how often to pay (value = yearly, half-yearly, quarterly or monthly)
pay_years: for how many years to pay (value = number)
policy_years: after how many years it ends or the money comes back (value = number)
withdraw_anytime: money can be taken out at any time or without loss
returns_guaranteed: returns, bonus or profit are guaranteed or fixed
payout_amount: a total amount the customer will receive (value = rupees as a plain number)
free_look: the policy can be returned within some days (value = days)
loan: a loan can be taken on this policy
other: anything else, such as "there is no risk", and also anything said in the negative such as "it is not an FD"
Write 2 lakh as 200000. For "pay 50,000 once", list pay_once and premium_amount.`;

export function parsePromises(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let list;
  try { list = JSON.parse(m[0]).promises; } catch { return null; }
  if (!Array.isArray(list)) return null;
  return list
    .filter((p) => p && typeof p.quote === 'string' && p.quote.trim())
    .slice(0, 15)
    .map((p) => ({
      quote: p.quote.trim().slice(0, 300),
      type: TYPES.includes(p.type) ? p.type : 'other',
      value: p.value ?? null,
    }));
}

export async function labelPromises(statement) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const found = parsePromises(await chat(SYSTEM, statement));
    if (found) return found;
  }
  throw new Error('Could not understand the statement');
}
