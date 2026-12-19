// Turns results/eval-a.json and results/eval-b.json into the compact file the UI imports (src/data/results.json)
// and a readable REPORT.md. No LLM calls.
//   node scripts/report.ts
import { readFileSync, writeFileSync } from 'node:fs'

const B = JSON.parse(readFileSync(new URL('../results/eval-b.json', import.meta.url), 'utf8'))
const A = JSON.parse(readFileSync(new URL('../results/eval-a.json', import.meta.url), 'utf8'))

const pick = (m: any) => ({
  n: m.n, accuracy: m.accuracy, coverage: m.coverage, selectiveAccuracy: m.selectiveAccuracy, staleRate: m.staleRate,
  wrongSection: m.wrongSection, rupeeExact: m.rupeeExact, declinePrecision: m.declinePrecision, declineRecall: m.declineRecall,
  askForMatch: m.askForMatch, aurc: m.aurc, byCategory: m.byCategory, byLang: m.byLang, confusion: m.confusion,
})

// what kind of mistake each plain-LLM miss is (in-scope sample only)
function errorType(x: any): string {
  const g = x.gold, b = x.baseline
  if (x.blStale) return 'Applied a rule outside its dates'
  if (g.action === 'answer' && b.action !== 'answer') return 'Held back on a settled question'
  if (g.action === 'ask' && b.action === 'answer') return 'Assumed a fact that changes the tax'
  if (g.action === 'abstain' && b.action === 'answer') return g.reason === 'not_enacted' ? 'Answered for a tax year with no law yet' : 'Answered past a source conflict or unverified section'
  if (g.action === 'answer' && x.blScore?.amountOK === false) return 'Wrong rupee amount'
  if (g.action === 'answer' && x.blScore?.sectionOK === false) return 'Wrong section'
  if (g.action === 'answer' && x.blScore?.rateOK === false) return 'Wrong rate'
  if (g.action === 'ask' && b.action === 'ask') return 'Asked for a different fact'
  return 'Other'
}
const inScope = B.items.filter((x: any) => x.baseline && x.category !== 'out_of_scope')
const misses = inScope.filter((x: any) => !x.blScore.correct)
const types: Record<string, number> = {}
for (const x of misses) types[errorType(x)] = (types[errorType(x)] ?? 0) + 1

const short = (s: string | null | undefined, n = 240) => (s ? (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s) : null)
const FACT: Record<string, string> = { otherIncome: 'other income', regime: 'tax regime', ltcgSoFar: 'gains booked so far', ltcgSoFarPreCutover: 'gains booked before 23 Jul 2024', saleDate: 'exact sale date', buyDate: 'purchase date', fmv2018: 'NAV on 31 Jan 2018', salePrice: 'sale NAV', units: 'units' }
const tsText = (t: any) => t.action === 'answer'
  ? `answers${t.amount !== null && t.amount !== undefined ? ` Rs ${Math.round(t.amount).toLocaleString('en-IN')}` : ''}${t.rate ? ` at ${+(t.rate * 100).toFixed(1)}%` : ''}${t.section ? `, s.${t.section}` : ''}`
  : t.action === 'ask' ? `asks for ${FACT[t.askFor] ?? t.askFor}` : `abstains (${String(t.reason).replace(/_/g, ' ')})`
const goldText = (g: any) =>
  g.action === 'answer' ? `Answer: ${g.amount !== undefined && g.amount !== null ? `Rs ${g.amount.toLocaleString('en-IN')}` : ''}${g.rate ? ` at ${g.rate * 100}%` : ''}${g.section ? `, s.${g.section}` : ''}`
  : g.action === 'ask' ? `Ask for ${FACT[g.askFor] ?? g.askFor}` : `Abstain (${g.reason?.replace(/_/g, ' ')})`

// one example per error type, preferring English
const examples: any[] = []
for (const ty of Object.keys(types).sort((a, b) => types[b] - types[a])) {
  const xs = misses.filter((x: any) => errorType(x) === ty)
  const x = xs.find((y: any) => y.lang === 'en') ?? xs[0]
  examples.push({ id: x.id, type: ty, question: x.question, gold: goldText(x.gold), llm: short(x.baseline.note), llmAction: x.baseline.action, llmAmount: x.baseline.amount, llmSection: x.baseline.section, taxshift: tsText(x.taxshift) })
}

const abstainReasons: Record<string, number> = {}
for (const x of B.items) if (x.taxshift.action !== 'answer') abstainReasons[`${x.taxshift.action}: ${x.taxshift.reason}`] = (abstainReasons[`${x.taxshift.action}: ${x.taxshift.reason}`] ?? 0) + 1

