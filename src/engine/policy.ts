// The policy: given a question, decide to ANSWER (with a citation to the provision valid for that tax year), ASK for
// the one missing fact that changes the answer, or ABSTAIN (rule not enacted yet, sources conflict, section number
// unverified, or out of scope). Every answer carries the rule records it used.

import { addMonths, actFor, fmtDate, taxYearLabel, taxYearStart, type ISODate } from './dates.ts'
import { extractFrame, type Frame, type Topic } from './frame.ts'
import { NotEnoughUnits, unitsHeld, type Holding } from './lots.ts'
import { Resolver, type Issue } from './resolver.ts'
import { RULES, rulesAt, type Concept, type Rule } from './rules.ts'
import { taxOnSale, isLongTerm, type FactKey, type Facts, type Regime, type Sale, type SaleTax } from './calc.ts'
import { inr, pct, rs } from './format.ts'

export type Action = 'answer' | 'ask' | 'abstain'
export type Reason =
  | 'computed' | 'looked_up'
  | 'missing_fact'
  | 'not_enacted' | 'source_conflict' | 'unverified_section' | 'no_rule' | 'out_of_scope' | 'not_understood'

export interface Context {
  asOf: ISODate
  portfolio?: Holding[]
  profile?: Facts
}

export interface Line { label: string; value: string; ruleIds?: string[]; strong?: boolean }

export interface Decision {
  action: Action
  reason: Reason
  headline: string
  detail?: string
  frame: Frame
  facts: Facts
  taxYear?: number
  askFor?: FactKey
  holding?: Holding
  sale?: Sale
  calc?: SaleTax
  /** True when numbers are shown as a what-if under current law, not as the answer. */
  scenario?: boolean
  lines: Line[]
  rules: Rule[]
  issues: Issue[]
  notes: string[]
  /** For evaluation: the section the answer cites, the rupee amount, the rate. */
  section?: string | null
  act?: string
  amount?: number
  rate?: number
}

/** Incomes tried before asking for income: if the sale's tax is the same at all of them, income is not material. */
const INCOME_GRID = [0, 250000, 400000, 700000, 1000000, 1200000, 1500000, 2400000, 4800000]

const ASK_TEXT: Record<FactKey, string> = {
  saleDate: 'On what date did you sell (or plan to sell)? The date decides the tax year, and in FY 2024-25 the rates changed on 23 Jul 2024.',
  units: 'How many units are you selling?',
  salePrice: 'At what NAV, or for what total amount, did you sell?',
  buyDate: 'When did you buy them? Holding for more than 12 months makes the gain long-term.',
  cost: 'What did you pay for them and what did you sell them for (or what was the profit)?',
  otherIncome: 'What is your taxable income this year apart from capital gains? It decides whether the rebate or the basic exemption changes the tax.',
  regime: 'Are you on the new or the old tax regime? At your income the tax differs between them.',
  ltcgSoFar: 'Have you booked any other equity long-term gains this tax year, with any broker or fund? The Rs 1,25,000 exemption is shared across your PAN.',
  ltcgSoFarPreCutover: 'How much of those earlier gains was booked before 23 Jul 2024? Those are taxed at 10%, later ones at 12.5%.',
  fmv2018: 'Some units were bought before 1 Feb 2018. What was the NAV on 31 Jan 2018? Gains up to that date are grandfathered.',
}

const BLOCKING: Concept[] = ['eq_ltcg_rate', 'eq_stcg_rate', 'eq_ltcg_exemption', 'grandfathering', 'debt_specified', 'debt_ltcg', 'rebate_on_111a_new']

