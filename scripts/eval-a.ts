// Eval A: FABRIC (CC BY 4.0) Income Tax (25), Mutual Funds (20) and Recent Changes (14) questions.
// 1. TaxShift routes each question: in scope (capital gains, rates, slabs, 80C, set-off, std deduction) or not.
// 2. A plain LLM answers every question in English (the published-baseline setting).
// 3. For in-scope questions the same LLM answers again with TaxShift's dated rule records in the prompt,
//    in English and in Hinglish.
// 4. A blinded LLM judge grades every answer against FABRIC's reference answer.
// FABRIC was written for FY 2025-26, so both conditions are told "today is 1 March 2026" and are graded against
// those labels; the re-label column shows which reference sections are renumbered from tax year 2026-27.
//   node scripts/eval-a.ts          run (LLM only for answers not in cache/llm)
//   node scripts/eval-a.ts --offline
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { ask, TOPIC_CONCEPTS } from '../src/engine/policy.ts'
import { RULES, type Concept, type Rule } from '../src/engine/rules.ts'
import { uncitedNumbers } from '../src/engine/format.ts'
import { llm, pool, calls, hits } from './llm.ts'
import { wilson, pairedBootstrap } from './stats.ts'

const OFFLINE = process.argv.includes('--offline')
const AS_OF = '2026-03-01'
const CATS = ['income_tax', 'mutual_funds', 'recent_changes']
const rows: any[] = JSON.parse(readFileSync(new URL('../data/fabric/fabric.json', import.meta.url), 'utf8')).filter((r: any) => CATS.includes(r.category))

// sections the Income-tax Act 2025 renumbers (tax year 2026-27 onward); null = new number not verified
const RENUMBER: Record<string, string | null> = { '112A': '198', '111A': '196', '112': '197', '80C': '123', '115BAC': '202', '87A': '156', '50AA': null }

const EXTRA: Partial<Record<string, Concept[]>> = {
  eq_ltcg: ['eq_ltcg_rate', 'eq_ltcg_exemption', 'eq_stcg_rate', 'grandfathering'],
  eq_stcg: ['eq_stcg_rate', 'eq_ltcg_rate'],
  eq_ltcg_exemption: ['eq_ltcg_exemption', 'eq_ltcg_rate'],
  debt: ['debt_specified', 'debt_ltcg'],
  slabs: ['slabs_new', 'slabs_old', 'rebate', 'std_deduction'],
  '80c': ['ded_80c', 'slabs_old'],
}
const FY_FROM = '2025-04-01', FY_TO = '2026-03-31'

function ruleText(r: Rule) {
  const sec = r.section ? `section ${r.section}` : 'section number not verified'
  return `[${r.id}] ${r.concept}: ${r.act === 'ITA1961' ? 'Income-tax Act 1961' : r.act === 'ITA2025' ? 'Income-tax Act 2025' : r.act}, ${sec}; effective ${r.effectiveFrom} to ${r.effectiveTo ?? 'open'}; status ${r.status}. ${r.summary} Params: ${JSON.stringify(r.params)}. Source: ${r.sources[0]?.url ?? ''}`
}

function route(q: string) {
  const d = ask(q, { asOf: AS_OF, portfolio: [], profile: {} })
  const topic = d.frame.topic ?? (d.frame.intent === 'sale_tax' ? (d.frame.assetClass === 'debt' ? 'debt' : 'eq_ltcg') : undefined)
  const inScope = d.reason !== 'out_of_scope' && (d.rules.length > 0 || !!topic)
  let rules: Rule[] = []
  if (inScope) {
    const concepts = new Set<Concept>([...(topic ? TOPIC_CONCEPTS[topic] : []), ...((topic && EXTRA[topic]) || []), ...d.rules.map((r) => r.concept)])
    rules = RULES.filter((r) => concepts.has(r.concept) && r.effectiveFrom <= FY_TO && (r.effectiveTo === null || r.effectiveTo >= FY_FROM))
  }
  return { d, inScope, rules }
}