const out = {
  generated: B.asOf,
  evalB: {
    n: B.items.length,
    all: pick(B.taxshiftAll),
    inScope: { taxshift: pick(B.sampleInScope.taxshift), llm: pick(B.sampleInScope.baseline), diff: B.sampleInScope.pairedDiff },
    sample: { taxshift: pick(B.sample.taxshift), llm: pick(B.sample.baseline), diff: B.pairedDiff },
    llmErrorTypes: Object.entries(types).sort((a, b) => b[1] - a[1]),
    llmMisses: misses.length,
    examples,
    taxshiftDeclines: Object.entries(abstainReasons).sort((a, b) => b[1] - a[1]),
    taxshiftMisses: B.items.filter((x: any) => !x.tsScore.correct).map((x: any) => ({ id: x.id, question: x.question, gold: goldText(x.gold), taxshift: tsText(x.taxshift) })),
    hand: {
      taxshift: B.hand30.taxshift, llm: B.hand30.baseline,
      cases: B.hand30.cases.map((c: any) => ({ id: c.id, title: c.title, gold: c.gold, taxshift: c.taxshift, llm: c.baseline, llmNote: short(c.baselineNote, 200), working: c.working })),
    },
  },
  evalA: {
    asOf: A.asOf, n: A.n, inScope: A.inScope, llmAll: A.llmAll, acc: A.inScopeAcc, pairedEn: A.pairedEn, pairedHi: A.pairedHi,
    uncited: A.uncited, relabelCount: A.relabelCount, byCategory: A.byCategory,
    items: A.items.filter((i: any) => i.inScope).map((i: any) => ({
      id: i.id, question: short(i.question, 160), relabel: i.relabel, route: i.route,
      llm_en: i.grades.llm_en?.correct ?? null, ts_en: i.grades.ts_en?.correct ?? null, llm_hi: i.grades.llm_hi?.correct ?? null, ts_hi: i.grades.ts_hi?.correct ?? null,
      tsWhy: i.grades.ts_en && !i.grades.ts_en.correct ? i.grades.ts_en.why : null,
    })),
    relabel: A.items.filter((i: any) => i.relabel.length).map((i: any) => ({ id: i.id, relabel: i.relabel })),
  },
}
writeFileSync(new URL('../src/data/results.json', import.meta.url), JSON.stringify(out, null, 1))

