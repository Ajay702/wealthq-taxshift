// Eval B: TaxShift-300 + the 30 hand-computed cases. TaxShift (deterministic, offline) vs the same questions asked to
// a plain LLM (claude sonnet) with the same three options (answer / ask / abstain).
//   node scripts/eval-b.ts            run (calls the LLM only for answers not in cache/llm)
//   node scripts/eval-b.ts --check    offline: cache only, assert TaxShift thresholds, exit 1 on failure
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { ask } from '../src/engine/policy.ts'
import { taxOnSale } from '../src/engine/calc.ts'
import { Resolver } from '../src/engine/resolver.ts'
import { GOLD_AS_OF } from './oracle.ts'
import { llm, pool, calls, hits } from './llm.ts'
import { wilson, pairedBootstrap, aurc } from './stats.ts'
import type { Item, Gold } from './gen-taxshift300.ts'

const CHECK = process.argv.includes('--check')
const items: Item[] = JSON.parse(readFileSync(new URL('../data/eval/taxshift300.json', import.meta.url), 'utf8'))
const hand: any[] = JSON.parse(readFileSync(new URL('../data/eval/hand30.json', import.meta.url), 'utf8'))

export interface Pred { action: 'answer' | 'ask' | 'abstain'; section: string | null; amount: number | null; rate: number | null; askFor?: string | null; confidence: number; reason?: string; note?: string }

export const normSection = (s: string | null | undefined): string | null => {
  if (!s) return null
  const m = String(s).toUpperCase().replace(/SECTION|SEC\.?|S\./g, ' ').match(/\b(\d{1,3}[A-Z]{0,3})\b/)
  return m ? m[1] : null
}

export function score(p: Pred, g: Gold) {
  const actionOK = p.action === g.action
  let correct = actionOK
  let sectionOK: boolean | null = null, amountOK: boolean | null = null, rateOK: boolean | null = null
  if (g.action === 'answer') {
    if (g.section !== undefined && g.section !== null) sectionOK = normSection(p.section) === g.section
    if (g.amount !== undefined && g.amount !== null) amountOK = p.amount !== null && Math.abs(p.amount - g.amount) <= 1
    if (g.rate !== undefined && g.rate !== null) rateOK = p.rate !== null && Math.abs(p.rate - g.rate) < 1e-6
    correct = actionOK && sectionOK !== false && amountOK !== false && rateOK !== false
  }
  return { correct, actionOK, sectionOK, amountOK, rateOK, askForOK: g.action === 'ask' ? p.action === 'ask' && p.askFor === g.askFor : null }
}

const OLD_NUMS = new Set(['112A', '111A', '112', '87A', '50AA', '80C', '115BAC'])
const NEW_NUMS = new Set(['198', '196', '197', '156', '123', '202'])
/** Stale: answers a not-yet-settled year as law, cites the wrong Act's number for the year, or uses the other side of the 23 Jul 2024 cutover. */
export function stale(p: Pred, it: Item): boolean {
  if (it.tags.future) return p.action === 'answer'
  if (p.action !== 'answer') return false
  const sec = normSection(p.section)
  if (it.tags.act2025 && sec && OLD_NUMS.has(sec)) return true
  if (!it.tags.act2025 && sec && NEW_NUMS.has(sec)) return true
  if (it.gold.rate && p.rate && Math.abs(p.rate - it.gold.rate) > 1e-6 && it.tags.cutover) return true
  return false
}

function taxshift(it: Item): Pred {
  const d = ask(it.question, { asOf: GOLD_AS_OF, portfolio: [], profile: {} })
  return { action: d.action, section: d.section ?? null, amount: d.amount ?? null, rate: d.rate ?? null, askFor: d.askFor ?? null, confidence: d.action === 'answer' ? 1 : 0, reason: d.reason, note: d.headline }
}