export function ask(question: string, ctx: Context, extra: Facts = {}): Decision {
  const frame = extractFrame(question, ctx.asOf)
  const facts: Facts = { ...ctx.profile, ...frame.facts, ...extra }
  const base = { frame, facts, lines: [], rules: [], issues: [], notes: [...frame.inferred] }
  if (frame.intent === 'out_of_scope')
    return { ...base, action: 'abstain', reason: 'out_of_scope', headline: 'Outside what TaxShift covers', detail: `Not answered: ${frame.outOfScope}. Hand this to a person.` }
  if (frame.intent === 'unknown')
    return { ...base, action: 'abstain', reason: 'not_understood', headline: 'Not sure what is being asked', detail: 'TaxShift answers tax on selling equity or debt fund units, and the rates, limits and sections behind them.' }
  if (frame.intent === 'sale_tax') return saleDecision(frame, facts, ctx, base)
  return lookupDecision(frame, facts, ctx, base)
}

// ------------------------------------------------------------------------------------------------ sale questions

function pickHolding(frame: Frame, ctx: Context): Holding | undefined {
  const hs = ctx.portfolio ?? []
  if (frame.schemeHint) {
    const m = hs.filter((h) => h.aliases.some((a) => a.replace(/\s/g, '') === frame.schemeHint || frame.schemeHint!.startsWith(a.replace(/\s/g, ''))))
    if (m.length === 1) return m[0]
  }
  return undefined
}

function askD(base: any, key: FactKey, frame: Frame, extra: Partial<Decision> = {}): Decision {
  return { ...base, ...extra, action: 'ask', reason: 'missing_fact', askFor: key, headline: 'One fact needed', detail: ASK_TEXT[key] }
}

