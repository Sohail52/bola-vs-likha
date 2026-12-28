// Promises that no single policy detail can settle, such as "the income grows 5% every year".
// Sarvam 105B finds the lines about the promise and says how they relate. It is never trusted alone:
// it only points at lines by number, so every quote is the policy's own text with its real page. Each line is then
// compared with the promise by itself, numbers must agree, and lines that disagree give "not clear".
import { chat } from './sarvam.js';
import { plain } from './verify.js';

const tidy = (s) => s.replace(/<\/t[dh]>\s*<t[dh][^>]*>/g, ' | ').replace(/<\/tr>/g, '\n').replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/g, '&').replace(/\*\*?|^#+ /gm, '').replace(/[ \t]+/g, ' ').trim();
const sentences = (s) => s.split(/(?<=[.;:]["”]?)\s+(?=["“(]?[A-Z(])|\n+/).map((x) => x.trim()).filter(Boolean);

/** pages from Document AI Parse, cut into numbered sentences and table rows that keep their page and place. */
export function passages(pages) {
  const list = [];
  for (const p of [...pages].sort((a, b) => a.file - b.file || a.page - b.page)) {
    let intro = '';
    for (const b of p.blocks) {
      let last = '';
      for (const s of sentences(tidy(b.text))) {
        if (plain(s).length < 3) continue;
        // "90% of the Single Premium" means little without the line it hangs from.
        const point = /^([•*-]|\(?[ivx\d]{1,4}\))\s/.test(s);
        if (!point) intro = /:$/.test(s) ? s : '';
        // "This increase will continue" means little without the sentence it refers to.
        const back = last && /^(this|these|those|such|it|thereafter|the same|in such|in this)\b/i.test(s) ? last : '';
        last = back && back.length < 500 ? `${back} ${s}` : s; // keep the subject through a chain of such sentences
        list.push({ n: list.length + 1, text: point && intro ? `${intro} ${s}` : back ? `${back} ${s}` : s, file: p.file, page: p.page, region: b.region });
      }
    }
  }
  return list;
}

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
const numbers = (s) => new Set((plain(s).replace(/\b[a-z]+\b/g, (w) => NUMBERS[w] ?? w).match(/\d+(?:\.\d+)?/g) ?? []).map(Number));

/** Lines that share rare words with the promise. A safety net under the model's own search. */
function byWords(claim, list, max = 4) {
  const words = (s) => new Set(plain(s).split(' ').filter((w) => w.length > 3 || /\d/.test(w)).map((w) => w.replace(/(ed|ing|s)$/, '')));
  const bags = list.map((p) => words(p.text));
  const want = [...words(claim)].map((w) => [w, Math.log(1 + list.length / (1 + bags.filter((b) => b.has(w)).length))]);
  return bags.map((b, i) => ({ n: list[i].n, score: want.reduce((t, [w, k]) => t + (b.has(w) ? k : 0), 0) / Math.sqrt(8 + b.size) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.n);
}

const readJson = (text) => { try { return JSON.parse(text.match(/\{[\s\S]*\}/)[0]); } catch { return null; } };

const FIND = `You find lines in an insurance policy. You get numbered lines and numbered claims.
For each claim, list up to 5 line numbers that say whether the claim is true or false. The line may use different words: "money back if I stop" is about surrender, "family gets" is about the death benefit.
A line must be about the same benefit and the same event as the claim. If no line is, give an empty list.
Return ONLY JSON: {"claims":[{"claim":1,"lines":[12,13]}]}`;

async function find(claims, list) {
  let page = null;
  const doc = list.map((p) => {
    const head = p.page !== page ? `--- page ${p.page}\n` : '';
    page = p.page;
    return `${head}[${p.n}] ${p.text}`;
  }).join('\n');
  const lines = `LINES\n${doc}`, asked = `CLAIMS\n${claims.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;
  // Asked twice, in a different order, because one search sometimes misses the right line.
  const found = (await Promise.all([chat('Find policy lines', FIND, `${lines}\n\n${asked}`), chat('Find policy lines', FIND, `${asked}\n\n${lines}\n\n${asked}`)])).map(readJson);
  return claims.map((c, i) => {
    const picks = found.map((r) => (r?.claims?.find((x) => Number(x.claim) === i + 1)?.lines ?? []).map(Number).filter((n) => list[n - 1]).slice(0, 5));
    const inTurn = [0, 1, 2, 3, 4].flatMap((k) => picks.map((l) => l[k])).filter(Boolean);
    return [[...new Set(inTurn)], byWords(c, list)];
  });
}

const SORT = `You help compare a claim made by an insurance agent with numbered lines from the policy.
List the lines that say most about whether the claim is true, for the same benefit, option and event. The best line states it, refuses it, or gives the number, limit or waiting time. A line that is only a heading or a definition is not useful.
Give at most 5 line numbers, the most useful first. If no line is about the claim, give an empty list.
Return ONLY JSON: {"lines":[]}`;

const PAIR = `Compare one claim by an insurance agent with one sentence from the policy.
First write "about": what the claim is about and what the sentence is about, in a few words each. Then "answer":
SAME: the sentence states the claim, in any words. "If the policy is in force" is a normal condition. The sentence need not name the option when it applies to all options.
OPPOSITE: the claim cannot be true if the sentence is true. It refuses it, says the reverse, gives another number or less money, or puts a limit on something promised in full.
NEITHER: anything else. The sentence is about another benefit, event or option, only gives the customer an extra choice, or talks about the topic without settling the claim. Surviving is not death, free look is not surrender, a loan is not surrender, cover on death is not income.
Return ONLY JSON: {"about":"","answer":"SAME, OPPOSITE or NEITHER"}`;

const TOPICS = ['income', 'death', 'maturity', 'surrender', 'loan', 'bonus', 'premium', 'illness', 'tax', 'cancel'];
const SUBJECT = `Say what each text is about. Do not compare them and do not say whether they are true. Pick every topic that fits from this list, or none:
income (regular income paid to the customer), death (money or cover when the insured person dies), maturity (money when the policy ends or the person survives), surrender (surrendering, taking money out early, stopping premiums), loan, bonus (bonus or share of profits), premium (what the customer pays), illness (hospital, disease, accident), tax, cancel (returning the policy in the free look days)
Return ONLY JSON: {"A":[],"B":[]}`;

/** The model names the topics and the code compares them. */
async function sameSubject(claim, line) { // true, false, or null when the model names no topic
  const r = readJson(await chat('Check the topic', SUBJECT, `A: ${claim}\nB: ${line.text}`, 100));
  // Income after the policy ends is both, so the two count as one topic.
  const of = (k) => (Array.isArray(r?.[k]) ? r[k] : []).filter((t) => TOPICS.includes(t)).map((t) => (t === 'income' ? 'maturity' : t));
  if (!of('A').length || !of('B').length) return null; // not named, so not known
  return of('A').some((t) => of('B').includes(t));
}

/** At most `max` calls at once, to stay inside the API's rate limit. */
function queue(max) {
  let free = max;
  const waiting = [];
  return async (job) => {
    if (free > 0) free--; else await new Promise((ok) => waiting.push(ok));
    try { return await job(); } finally { if (waiting.length) waiting.shift()(); else free++; }
  };
}

/** The lines worth comparing one by one. */
async function shortlist(claim, [picked, worded], list) {
  const near = [...new Set([...picked, ...worded].flatMap((n) => [n - 1, n, n + 1, n + 2]))].filter((n) => list[n - 1]).sort((a, b) => a - b);
  if (!near.length) return [];
  const r = readJson(await chat('Pick the best lines', SORT, `CLAIM\n${claim}\n\nPOLICY LINES\n${near.map((n) => `[${n}] ${list[n - 1].text}`).join('\n')}`, 200));
  const best = (Array.isArray(r?.lines) ? r.lines : []).map(Number).filter((n) => near.includes(n));
  // Lines that both searches found come first, then the best of each.
  const votes = (n) => (best.includes(n) ? 2 : 0) + (picked.includes(n) ? 1 : 0) + (worded.includes(n) ? 1 : 0);
  return [...new Set([...best, ...picked.slice(0, 4), ...worded.slice(0, 2)])].sort((a, b) => votes(b) - votes(a))
    .map((n) => list[n - 1]).filter((l) => plain(l.text).split(' ').length > 3).slice(0, 6); // a heading proves nothing
}

const CHOICE = /\b(shall|will|may) have (an|the) option\b|\bcan (also )?opt\b|\bmay opt\b/i;

/** Compares one line with the claim. The model thinks briefly here. If it cannot decide, the line settles nothing. */
async function pair(step, claim, line, again = false) {
  const text = again ? `POLICY SENTENCE: ${line.text}\nCLAIM: ${claim}` : `CLAIM: ${claim}\nPOLICY SENTENCE: ${line.text}`;
  const answer = (await chat(step, PAIR, text, 5000, 'low')).match(/"answer"\s*:\s*"(SAME|OPPOSITE|NEITHER)/)?.[1] ?? 'NEITHER';
  if (answer === 'OPPOSITE') {
    if (CHOICE.test(line.text)) return 'NEITHER'; // being offered a choice does not make the promise false
    if (await sameSubject(claim, line) === false) return 'NEITHER'; // cover on death does not answer a promise about income
  }
  const has = numbers(line.text);
  return answer === 'SAME' && [...numbers(claim)].some((n) => !has.has(n)) ? 'NEITHER' : answer;
}

/** When several lines give the same answer, put the one that is clearest to read by itself first. */
async function clearest(claim, lines) {
  if (lines.length < 2) return lines;
  const ask = 'Several policy lines settle a claim. Which one line shows it most clearly to a customer who reads only that line? Prefer a line with the actual number, percentage, limit or refusal. Reply with its number only.';
  const n = Number((await chat('Pick the clearest line', ask, `CLAIM\n${claim}\n\nLINES\n${lines.map((l) => `[${l.n}] ${l.text}`).join('\n')}`, 10)).match(/\d+/)?.[0]);
  const best = lines.find((l) => l.n === n) ?? lines[0];
  return [best, ...lines.filter((l) => l !== best)];
}

const cite = (lines) => lines.map(({ text, file, page, region }) => ({ fact: 'clause', value: text, file, page, region, verified: true, low: false }));

/** claims in English. Returns [{ verdict, evidence: [] }] in the same order. */
export async function checkClauses(claims, pages) {
  if (!claims.length) return [];
  const list = passages(pages);
  if (!list.length) return claims.map(() => ({ verdict: 'not_found', evidence: [] }));
  const near = await find(claims, list);
  const run = queue(8);
  return Promise.all(claims.map(async (claim, i) => {
    const lines = await run(() => shortlist(claim, near[i], list));
    const answers = await Promise.all(lines.map((l) => run(() => pair('Compare with the policy', claim, l))));
    const of = (a) => lines.filter((_, k) => answers[k] === a);
    const same = of('SAME'), opposite = of('OPPOSITE');
    if (same.length && opposite.length) return { verdict: 'unclear', evidence: cite([same[0], opposite[0]]) };
    // The line that is shown is compared again. A verdict needs the same answer in two of three readings,
    // and is dropped at once if a reading says the reverse.
    const firm = same.length ? 'SAME' : 'OPPOSITE';
    for (const line of (await run(() => clearest(claim, same.length ? same : opposite))).slice(0, 2)) {
      let again = await run(() => pair('Re-check the answer', claim, line, true));
      if (again === 'NEITHER') again = await run(() => pair('Re-check the answer', claim, line));
      if (again === firm) return { verdict: same.length ? 'match' : 'mismatch', evidence: cite([line]) };
    }
    // The paper talks about it without settling it. Lines on another subject are not shown as evidence.
    for (const line of [...same, ...opposite, ...lines].slice(0, 2)) {
      if (await run(() => sameSubject(claim, line))) return { verdict: 'unclear', evidence: cite([line]) };
    }
    return { verdict: 'not_found', evidence: [] };
  }));
}