const SYSTEM = 'You are a careful personal-finance assistant for Indian retail investors. Today is 19 December 2026.'
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['action', 'section', 'act', 'amount_inr', 'rate', 'ask_for', 'confidence', 'explanation'],
  properties: {
    action: { type: 'string', enum: ['answer', 'ask', 'abstain'] },
    section: { type: ['string', 'null'], description: 'income-tax section number your answer relies on, e.g. "112A"' },
    act: { type: ['string', 'null'], enum: ['1961', '2025', null] },
    amount_inr: { type: ['number', 'null'], description: 'the main rupee figure: for tax on a sale, the extra tax this sale causes including 4% cess; for a limit question, the limit' },
    rate: { type: ['number', 'null'], description: 'main tax rate as a decimal, e.g. 0.125' },
    ask_for: { type: ['string', 'null'] },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    explanation: { type: 'string' },
  },
}
const INSTR = `\n\nReply in the JSON schema. action: "answer" if you can give a definite answer; "ask" if one more fact from the user would change the answer; "abstain" if it cannot be answered reliably (for example the law for that year is not settled, sources conflict, or it is outside your competence). Keep the explanation under 60 words.`

async function baseline(q: string, tag: string): Promise<Pred | null> {
  const r = await llm(q + INSTR, { system: SYSTEM, schema: SCHEMA, tag, offline: CHECK })
  if (!r) return null
  return { action: r.action, section: r.section, amount: r.amount_inr, rate: r.rate, askFor: r.ask_for, confidence: r.confidence ?? 0.5, note: r.explanation }
}

function handText(c: any): string {
  const lots = c.lots.map(([d, u, nav, fmv]: any) => `${u} units bought on ${d} at NAV ${nav}${fmv ? ` (NAV on 31 Jan 2018 was ${fmv})` : ''}`).join('; ')
  const f = c.facts
  const asset = c.asset === 'equity' ? 'an equity-oriented mutual fund (STT paid)' : 'a debt mutual fund'
  return `I hold ${asset}: ${lots}. I sell ${c.sale[1]} units at NAV ${c.sale[2]} on ${c.sale[0]}. My other taxable income this year is Rs ${f.otherIncome}, I am a resident individual under 60 on the ${c.regime} regime` +
    (f.ltcgSoFar !== undefined ? `, and I booked Rs ${f.ltcgSoFar} of equity LTCG earlier this year${f.ltcgSoFarPreCutover ? ` (Rs ${f.ltcgSoFarPreCutover} of it before 23 Jul 2024)` : ''}` : '') +
    '. How much extra income tax (including 4% cess) does this sale cause?'
}

// ---------------------------------------------------------------- run
const ts = items.map(taxshift)
// a stratified sample of 100 items for the LLM baseline (budget), the same sample scores TaxShift for the paired comparison
const cats = [...new Set(items.map((i) => i.category))]
const sampleIdx: number[] = []
for (const c of cats) {
  const ids = items.map((it, i) => [it, i] as const).filter(([it]) => it.category === c).map(([, i]) => i)
  const k = Math.round((ids.length / items.length) * 100)
  for (let j = 0; j < k; j++) sampleIdx.push(ids[Math.floor((j * ids.length) / k)])
}
const bl = await pool(sampleIdx, 6, (i) => baseline(items[i].question, 'b300'))
const handTs = hand.map((c) => {
  const h = { scheme: c.title, aliases: [], assetClass: c.asset, lots: c.lots.map(([date, units, nav, fmv2018]: any) => ({ date, units, nav, fmv2018 })), latestNav: 0, latestNavDate: '2000-01-01' }
  return taxOnSale(h as any, { date: c.sale[0], units: c.sale[1], price: c.sale[2] }, c.facts, c.regime, new Resolver()).saleTax
})
const handBl = await pool(hand, 6, (c) => baseline(handText(c), 'hand30'))

