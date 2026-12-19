# TaxShift: tax-year-aware capital-gains answers for Q

An unofficial demo built from public information for [WealthQ](https://wealthq.ai)'s household CFO, Q. Not affiliated with WealthQ, not tax advice.

**The problem.** Q answers money questions for Indian households, and tax answers depend on the date. Equity LTCG went from 10% to 12.5% for sales on or after 23 Jul 2024 ([Budget speech](https://www.indiabudget.gov.in/budget2024-25/doc/Budget_Speech.pdf)); from 1 Apr 2026 the Income-tax Act 2025 replaced the 1961 Act and renumbered it, so 112A is now 198 ([salient features](https://www.incometaxindia.gov.in/documents/d/guest/english-salient-features-of-new-income-tax-act-pdf)); and nothing is enacted yet for tax year 2027-28. A model answering from memory blends these. In this repo's eval a plain model got 35% of such questions wrong.

**What the demo shows** (`npm run dev`, one page): the same sale on four dates gets four different rules; a playground over a sample SIP statement that frames the question, picks rules by date, runs FIFO lot by lot and then answers, asks for the one fact that changes the tax, or abstains (unsettled tax year, sources that disagree); a plain model's saved answer to the same question; the measured results; the limits.

## Run

```
npm install && npm run dev     # the page, offline, no keys
npm run check                  # 81 unit tests + Eval B thresholds (offline) + type-check + build
npm run eval                   # re-run both evals and REPORT.md (only uncached questions call the LLM)
```

## How it works (`src/engine/`, TypeScript, no dependencies)

- `rules.ts`: about 45 rule records (rate, threshold, exemption, rebate, slabs, cess, set-off), each with concept, Act, section, effective dates, status (enacted / proposed / reported) and sources. Disagreeing sources are separate records in one conflict group, never merged.
- `frame.ts`: question → frame (intent, asset, sale and buy dates, units, amounts, facts, English or Hinglish). Regex and keyword-distance based.
- `lots.ts`, `calc.ts`: FIFO lots, grandfathering (31 Jan 2018 FMV), the 23 Jul 2024 split, debt funds (50AA vs indexation), the per-PAN exemption pooled across the year, slab tax, rebate (never on 112A/198 gains), basic-exemption shortfall, marginal relief, cess. Tax caused by a sale = tax with it minus tax without it.
- `resolver.ts`: picks the record for a concept on a date and records issues (no rule, unverified section, conflict, pending change).
- `policy.ts`: answer, ask or abstain. A fact is asked for only if it changes the answer (income, regime, gains so far, exact date); a tax year after today's is shown as a labelled scenario, not an answer. `format.ts` has the post-check that flags numbers the engine did not produce.

## Evaluation (full numbers in [REPORT.md](REPORT.md))

- **TaxShift-300** (`scripts/gen-taxshift300.ts`): 300 synthetic questions (241 English, 59 Hinglish) across the 2024 cutover, the 2026 renumbering, unenacted years, missing facts, lookups and out-of-scope, labelled by an independent oracle (`scripts/oracle.ts`). On the 95 in-scope items of a stratified 100: TaxShift 100% (95% CI 96–100), plain Claude Sonnet 65.3% (55–74); difference 25–45 points (paired bootstrap). Stale-rule rate 0% vs 6.9%.
- **30 hand-worked cases** (`data/eval/hand30.json`, working included): TaxShift 30/30, plain model 22/30.
- **FABRIC** (Income Tax, Mutual Funds, Recent Changes; 59 questions, 53 graded by the judge): plain model 75.5% (62–85) vs the paper's 78–83% for top models. Giving the model TaxShift's rule records as restrictive context made in-scope answers *worse* (46.7% vs 80%, n=15) because it withheld parts the records did not cover. Kept as measured.

LLM calls go through `scripts/llm.ts` (`claude -p --model sonnet --json-schema`, or the Anthropic API when `ANTHROPIC_API_KEY` is set). About 300 calls in total; every answer is cached in `cache/llm/` and committed, so all evals re-run offline.

## How it would plug into Q

Q keeps writing the reply. For capital-gains, rate or section questions it calls TaxShift as a tool with the parsed CAS lots and known facts, and gets back a decision: figures with rule ids and sources, the one question to ask, or the reason to abstain. A new Finance Act is a few new dated records; old answers stay reproducible.

## Honest limits

- TaxShift's own 100% on TaxShift-300 is not evidence of general accuracy: I wrote the templates while building the parser and labelled them. Real users' phrasing will break the regex frame extractor; the next step is an LLM frame extractor checked by the same policy.
- It declines a lot: 172 of 300 answered; 63 asks, 65 abstentions.
- Unverified 2025 Act numbers (50AA, old-regime slabs, standard deduction, set-off) abstain. The brief's "87A → 159" could not be verified; Taxmann says 156, a mapping tool says "155/156", so TaxShift reports a conflict.
- Judgement calls: the Rs 1.25 lakh exemption applies to all of FY 2024-25; the FY 2023-25 new-regime rebate on 111A gains is disputed, so it is reported as a conflict. Budget 2027 changes are "reported", not law.
- Scope: resident individuals, listed equity and mutual funds, income under Rs 50 lakh (no surcharge). No property, crypto, F&O, NRIs, ESOPs, international funds.

## Data and licence

FABRIC by Rajkiran Panuganti (Cerebro Labs), CC BY 4.0, from [Hugging Face](https://huggingface.co/datasets/agenticclass/fabric) (paper: SSRN abstract 6576883); only the one parquet file was downloaded, converted to `fabric.json`, and the dataset card is kept in `data/fabric/README.md`. TaxShift-300, the hand-worked cases and the code are mine, MIT ([LICENSE](LICENSE)).
