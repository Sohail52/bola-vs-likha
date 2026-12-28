# Bola vs Likha (बोला vs लिखा)

**Said vs written.** An agent says "it's like an FD, pay once, take it out any time." The policy paper says something else. Bola vs Likha puts the two side by side, in your language, before you pay or sign.

Built for the Sarvam Year-End Hackathon, Save More Money track.

**Live:** [bola-vs-likha.vercel.app](https://bola-vs-likha.vercel.app)

## What it does

1. **Speak** what the agent promised, then check the words.
2. **Photograph** the policy pages, or add a PDF.
3. **Compare.** Each promise is marked *does not match*, *matches*, *not clear* or *not found*, with the line from the paper and its page or photo number.
4. **Listen** to the answer, and read the policy in simple words.
5. **Ask** the agent the questions the comparison raises.
6. **Download** the whole comparison as a PDF.

Languages: Hindi, English, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil and Telugu.

## How it avoids guessing

- Sarvam 105B only labels what was said ("pay once", "guaranteed returns"). **Ordinary, tested code decides the verdict** in [`lib/compare.js`](lib/compare.js).
- Some promises need the policy's own clauses, such as "the income grows 5% every year". Sarvam 105B finds the likely lines, then each line is compared with the promise **by itself**, and a firm answer must come out the same in two of three readings. The numbers must agree, lines on another subject are dropped, and lines that disagree give "not clear". The model points at lines by number, so every quote is the policy's own text and page. See [`lib/clauses.js`](lib/clauses.js).
- If the paper has a space for a detail but it is empty, as in a sample policy, the answer is "not clear", never a guess.
- If the paper is silent, the answer is "not found". If the wording is vague or the photo was hard to read, it is "not clear".
- **Every cited line is checked twice.** A second Document AI job reads the full text of each page. If a line is not on the page it points to, the reference is corrected, or the detail is marked unclear and cannot support a verdict. See [`lib/verify.js`](lib/verify.js).
- A translated clause is dropped if any number in it changed. The original line is always shown.
- It never says anyone lied. It shows what does not match.

## Sarvam products used

| Product | Job |
|---|---|
| Saaras v4 | Turns the spoken promise into text |
| Document AI (Extract) | Reads the policy and says where each detail is |
| Document AI (Parse) | Reads every page in full, to check the evidence |
| Sarvam 105B, on Token Factory | Labels each promise, finds and compares policy clauses; translated the app's wording |
| Sarvam Translate | Puts the policy's own lines into the user's language |
| Bulbul v3 | Reads the result aloud |

## Run it

Needs Node 22 or later and a [Sarvam API key](https://indus.sarvam.ai/).

```bash
npm install
cp .env.example .env   # add your key
npm run dev            # http://localhost:3000
npm test
```

To deploy on Vercel, import the repo and set `SARVAM_API_KEY`.

## Key and usage limits

- `SARVAM_API_KEY` is read only in `lib/sarvam.js`, on the server. The browser never receives it.
- Uploads: 8 files, 25 pages, 4 MB, checked by their real content. Every route has its own size limit.
- Usage: limits per visitor per minute and per day, plus a daily total for everyone (250 pages).
- Counts are kept in Postgres, so they hold across all server instances. Connect a [Neon](https://neon.com) database and set `DATABASE_URL`. The table is created by itself. It holds only counts and a daily code per visitor, made with a server secret: no voice, pages or addresses. Without it, each instance counts alone.
- With the database connected, each Sarvam call also saves its step, amount, estimated cost and the daily visitor code for about 90 days. The owner can watch these in Grafana: see [`monitoring/setup.md`](monitoring/setup.md).
- Requests from other websites' pages are refused.

## Limits

- It is built for life insurance. Clause matching uses a language model, so it can still miss a line or answer "not clear" where a person could decide. Always read the cited line.
- Tested on a made-up sample policy and on two genuine documents, LIC's public Jeevan Amar and Dhan Sanchay policy wordings (blank schedules). It has not yet been tested on a customer's own filled-in policy.
- Hindi wording was hand-corrected. The other nine Indian languages were translated by Sarvam 105B and still need a native speaker's check.
- Voice and pages go to Sarvam AI for processing. The app itself stores neither, only the usage numbers described above.
- This is not legal or financial advice.

Fonts: Noto Sans and Anek, both under the SIL Open Font License ([Noto](public/fonts/OFL.txt), [Anek](public/fonts/web/OFL-Anek.txt)).