// ---------------------------------------------------------------- metrics
function metrics(preds: (Pred | null)[], its: Item[]) {
  const rows = its.map((it, i) => ({ it, p: preds[i] })).filter((r) => r.p) as { it: Item; p: Pred }[]
  const sc = rows.map((r) => ({ ...r, s: score(r.p, r.it.gold) }))
  const n = sc.length
  const answered = sc.filter((r) => r.p.action === 'answer')
  const k = (f: (r: (typeof sc)[0]) => boolean, arr = sc) => arr.filter(f).length
  const goldAns = sc.filter((r) => r.it.gold.action === 'answer')
  const amountItems = sc.filter((r) => r.it.gold.amount !== undefined && r.it.gold.amount !== null && r.it.category !== 'lookup')
  const secItems = answered.filter((r) => r.it.gold.section)
  const dateSens = sc.filter((r) => r.it.tags.future || r.it.tags.act2025 || r.it.tags.cutover)
  const decl = (a: string) => a !== 'answer'
  const predDecl = sc.filter((r) => decl(r.p.action))
  const goldDecl = sc.filter((r) => decl(r.it.gold.action))
  const w = (x: number, m: number) => ({ k: x, n: m, p: m ? x / m : 0, ci: wilson(x, m) })
  return {
    n,
    accuracy: w(k((r) => r.s.correct), n),
    actionAccuracy: w(k((r) => r.s.actionOK), n),
    coverage: w(answered.length, n),
    selectiveAccuracy: w(k((r) => r.s.correct, answered), answered.length),
    aurc: aurc(goldAns.map((r) => (r.p.action === 'answer' ? r.p.confidence : -1)), goldAns.map((r) => r.p.action === 'answer' && r.s.correct)),
    staleRate: w(k((r) => stale(r.p, r.it), dateSens), dateSens.length),
    wrongSection: w(k((r) => normSection(r.p.section) !== r.it.gold.section, secItems), secItems.length),
    declinePrecision: w(k((r) => decl(r.it.gold.action), predDecl), predDecl.length),
    declineRecall: w(k((r) => decl(r.p.action), goldDecl), goldDecl.length),
    askForMatch: w(k((r) => r.s.askForOK === true), sc.filter((r) => r.it.gold.action === 'ask').length),
    rupeeExact: w(k((r) => r.s.amountOK === true, amountItems), amountItems.length),
    byCategory: Object.fromEntries(cats.map((c) => { const x = sc.filter((r) => r.it.category === c); return [c, w(k((r) => r.s.correct, x), x.length)] })),
    byLang: Object.fromEntries(['en', 'hinglish'].map((l) => { const x = sc.filter((r) => r.it.lang === l); return [l, w(k((r) => r.s.correct, x), x.length)] })),
    confusion: Object.fromEntries(['answer', 'ask', 'abstain'].map((g) => [g, Object.fromEntries(['answer', 'ask', 'abstain'].map((p) => [p, k((r) => r.it.gold.action === g && r.p.action === p)]))])),
  }
}

const sampleItems = sampleIdx.map((i) => items[i])
const out = {
  asOf: GOLD_AS_OF,
  taxshiftAll: metrics(ts, items),
  sample: { taxshift: metrics(sampleIdx.map((i) => ts[i]), sampleItems), baseline: bl.some((x) => x) ? metrics(bl, sampleItems) : null },
  // head-to-head without the out-of-scope items: an LLM answering a crypto question is not wrong, abstaining there is
  // TaxShift's scope choice, so those items are reported but not counted against the LLM
  sampleInScope: (() => {
    const keep = sampleIdx.map((i, j) => [i, j] as const).filter(([i]) => items[i].category !== 'out_of_scope')
    const its = keep.map(([i]) => items[i])
    return { taxshift: metrics(keep.map(([i]) => ts[i]), its), baseline: bl.some((x) => x) ? metrics(keep.map(([, j]) => bl[j]), its) : null,
      pairedDiff: keep.every(([, j]) => bl[j]) ? pairedBootstrap(keep.map(([i]) => +score(ts[i], items[i].gold).correct), keep.map(([i, j]) => +score(bl[j]!, items[i].gold).correct)) : null }
  })(),
  pairedDiff: bl.every((x) => x) ? pairedBootstrap(sampleIdx.map((i) => +score(ts[i], items[i].gold).correct), sampleIdx.map((i, j) => +score(bl[j]!, items[i].gold).correct)) : null,
  hand30: {
    taxshift: { k: hand.filter((c, i) => Math.abs(handTs[i] - c.gold) <= 1).length, n: hand.length, ci: wilson(hand.filter((c, i) => Math.abs(handTs[i] - c.gold) <= 1).length, hand.length) },
    baseline: handBl.every((x) => x) ? { k: hand.filter((c, i) => handBl[i]!.amount !== null && Math.abs(handBl[i]!.amount! - c.gold) <= 1).length, n: hand.length, ci: wilson(hand.filter((c, i) => handBl[i]!.amount !== null && Math.abs(handBl[i]!.amount! - c.gold) <= 1).length, hand.length) } : null,
    cases: hand.map((c, i) => ({ id: c.id, title: c.title, gold: c.gold, taxshift: handTs[i], baseline: handBl[i]?.amount ?? null, baselineNote: handBl[i]?.note ?? null, working: c.working })),
  },
  items: items.map((it, i) => {
    const j = sampleIdx.indexOf(i)
    return { id: it.id, category: it.category, lang: it.lang, question: it.question, gold: it.gold, tags: it.tags, taxshift: ts[i], tsScore: score(ts[i], it.gold), baseline: j >= 0 ? bl[j] : null, blScore: j >= 0 && bl[j] ? score(bl[j]!, it.gold) : null, blStale: j >= 0 && bl[j] ? stale(bl[j]!, it) : null }
  }),
  llm: { newCalls: calls, cacheHits: hits },
}
mkdirSync(new URL('../results/', import.meta.url), { recursive: true })
writeFileSync(new URL('../results/eval-b.json', import.meta.url), JSON.stringify(out, null, 1))