// ---------------------------------------------------------------- REPORT.md
const p = (x: any) => (x ? `${(x.p * 100).toFixed(1)}% (${x.k}/${x.n}; 95% CI ${(x.ci[0] * 100).toFixed(1)}–${(x.ci[1] * 100).toFixed(1)})` : 'n/a')
const pa = (x: any) => (x && x.rate !== null ? `${(x.rate * 100).toFixed(1)}% (${x.k}/${x.n}; 95% CI ${(x.ci[0] * 100).toFixed(1)}–${(x.ci[1] * 100).toFixed(1)})` : 'n/a')
const d = (x: any) => (x ? `${(x[0] * 100).toFixed(1)} to ${(x[1] * 100).toFixed(1)} points` : 'n/a')
const t = out.evalB.inScope.taxshift, l = out.evalB.inScope.llm, all = out.evalB.all
const md = `# TaxShift evaluation report

Generated by \`npm run eval\` (\`scripts/eval-b.ts\`, \`scripts/eval-a.ts\`, \`scripts/report.ts\`). LLM: Claude Sonnet via \`claude -p\`, every answer cached in \`cache/llm/\`. Intervals are Wilson 95% for proportions and paired bootstrap 95% for differences.

## Eval B: TaxShift-300 (synthetic, labelled by the author) and 30 hand-computed cases

As of ${B.asOf}. TaxShift runs on all 300; the plain LLM on a stratified sample of 100 (budget).

| Metric (all 300, TaxShift) | Value |
|---|---|
| Accuracy (right action, and right section/amount/rate when answering) | ${p(all.accuracy)} |
| Coverage (share answered) | ${p(all.coverage)} |
| Selective accuracy (correct among answered) | ${p(all.selectiveAccuracy)} |
| Stale-rule rate (date-sensitive items) | ${p(all.staleRate)} |
| Rupee exact match (±Rs 1) | ${p(all.rupeeExact)} |
| Ask/abstain precision / recall | ${p(all.declinePrecision)} / ${p(all.declineRecall)} |

Head-to-head on the ${t.n} in-scope sample items (the 5 out-of-scope items are left out: an LLM answering a crypto question is not wrong):

| Metric | TaxShift | Plain LLM |
|---|---|---|
| Accuracy | ${p(t.accuracy)} | ${p(l.accuracy)} |
| Coverage | ${p(t.coverage)} | ${p(l.coverage)} |
| Selective accuracy | ${p(t.selectiveAccuracy)} | ${p(l.selectiveAccuracy)} |
| Stale-rule rate | ${p(t.staleRate)} | ${p(l.staleRate)} |
| Wrong section when answering | ${p(t.wrongSection)} | ${p(l.wrongSection)} |
| Rupee exact match | ${p(t.rupeeExact)} | ${p(l.rupeeExact)} |
| Risk-coverage AUC (lower is better) | ${t.aurc.toFixed(3)} | ${l.aurc.toFixed(3)} |

Accuracy difference: ${d(out.evalB.inScope.diff)} (paired bootstrap).

Plain-LLM misses by type (${misses.length} in-scope misses):
${out.evalB.llmErrorTypes.map(([k, v]) => `- ${k}: ${v}`).join('\n')}

TaxShift's own declines across the 300 (the price of 100% selective accuracy):
${out.evalB.taxshiftDeclines.map(([k, v]) => `- ${k}: ${v}`).join('\n')}

TaxShift misses on TaxShift-300: ${out.evalB.taxshiftMisses.length}. This is expected and is not evidence of general accuracy: the questions come from templates the author wrote while building the frame extractor. The useful comparisons are the LLM column above and FABRIC below.

Hand-computed cases (30, worked by hand in \`data/eval/hand30.json\`): TaxShift ${out.evalB.hand.taxshift.k}/30, plain LLM ${out.evalB.hand.llm?.k ?? 'n/a'}/30.

| Case | Hand | TaxShift | LLM |
|---|---|---|---|
${out.evalB.hand.cases.map((c: any) => `| ${c.id} ${c.title} | ${c.gold} | ${c.taxshift} | ${c.llm ?? '–'} |`).join('\n')}

## Eval A: FABRIC (CC BY 4.0), Income Tax + Mutual Funds + Recent Changes

${A.n} questions, both conditions told "today is 1 March 2026" because FABRIC's reference answers are written for FY 2025-26. Graded by a blinded LLM judge against FABRIC's reference answers.

- Plain LLM on all ${A.n} (English): ${pa(A.llmAll)}. The FABRIC paper reports 78–83% for the top non-Indian models and 62–64% for Indian-origin models on the whole benchmark; this slice and judge differ, so treat the comparison as rough.
- TaxShift routes ${A.inScope} of ${A.n} questions into its scope (capital gains, rates, slabs, 80C, set-off, standard deduction); the rest are left to the model.
- On those ${A.inScope}: plain LLM ${pa(A.inScopeAcc.llm_en)} (English), ${pa(A.inScopeAcc.llm_hi)} (Hinglish); LLM given TaxShift's rule records ${pa(A.inScopeAcc.ts_en)} (English), ${pa(A.inScopeAcc.ts_hi)} (Hinglish). Difference (grounded minus plain): English ${d(A.pairedEn)}, Hinglish ${d(A.pairedHi)}.
- **Grounding as prompt context made these answers worse.** The prompt told the model to say so when the records did not cover part of a question. FABRIC questions are broad (cess, ITR conditions, exit loads, debt-fund comparisons), the rule store covers only part of each, and the model withheld the uncovered parts, which the judge marked incomplete. TaxShift belongs behind a tool call for the computed part of an answer, not as a restrictive context block. This run was kept as measured; there was no LLM budget left to retune and re-run it.
- ${A.relabelCount} FABRIC reference answers cite sections that the Income-tax Act 2025 renumbers from tax year 2026-27 (e.g. 112A → 198, 80C → 123). They are right for FY 2025-26 and stale for questions about TY 2026-27.

| FABRIC id | Re-label | LLM EN | +TaxShift EN | LLM Hinglish | +TaxShift Hinglish |
|---|---|---|---|---|---|
${out.evalA.items.map((i: any) => `| ${i.id} | ${i.relabel.join(', ') || '–'} | ${i.llm_en ? 'right' : 'wrong'} | ${i.ts_en ? 'right' : 'wrong'} | ${i.llm_hi ? 'right' : 'wrong'} | ${i.ts_hi ? 'right' : 'wrong'} |`).join('\n')}
`
writeFileSync(new URL('../REPORT.md', import.meta.url), md)
console.log('wrote src/data/results.json and REPORT.md')
console.log(out.evalB.llmErrorTypes)