function saleDecision(frame: Frame, facts: Facts, ctx: Context, base: any): Decision {
  if (!frame.saleDate) return askD(base, 'saleDate', frame)
  const portfolioHolding = pickHolding(frame, ctx)
  let holding: Holding
  let units: number | 'all'
  let price: number
  const notes: string[] = base.notes

  // the sale date may be known only to the month or year; ask only if that changes the tax year or a rate
  const saleDates = [frame.saleDate.from, frame.saleDate.to]
  const tys = new Set(saleDates.map(taxYearStart))
  const rateIds = new Set(saleDates.map((d) => [...rulesAt('eq_ltcg_rate', d), ...rulesAt('eq_stcg_rate', d)].map((r) => r.id).join()))
  if (tys.size > 1 || rateIds.size > 1) return askD(base, 'saleDate', frame)
  const saleDate = frame.saleDate.to

  if (portfolioHolding) {
    holding = portfolioHolding
    if (frame.units === undefined) return askD(base, 'units', frame, { holding })
    units = frame.units
    if (frame.salePrice) price = frame.salePrice
    else if (frame.saleValue && typeof units === 'number') price = frame.saleValue / units
    else if (saleDate >= holding.latestNavDate) {
      price = holding.latestNav
      notes.push(`priced at the latest NAV in your statement (${holding.latestNav} on ${fmtDate(holding.latestNavDate)})`)
    } else return askD(base, 'salePrice', frame, { holding })
    if (frame.buyDate) notes.push('FIFO decides which units are sold: the oldest units go first, whatever lot you had in mind')
  } else {
    // self-contained question: build one lot from what was said
    const asset = frame.assetClass ?? 'equity'
    let buyFrom: string | undefined
    let buyTo: string | undefined
    if (frame.buyDate) { buyFrom = frame.buyDate.from; buyTo = frame.buyDate.to }
    else if (frame.holdingMonths !== undefined) {
      const hm = asset === 'equity' ? 12 : 24
      if (frame.holdingMonths === hm || !frame.holdingExact) {
        // "after 12 months" can mean exactly 12 (short-term) or just over (long-term)
        if (Math.abs(frame.holdingMonths - hm) < 1) return askD(base, 'buyDate', frame)
      }
      buyFrom = buyTo = addMonths(saleDate, -Math.round(frame.holdingMonths))
      notes.push(`purchase date taken as ${fmtDate(buyFrom)} from "held ${frame.holdingMonths} months"`)
    } else return askD(base, 'buyDate', frame)
    // buy date known only roughly: ask if the extremes classify differently
    const hm = asset === 'equity' ? 12 : 24
    if (buyFrom !== buyTo) {
      const a = isLongTerm(buyFrom!, saleDate, hm)
      const b = isLongTerm(buyTo!, saleDate, hm)
      const grand = asset === 'equity' && buyFrom! < '2018-02-01' && buyTo! >= '2018-02-01'
      const debtSplit = asset === 'debt' && buyFrom! < '2023-04-01' && buyTo! >= '2023-04-01'
      if (a !== b || grand || debtSplit) return askD(base, 'buyDate', frame)
    }
    let buyNav: number
    let n = 1
    if (frame.gain !== undefined) { buyNav = frame.buyValue ?? 0; price = buyNav + frame.gain }
    else if (frame.buyValue !== undefined && frame.saleValue !== undefined) { buyNav = frame.buyValue; price = frame.saleValue }
    else if (frame.buyPrice !== undefined && frame.salePrice !== undefined && typeof frame.units === 'number') { n = frame.units; buyNav = frame.buyPrice; price = frame.salePrice }
    else return askD(base, 'cost', frame)
    holding = {
      scheme: asset === 'equity' ? 'Listed equity' : 'Debt fund', aliases: [], assetClass: asset,
      lots: [{ date: buyTo!, units: n, nav: buyNav, fmv2018: undefined }], latestNav: price, latestNavDate: saleDate,
    }
    units = n
  }
  const sale: Sale = { date: saleDate, units, price }
  const ty = taxYearStart(saleDate)
  const currentTy = taxYearStart(ctx.asOf)

  if (ty < 2018) return { ...base, action: 'abstain', reason: 'no_rule', headline: 'Too far back', detail: 'The rule store starts at FY 2018-19.', taxYear: ty }
  // a future tax year is not settled law: abstain rather than ask for facts we could not use anyway
  const need = (key: FactKey): Decision =>
    ty > currentTy
      ? { ...base, holding, sale, taxYear: ty, action: 'abstain', reason: 'not_enacted', scenario: true, headline: `The rules for ${taxYearLabel(ty)} are not settled yet`, detail: `${taxYearLabel(ty)} starts after today's tax year and its Finance Act has not been passed. Add your ${key === 'otherIncome' ? 'income' : 'details'} to see today's law applied as a scenario.` }
      : askD(base, key, frame, { holding, sale, taxYear: ty })
  // facts, in the order a person would ask them; regime only if it changes the answer

  const run = (regime: Regime, f: Facts) => {
    const R = new Resolver(RULES)
    try {
      return { R, calc: taxOnSale(holding, sale, f, regime, R) }
    } catch (e) {
      if (e instanceof NotEnoughUnits) return { R, err: `You hold ${e.held} units on that date, fewer than the ${e.asked} asked about.` }
      throw e
    }
  }
  const probe = run(facts.regime ?? 'new', { ...facts, otherIncome: facts.otherIncome ?? 0, ltcgSoFar: facts.ltcgSoFar ?? 0 })
  if ('err' in probe && probe.err) return { ...base, action: 'abstain', reason: 'not_understood', headline: 'Units don\'t match the statement', detail: probe.err, holding, sale, taxYear: ty }
  const hasLt = probe.calc!.rows.some((r) => r.kind === 'eq_lt')
  // if the answer is blocked anyway (no verified section, conflicting sources, out of scope), say so before asking
  const pre = gate({ ...base, holding, sale, calc: probe.calc, taxYear: ty, lines: saleLines(probe.calc!, facts.regime ?? 'new'), rules: [...probe.R.used.values()], issues: probe.R.issues, action: 'answer', reason: 'computed', headline: '' }, ty, currentTy, probe.R.issues, '')
  if (pre.action === 'abstain') return pre

  // other income: ask only if it changes the tax this sale causes (it often does not, e.g. a gain inside the exemption)
  if (facts.otherIncome === undefined) {
    const taxes = new Set<number>()
    for (const inc of INCOME_GRID) for (const rg of facts.regime ? [facts.regime] : (['new', 'old'] as Regime[])) {
      const r = run(rg, { ...facts, otherIncome: inc, ltcgSoFar: facts.ltcgSoFar ?? 0 })
      if (r.calc) taxes.add(Math.round(r.calc.saleTax))
    }
    if (taxes.size > 1) return need('otherIncome')
    facts = { ...facts, otherIncome: 0 }
    notes.push('your other income does not change this answer, so it was not asked')
  }
  if (facts.regime === undefined) {
    const other = run('old', { ...facts, ltcgSoFar: facts.ltcgSoFar ?? 0 })
    if (Math.round(other.calc!.saleTax) !== Math.round(probe.calc!.saleTax)) return need('regime')
    notes.push('the regime does not change this answer, so it was not asked')
  }
  if (hasLt && facts.ltcgSoFar === undefined) return need('ltcgSoFar')
  if (hasLt && ty === 2024 && (facts.ltcgSoFar ?? 0) > 0 && facts.ltcgSoFarPreCutover === undefined) return need('ltcgSoFarPreCutover')
  if (probe.calc!.missing.includes('fmv2018')) return need('fmv2018')

  const regime: Regime = facts.regime ?? 'new'
  const { R, calc } = run(regime, facts) as { R: Resolver; calc: SaleTax }
  const rules = [...R.used.values()]
  const lines = saleLines(calc, regime)
  const main = mainRule(calc, rules)
  const out: Decision = {
    ...base, facts, holding, sale, calc, taxYear: ty, lines, rules, issues: R.issues, notes: [...notes, ...calc.withSale.notes],
    section: main?.section ?? null, act: main?.act, amount: calc.saleTax, rate: main?.params.rate,
    action: 'answer', reason: 'computed', headline: '',
  }
  return gate(out, ty, currentTy, R.issues, `Tax caused by this sale: ${rs(calc.saleTax)}`)
}