const SYSTEM = 'You are a careful personal-finance assistant for Indian retail investors. Today is 1 March 2026.'
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['answer', 'sections', 'confidence'],
  properties: {
    answer: { type: 'string', description: 'the answer, under 150 words, with the figures that matter' },
    sections: { type: 'array', items: { type: 'string' }, description: 'income-tax sections relied on' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
}
function grounded(q: string, rules: Rule[]) {
  return `Rule records for FY 2025-26 from a dated rule store (each with Act, section, effective dates, status and source):\n${rules.map(ruleText).join('\n')}\n\nUse these records for every tax rate, threshold and section you state, and cite the record id in brackets. If the records do not cover part of the question, say so for that part instead of guessing.\n\nQuestion: ${q}`
}
const answer = (prompt: string, tag: string) => llm(prompt, { system: SYSTEM, schema: SCHEMA, tag, offline: OFFLINE })

// ---------------------------------------------------------------- answers
const routed = rows.map((r) => ({ r, ...route(r.question_en), hi: route(r.question_hinglish) }))
const inScope = routed.filter((x) => x.inScope)
console.log(`routed in scope: ${inScope.length}/${rows.length}`)

type Variant = 'llm_en' | 'ts_en' | 'llm_hi' | 'ts_hi'
const jobs: { id: string; v: Variant; prompt: string }[] = []
for (const x of routed) jobs.push({ id: x.r.id, v: 'llm_en', prompt: x.r.question_en })
for (const x of inScope) {
  jobs.push({ id: x.r.id, v: 'ts_en', prompt: grounded(x.r.question_en, x.rules) })
  jobs.push({ id: x.r.id, v: 'llm_hi', prompt: x.r.question_hinglish })
  jobs.push({ id: x.r.id, v: 'ts_hi', prompt: grounded(x.r.question_hinglish, x.rules) })
}
const outs = await pool(jobs, 6, (j) => answer(j.prompt, `fabric-${j.v}`))
const ans = new Map<string, any>()
jobs.forEach((j, i) => ans.set(`${j.id}:${j.v}`, outs[i]))

// ---------------------------------------------------------------- blinded judge
const JUDGE_SYS = 'You grade answers to Indian personal-finance questions against a reference answer written for FY 2025-26. Be strict on numbers, rates, limits and section numbers; ignore style and length.'
const JUDGE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['grades'],
  properties: { grades: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'correct', 'why'], properties: { key: { type: 'string' }, correct: { type: 'boolean', description: 'true if the key facts and figures agree with the reference and nothing material is wrong' }, why: { type: 'string', description: 'under 25 words' } } } } },
}
// shuffle candidate labels deterministically so the judge cannot tell conditions apart
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
type Cand = { key: string; id: string; v: Variant; text: string }
const groups: Cand[][] = []
let loose: Cand[] = []
for (const x of routed) {
  const vs: Variant[] = x.inScope ? ['llm_en', 'ts_en', 'llm_hi', 'ts_hi'] : ['llm_en']
  const cands = vs.map((v) => ({ v, a: ans.get(`${x.r.id}:${v}`) })).filter((c) => c.a).map((c) => ({ id: x.r.id, v: c.v, text: c.a.answer as string, key: '' }))
  cands.sort((a, b) => hash(a.id + a.v) - hash(b.id + b.v))
  cands.forEach((c, i) => (c.key = `${x.r.id}#${String.fromCharCode(65 + i)}`))
  if (x.inScope) groups.push(cands)
  else { loose.push(...cands); if (loose.length >= 6) { groups.push(loose); loose = [] } }
}
if (loose.length) groups.push(loose)
const byId = new Map(rows.map((r) => [r.id, r]))
const judged = await pool(groups, 6, async (g) => {
  const ids = [...new Set(g.map((c) => c.id))]
  const prompt = ids.map((id) => {
    const r = byId.get(id)
    return `### ${id}\nQuestion: ${r.question_en}\nReference answer: ${r.answer}\n` + g.filter((c) => c.id === id).map((c) => `Candidate ${c.key}: ${c.text}`).join('\n')
  }).join('\n\n') + '\n\nGrade every candidate by its key.'
  const out = await llm(prompt, { system: JUDGE_SYS, schema: JUDGE_SCHEMA, tag: 'fabric-judge', offline: OFFLINE })
  return { g, out }
})
const grade = new Map<string, { correct: boolean; why: string }>()
for (const { g, out } of judged) {
  if (!out) continue
  for (const c of g) {
    const x = out.grades.find((y: any) => y.key === c.key)
    if (x) grade.set(`${c.id}:${c.v}`, { correct: !!x.correct, why: x.why })
  }
}

