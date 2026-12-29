# Bola vs Likha (बोला vs लिखा)

**Said vs written.** An agent says "it's like an FD, pay once, take it out any time." The policy paper says something else. Bola vs Likha puts the two side by side, in your language, before you pay or sign.

Built for the Sarvam Year-End Hackathon, Save More Money track.

**[Open the app](https://bola-vs-likha.vercel.app)** · **[Try it with a sample policy](https://bola-vs-likha.vercel.app/check?sample)** · **[Watch the 20-second demo](docs/demo.mp4)**

[![Four screens from the demo: the landing page, the spoken promise written down in Hindi, the result "2 promises don't match the paper", and the policy line that says Yearly](docs/demo.jpg)](docs/demo.mp4)

*From a run of the live app in Hindi, on a made-up sample policy. The voice in the video is computer-generated.*

## Why it matters

In 2024-25, Indian life insurers received **26,667 complaints about unfair business practices**, the regulator's category that covers mis-selling. That is up from 23,335 the year before, and about 22% of all complaints against them ([Outlook Business](https://www.outlookbusiness.com/news/mis-selling-in-insurance-sector-significant-concern-irdai), [Business Standard](https://www.business-standard.com/finance/insurance/misselling-grievances-against-life-insurers-up-14-in-fy25-says-irdai-126010101087_1.html), reporting IRDAI's annual report).

The promise is spoken, often in the buyer's own language. The paper is long and in English. The app checks one against the other while the buyer can still say no.

## Try it in a minute

1. Open the [sample check](https://bola-vs-likha.vercel.app/check?sample). The promise and two policy photos are filled in for you.
2. Pick your language at the top, then press **Compare**.
3. Look at the policy line under each answer, then press **Listen**.

What the sample policy says about each promise:

| The agent said | The paper says | Answer |
|---|---|---|
| "It is like an FD" | "This is a contract of life insurance. It is not a bank deposit." | Does not match |
| "Pay 50,000 rupees only once" | ₹50,000, yearly, for 10 years: ₹5,00,000 in total | Does not match |
| "Take the money out any time" | A surrender value "only after premiums for at least one full Policy Year have been paid" | Does not match |
| "The returns are guaranteed" | "Future bonuses are not guaranteed" | Does not match |

## What it does

1. **Speak** what the agent promised, then check the words.
2. **Photograph** the policy pages, or add a PDF.
3. **Compare.** Each promise is marked *does not match*, *matches*, *not clear* or *not found*, with the line from the paper and its page or photo number.
4. **Listen** to the answer, and read the policy in simple words.
5. **Ask** the agent the questions the comparison raises.
6. **Download** the whole comparison as a PDF.

**11 languages:** Hindi, English, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil and Telugu.

## How it works

```mermaid
flowchart TD
    A["Spoken promise"] -->|Saaras v4| B["Text the user can correct"]
    B -->|Sarvam 105B| C["Labelled promises"]
    D["Policy photos or PDF"] -->|Document AI Extract| E["Policy details and where they are"]
    D -->|Document AI Parse| F["Full text of every page"]
    E --> G["Check each detail against the page text"]
    F --> G
    F -->|Sarvam 105B| H["Policy lines about the promise"]
    C --> H
    C --> I["Verdict, decided by code"]
    G --> I
    H --> I
    I --> J["Answer, policy line and questions"]
    J -->|Sarvam Translate| K["Policy lines in the user's language"]
    J -->|Bulbul v3| L["Read aloud"]
    J --> M["PDF report"]
```

## How it avoids guessing

- Sarvam 105B only labels what was said ("pay once", "guaranteed returns"). **Ordinary, tested code decides the verdict** in [`lib/compare.js`](lib/compare.js).
- Some promises need the policy's own clauses, such as "the income grows 5% every year". Sarvam 105B finds the likely lines, then each line is compared with the promise **by itself**, and a firm answer must come out the same in two of three readings. The numbers must agree, lines on another subject are dropped, and lines that disagree give "not clear". The model points at lines by number, so every quote is the policy's own text and page. See [`lib/clauses.js`](lib/clauses.js).
- If the paper has a space for a detail but it is empty, as in a sample policy, the answer is "not clear", never a guess.
- If the paper is silent, the answer is "not found". If the wording is vague or the photo was hard to read, it is "not clear".
- **Every cited line is checked twice.** A second Document AI job reads the full text of each page. If a line is not on the page it points to, the reference is corrected, or the detail is marked unclear and cannot support a verdict. See [`lib/verify.js`](lib/verify.js).
- A translated clause is dropped if any number in it changed. The original line is always shown.
- It never says anyone lied. It shows what does not match.

## Sarvam products used

| Product | Job | Code |
|---|---|---|
| Saaras v4 | Turns the spoken promise into text | [`api/transcribe.js`](api/transcribe.js) |
| Document AI (Extract) | Reads the policy and says where each detail is | [`lib/facts.js`](lib/facts.js) |
| Document AI (Parse) | Reads every page in full, to check the evidence | [`lib/verify.js`](lib/verify.js) |
| Sarvam 105B, on Token Factory | Labels each promise, finds and compares policy clauses; translated the app's wording | [`lib/promises.js`](lib/promises.js), [`lib/clauses.js`](lib/clauses.js) |
| Sarvam Translate | Puts the policy's own lines into the user's language | [`api/translate.js`](api/translate.js) |
| Bulbul v3 | Reads the result aloud | [`api/speak.js`](api/speak.js) |

All calls go through one small client, [`lib/sarvam.js`](lib/sarvam.js). Each successful call can be logged with its estimated cost and shown on a [Grafana dashboard](monitoring/setup.md). By those estimates, reading a policy costs about ₹1.50 a page, before the comparison.

## Run it

Needs Node 22 or later and a [Sarvam API key](https://indus.sarvam.ai/).

```bash
npm install
cp .env.example .env   # add your key
npm run dev            # http://localhost:3000
npm test               # needs no API key and uses no credits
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