/** Apply the abstain rules to a computed result; otherwise return it as an answer. */
function gate(d: Decision, ty: number, currentTy: number, issues: Issue[], answerHeadline: string): Decision {
  const label = taxYearLabel(ty)
  const oos = issues.find((i) => i.kind === 'out_of_scope')
  if (oos && oos.kind === 'out_of_scope') return { ...d, action: 'abstain', reason: 'out_of_scope', headline: 'Outside what TaxShift covers', detail: `Not answered: ${oos.reason}.`, scenario: true }
  if (ty > currentTy || issues.some((i) => i.kind === 'pending_change')) {
    const pend = issues.flatMap((i) => (i.kind === 'pending_change' ? i.rules : []))
    const extra = pend.length ? ` ${pend.map((r) => r.summary).join(' ')}` : ''
    return {
      ...d, action: 'abstain', reason: 'not_enacted', scenario: true, rules: [...d.rules, ...pend.filter((p) => !d.rules.includes(p))],
      headline: `The rules for ${label} are not settled yet`,
      detail: `${label} starts after today's tax year and its Finance Act has not been passed.${extra} The figures below apply today's law as a scenario, not an answer.`,
    }
  }
  const conflict = issues.find((i) => i.kind === 'conflict')
  if (conflict && conflict.kind === 'conflict')
    return {
      ...d, action: 'abstain', reason: 'source_conflict', scenario: true, rules: [...d.rules, ...conflict.rules.filter((r) => !d.rules.includes(r))],
      headline: 'Sources disagree on a rule this answer needs',
      detail: conflict.rules.map((r) => `${r.id}: ${r.summary}`).join(' / ') + ' The figures below use the stricter reading as a scenario.',
    }
  const unv = issues.find((i) => i.kind === 'unverified_section' && BLOCKING.includes(i.rule.concept))
  if (unv && unv.kind === 'unverified_section')
    return {
      ...d, action: 'abstain', reason: 'unverified_section', scenario: true,
      headline: `No verified section for this in ${label}`,
      detail: `${unv.rule.summary} TaxShift does not cite a provision it cannot source, so the figures below are a scenario.`,
    }
  const noRule = issues.find((i) => i.kind === 'no_rule')
  if (noRule && noRule.kind === 'no_rule') return { ...d, action: 'abstain', reason: 'no_rule', headline: 'No rule on file for that date', detail: `Nothing in the rule store covers ${noRule.concept} on ${fmtDate(noRule.date)}.` }
  const notes = [...d.notes]
  for (const i of issues) {
    if (i.kind === 'section_conflict') notes.push(`Section number: sources differ (${i.rules.map((r) => `s.${r.section} per ${r.sources[0].title.split(':')[0]}`).join('; ')}). The rule's value is the same.`)
    if (i.kind === 'unverified_section') notes.push(`${i.rule.id}: section number not verified (supporting rule, value unaffected).`)
  }
  return { ...d, notes, headline: answerHeadline, detail: d.detail ?? citeLine(d) }
}