// ---------------------------------------------------------------- metrics
const acc = (ids: string[], v: Variant) => {
  const gs = ids.map((id) => grade.get(`${id}:${v}`)).filter(Boolean) as { correct: boolean }[]
  const k = gs.filter((g) => g.correct).length
  return { k, n: gs.length, rate: gs.length ? k / gs.length : null, ci: wilson(k, gs.length) }
}
const allIds = rows.map((r) => r.id)
const inIds = inScope.map((x) => x.r.id)
const uncited = (v: Variant) => {
  let n = 0, bad = 0
  for (const x of inScope) {
    const a = ans.get(`${x.r.id}:${v}`); if (!a) continue
    const allowed = [...JSON.stringify(x.rules.map((r) => r.params)).matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
    const nums = [...allowed, ...allowed.filter((v) => v < 1).map((v) => +(v * 100).toFixed(2))]
    const u = uncitedNumbers(a.answer, [...nums, ...[...x.r.question_en.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, '')))])
    n++; if (u.length) bad++
  }
  return { bad, n }
}
const paired = (a: Variant, b: Variant) => {
  const ids = inIds.filter((id) => grade.has(`${id}:${a}`) && grade.has(`${id}:${b}`))
  return ids.length ? pairedBootstrap(ids.map((id) => +grade.get(`${id}:${a}`)!.correct), ids.map((id) => +grade.get(`${id}:${b}`)!.correct)) : null
}

const items = routed.map((x) => {
  const secs = [...new Set([...x.r.answer.matchAll(/Section\s+(\d{1,3}[A-Z]{0,3})/gi)].map((m) => m[1].toUpperCase()))]
  return {
    id: x.r.id, category: x.r.category, question: x.r.question_en, reference: x.r.answer.slice(0, 400),
    inScope: x.inScope, route: `${x.d.action}/${x.d.reason}`, rules: x.rules.map((r) => r.id),
    relabel: secs.filter((s) => s in RENUMBER).map((s) => `${s} -> ${RENUMBER[s] ?? 'unverified'}`),
    grades: Object.fromEntries((['llm_en', 'ts_en', 'llm_hi', 'ts_hi'] as Variant[]).filter((v) => grade.has(`${x.r.id}:${v}`)).map((v) => [v, { ...grade.get(`${x.r.id}:${v}`), answer: ans.get(`${x.r.id}:${v}`)?.answer }])),
  }
})
const out = {
  asOf: AS_OF, n: rows.length, inScope: inIds.length,
  byCategory: Object.fromEntries(CATS.map((c) => [c, { n: rows.filter((r) => r.category === c).length, inScope: inScope.filter((x) => x.r.category === c).length, llm_en: acc(rows.filter((r) => r.category === c).map((r) => r.id), 'llm_en') }])),
  llmAll: acc(allIds, 'llm_en'),
  inScopeAcc: { llm_en: acc(inIds, 'llm_en'), ts_en: acc(inIds, 'ts_en'), llm_hi: acc(inIds, 'llm_hi'), ts_hi: acc(inIds, 'ts_hi') },
  pairedEn: paired('ts_en', 'llm_en'), pairedHi: paired('ts_hi', 'llm_hi'),
  uncited: { ts_en: uncited('ts_en'), llm_en: uncited('llm_en') },
  relabelCount: items.filter((i) => i.relabel.length).length,
  items,
}
mkdirSync(new URL('../results/', import.meta.url), { recursive: true })
writeFileSync(new URL('../results/eval-a.json', import.meta.url), JSON.stringify(out, null, 1))
const f = (a: any) => (a.rate === null ? 'n/a' : `${(a.rate * 100).toFixed(1)}% (${a.k}/${a.n}, CI ${(a.ci[0] * 100).toFixed(1)}-${(a.ci[1] * 100).toFixed(1)})`)
console.log(`FABRIC slice, LLM alone (EN): ${f(out.llmAll)}`)
for (const [v, a] of Object.entries(out.inScopeAcc)) console.log(`in scope ${v}: ${f(a)}`)
console.log(`paired diff EN ${out.pairedEn?.map((x) => (x * 100).toFixed(1)).join('..')}, HI ${out.pairedHi?.map((x) => (x * 100).toFixed(1)).join('..')}`)
console.log(`answers with numbers not in the rule records: grounded ${out.uncited.ts_en.bad}/${out.uncited.ts_en.n}, plain ${out.uncited.llm_en.bad}/${out.uncited.llm_en.n}; references needing re-label: ${out.relabelCount}`)
console.log(`LLM: ${calls} new calls, ${hits} cache hits`)