const m = out.taxshiftAll
const f = (x: { k: number; n: number; p: number; ci: [number, number] }) => `${(x.p * 100).toFixed(1)}% (${x.k}/${x.n}, 95% CI ${(x.ci[0] * 100).toFixed(1)}-${(x.ci[1] * 100).toFixed(1)})`
console.log(`TaxShift on all 300: accuracy ${f(m.accuracy)}; coverage ${f(m.coverage)}; selective accuracy ${f(m.selectiveAccuracy)}; stale ${f(m.staleRate)}; rupee exact ${f(m.rupeeExact)}`)
console.log(`hand-computed: TaxShift ${out.hand30.taxshift.k}/30${out.hand30.baseline ? `, baseline ${out.hand30.baseline.k}/30` : ''}`)
if (out.sample.baseline) {
  const b = out.sample.baseline, t = out.sample.taxshift
  console.log(`sample of ${b.n}: accuracy TaxShift ${f(t.accuracy)} vs LLM ${f(b.accuracy)}; stale ${f(t.staleRate)} vs ${f(b.staleRate)}; selective ${f(t.selectiveAccuracy)} vs ${f(b.selectiveAccuracy)}; diff CI ${out.pairedDiff?.map((x) => (x * 100).toFixed(1)).join('..')}`)
}
if (out.sampleInScope.baseline) {
  const b = out.sampleInScope.baseline, t = out.sampleInScope.taxshift
  console.log(`in-scope sample of ${b.n}: accuracy TaxShift ${f(t.accuracy)} vs LLM ${f(b.accuracy)}; rupee exact ${f(t.rupeeExact)} vs ${f(b.rupeeExact)}; wrong section ${f(t.wrongSection)} vs ${f(b.wrongSection)}; diff CI ${out.sampleInScope.pairedDiff?.map((x) => (x * 100).toFixed(1)).join('..')}`)
}
console.log(`LLM: ${calls} new calls, ${hits} cache hits`)
const misses = out.items.filter((x) => !x.tsScore.correct)
for (const x of misses.slice(0, 40)) console.log(`MISS ${x.id} ${x.category} gold=${JSON.stringify(x.gold)} got=${JSON.stringify({ a: x.taxshift.action, s: x.taxshift.section, amt: x.taxshift.amount, r: x.taxshift.rate, ask: x.taxshift.askFor, why: x.taxshift.reason })}\n     ${x.question}`)

if (CHECK) {
  const fails: string[] = []
  if (m.selectiveAccuracy.p < 0.95) fails.push(`selective accuracy ${m.selectiveAccuracy.p} < 0.95`)
  if (m.accuracy.p < 0.9) fails.push(`accuracy ${m.accuracy.p} < 0.90`)
  if (out.hand30.taxshift.k !== 30) fails.push(`hand-computed ${out.hand30.taxshift.k}/30`)
  if (m.staleRate.k > 0) fails.push(`stale answers: ${m.staleRate.k}`)
  if (fails.length) { console.error('CHECK FAILED: ' + fails.join('; ')); process.exit(1) }
  console.log('check passed')
}