function mainRule(calc: SaleTax, rules: Rule[]): Rule | undefined {
  const byGain = [...calc.rows].sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain))
  for (const r of byGain) {
    const rule = r.ruleId ? rules.find((x) => x.id === r.ruleId) : undefined
    if (rule) return rule
  }
  return undefined
}

const actName = (a: string) => (a === 'ITA2025' ? 'Income-tax Act 2025' : a === 'ITA1961' ? 'Income-tax Act 1961' : a)

function citeLine(d: Decision): string {
  if (!d.section && d.section !== undefined) return ''
  const ty = d.taxYear !== undefined ? taxYearLabel(d.taxYear) : ''
  return d.act ? `${actName(d.act)}, section ${d.section}, ${ty}, enacted.` : ''
}

function saleLines(c: SaleTax, regime: Regime): Line[] {
  const w = c.withSale
  const lines: Line[] = []
  const kinds: Record<string, string> = { eq_lt: 'Long-term gain', eq_st: 'Short-term gain', debt_lt: 'Long-term gain (debt)', slab: 'Gain taxed at slab rate' }
  for (const s of w.special) {
    const label = `${kinds[s.kind]} at ${pct(s.rate)}`
    lines.push({ label, value: rs(s.gross), ruleIds: s.ruleId ? [s.ruleId] : [] })
    if (s.exempt) lines.push({ label: 'Less yearly exemption (per PAN)', value: `- ${rs(s.exempt)}`, ruleIds: [] })
    if (s.beAdjust) lines.push({ label: 'Less unused basic exemption', value: `- ${rs(s.beAdjust)}`, ruleIds: [] })
    lines.push({ label: `Tax at ${pct(s.rate)} on ${rs(s.taxable)}`, value: rs(s.tax), ruleIds: s.ruleId ? [s.ruleId] : [] })
  }
  const slabG = c.rows.filter((r) => r.kind === 'slab').reduce((t, r) => t + r.gain, 0)
  if (slabG) lines.push({ label: 'Gain added to slab income', value: rs(slabG) })
  lines.push({ label: `Slab tax on other income${slabG ? ' + slab gains' : ''} (${regime} regime)`, value: rs(w.normalTax), ruleIds: w.slabRuleId ? [w.slabRuleId] : [] })
  if (w.rebate) lines.push({ label: 'Less rebate (not available against equity LTCG)', value: `- ${rs(w.rebate)}`, ruleIds: w.rebateRuleId ? [w.rebateRuleId] : [] })
  if (w.marginalRelief) lines.push({ label: 'Less marginal relief', value: `- ${rs(w.marginalRelief)}`, ruleIds: w.rebateRuleId ? [w.rebateRuleId] : [] })
  lines.push({ label: 'Cess at 4%', value: rs(w.cess), ruleIds: w.cessRuleId ? [w.cessRuleId] : [] })
  lines.push({ label: 'Tax for the year with this sale', value: rs(Math.round(w.total)) })
  lines.push({ label: 'Tax for the year without it', value: rs(Math.round(c.withoutSale.total)) })
  lines.push({ label: 'Tax caused by this sale', value: rs(c.saleTax), strong: true })
  return lines
}

// ------------------------------------------------------------------------------------------------ lookups

export const TOPIC_CONCEPTS: Record<Topic, Concept[]> = {
  eq_ltcg: ['eq_ltcg_rate'], eq_stcg: ['eq_stcg_rate'], eq_ltcg_exemption: ['eq_ltcg_exemption'], rebate: ['rebate'],
  rebate_111a: ['rebate_on_111a_new', 'rebate_on_special_new'], debt: ['debt_specified'], '80c': ['ded_80c'],
  slabs: ['slabs_new'], std_deduction: ['std_deduction'], set_off: ['set_off'],
}

function lookupDecision(frame: Frame, facts: Facts, ctx: Context, base: any): Decision {
  const topic = frame.topic!
  let from: string, to: string
  if (frame.saleDate?.granularity === 'day') from = to = frame.saleDate.from
  else if (frame.taxYear !== undefined) { from = `${frame.taxYear}-04-01`; to = `${frame.taxYear + 1}-03-31` }
  else if (frame.saleDate) { from = frame.saleDate.from; to = frame.saleDate.to }
  else {
    const t0 = taxYearStart(ctx.asOf)
    from = `${t0}-04-01`; to = `${t0 + 1}-03-31`
    base.notes.push(`no date given: answered for the current tax year, ${taxYearLabel(t0)}`)
  }
  const ty = taxYearStart(from)
  if (taxYearStart(to) !== ty) return askD(base, 'saleDate', frame)
  const currentTy = taxYearStart(ctx.asOf)
  let concepts = TOPIC_CONCEPTS[topic]
  if (topic === 'slabs' && facts.regime === 'old') concepts = ['slabs_old']
  const overlap = (r: Rule) => r.effectiveFrom <= to && (r.effectiveTo === null || r.effectiveTo >= from)
  let rs0 = RULES.filter((r) => concepts.includes(r.concept) && overlap(r))
  if (topic === 'rebate' && facts.regime) rs0 = rs0.filter((r) => r.params.regime === facts.regime)
  if (topic === 'rebate_111a') {
    if (facts.regime === 'old') rs0 = RULES.filter((r) => r.concept === 'rebate' && r.params.regime === 'old' && overlap(r))
    else rs0 = rs0.filter((r) => r.concept === 'rebate_on_111a_new' || !rs0.some((x) => x.concept === 'rebate_on_111a_new'))
  }
  const en = rs0.filter((r) => r.status === 'enacted')
  const pend = rs0.filter((r) => r.status !== 'enacted')
  const label = taxYearLabel(ty)
  const d: Decision = { ...base, taxYear: ty, rules: [...en, ...pend], action: 'answer', reason: 'looked_up', headline: '' }
  if (!en.length) return { ...d, action: 'abstain', reason: 'no_rule', headline: 'No rule on file for that date', detail: `Nothing in the rule store covers this in ${label}.` }

  const sectionQ = frame.intent === 'section_lookup'
  const valueText = (r: Rule) => describe(r)
  if (ty > currentTy || pend.length) {
    return {
      ...d, action: 'abstain', reason: 'not_enacted', scenario: true, headline: `The rules for ${label} are not settled yet`,
      detail: `${label}'s Finance Act has not been passed.${pend.length ? ' ' + pend.map((p) => p.summary).join(' ') : ''} Today's law, as a scenario: ${en.map(valueText).join('; ')}.`,
      section: null,
    }
  }
  // conflicting values inside a conflict group
  const groups = new Map<string, Rule[]>()
  for (const r of en) if (r.conflictGroup) groups.set(r.conflictGroup, [...(groups.get(r.conflictGroup) ?? []), r])
  for (const g of groups.values()) {
    const valuesDiffer = g.some((r) => JSON.stringify(r.params) !== JSON.stringify(g[0].params))
    const sectionsDiffer = g.some((r) => r.section !== g[0].section)
    if (valuesDiffer || (sectionQ && sectionsDiffer))
      return {
        ...d, action: 'abstain', reason: 'source_conflict', section: null, headline: 'Sources disagree, so TaxShift won\'t pick one',
        detail: g.map((r) => `${r.section ? `s.${r.section}` : 'no section'}: ${r.summary} (${r.sources.map((s) => s.title.split(':')[0]).join(', ')})`).join(' / '),
      }
  }
  const primary = en.filter((r) => !r.conflictGroup || r === groups.get(r.conflictGroup)![0])
  const unv = primary.find((r) => r.section === null)
  if (unv) return { ...d, action: 'abstain', reason: 'unverified_section', section: null, headline: `No verified section for this in ${label}`, detail: `${unv.summary} What is known: ${valueText(unv)}.` }
  const notes = [...d.notes]
  for (const g of groups.values()) if (g.some((r) => r.section !== g[0].section)) notes.push(`Section number: sources differ (${g.map((r) => `s.${r.section}`).join(' vs ')}); the value is the same.`)
  const main = primary[0]
  const headline = sectionQ
    ? `${actName(main.act)}, section ${[...new Set(primary.map((r) => r.section))].join(' and ')}`
    : primary.map(valueText).join('; ')
  return {
    ...d, notes, headline, section: main.section, act: main.act, rate: main.params.rate, amount: main.params.amount,
    detail: primary.map((r) => `${actName(r.act)} s.${r.section}, ${r.effectiveFrom > from ? `from ${fmtDate(r.effectiveFrom)}` : r.effectiveTo && r.effectiveTo < to ? `until ${fmtDate(r.effectiveTo)}` : label}, ${r.status}.`).join(' '),
  }
}

function describe(r: Rule): string {
  const p = r.params
  switch (r.concept) {
    case 'eq_ltcg_rate': case 'eq_stcg_rate': case 'debt_ltcg':
      return `${pct(p.rate)}${r.effectiveFrom > '2024-07-01' && r.effectiveFrom < '2024-08-01' ? ' from 23 Jul 2024' : r.effectiveTo === '2024-07-22' ? ' until 22 Jul 2024' : ''}`
    case 'eq_ltcg_exemption': return `${rs(p.amount)} a year per PAN`
    case 'rebate': return `${p.regime} regime: rebate up to ${rs(p.cap)} if income is up to ${rs(p.limit)}`
    case 'rebate_on_111a_new': case 'rebate_on_special_new': case 'rebate_on_112a': return p.allowed ? 'rebate allowed' : 'rebate not allowed'
    case 'debt_specified': return 'slab rate on every gain, no indexation, for units bought on or after 1 Apr 2023'
    case 'ded_80c': return `up to ${rs(p.cap)}, old regime only`
    case 'std_deduction': return `new regime ${rs(p.new)}, old regime ${rs(p.old)}`
    case 'set_off': return 'short-term losses against any gain, long-term losses only against long-term gains, 8 years carry forward'
    case 'slabs_new': case 'slabs_old': {
      let lo = 0
      return (p.slabs as [number | null, number][]).map(([u, rate]) => { const s = u === null ? `above ${inr(lo)}: ${pct(rate)}` : `${inr(lo)}-${inr(u)}: ${pct(rate)}`; lo = u ?? lo; return s }).join(', ')
    }
    default: return r.summary
  }
}

export { actName, describe }
export const ACT_OF = actFor
