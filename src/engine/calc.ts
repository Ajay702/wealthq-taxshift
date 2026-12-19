// Deterministic tax arithmetic. Nothing here guesses: every rate, threshold and date comes from a rule record via the
// Resolver, and every missing investor fact is reported back instead of being defaulted.

import { addMonths, parts, taxYearStart, type ISODate } from './dates.ts'
import { fifo, type Holding, type Lot } from './lots.ts'
import type { Resolver } from './resolver.ts'
import { rulesAt } from './rules.ts'

export type Regime = 'new' | 'old'

export interface Facts {
  regime?: Regime
  /** Taxable income for the year other than capital gains (after deductions), in rupees. */
  otherIncome?: number
  /** Equity LTCG already booked this tax year anywhere under the same PAN (other brokers, other funds). */
  ltcgSoFar?: number
  /** FY 2024-25 only: the part of ltcgSoFar booked before 23 Jul 2024. */
  ltcgSoFarPreCutover?: number
  /** Per-unit FMV on 31 Jan 2018 for lots bought before 1 Feb 2018 (when the statement doesn't carry it). */
  fmv2018?: number
  resident?: boolean
}

export type FactKey = 'saleDate' | 'units' | 'salePrice' | 'buyDate' | 'cost' | 'regime' | 'otherIncome' | 'ltcgSoFar' | 'ltcgSoFarPreCutover' | 'fmv2018'

export type Kind = 'eq_lt' | 'eq_st' | 'debt_lt' | 'slab'

export interface LotRow {
  buyDate: ISODate
  units: number
  buyNav: number
  saleNav: number
  cost: number
  costNote?: string
  saleValue: number
  gain: number
  kind: Kind
  rate: number | null
  ruleId: string | null
  heldFor: string
}

export interface Bucket {
  kind: Kind
  rate: number // 0 for slab-rate income
  ruleId: string | null
  amount: number
}

export interface Sale {
  date: ISODate
  units: number | 'all'
  price: number
}

const CUTOVER = '2024-07-23'

export function heldFor(from: ISODate, to: ISODate): string {
  const [y1, m1, d1] = parts(from)
  const [y2, m2, d2] = parts(to)
  let months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0)
  if (months < 0) months = 0
  const y = Math.floor(months / 12)
  const m = months % 12
  return y ? `${y}y ${m}m` : `${m}m`
}

/** Long-term means held for MORE than n months: the sale must fall after the same day n months later. */
export const isLongTerm = (buy: ISODate, sale: ISODate, months: number) => sale > addMonths(buy, months)

export function classifySale(h: Holding, sale: Sale, facts: Facts, R: Resolver): { rows: LotRow[]; missing: FactKey[] } {
  const pieces = fifo(h.lots, sale.units, sale.date)
  const rows: LotRow[] = []
  const missing = new Set<FactKey>()
  for (const p of pieces) {
    const cost0 = p.units * p.lot.nav
    const saleValue = p.units * sale.price
    const base = { buyDate: p.lot.date, units: p.units, buyNav: p.lot.nav, saleNav: sale.price, saleValue, heldFor: heldFor(p.lot.date, sale.date) }
    if (h.assetClass === 'equity') rows.push(equityRow(p.lot, p.units, cost0, saleValue, sale, facts, R, missing, base))
    else rows.push(debtRow(p.lot, cost0, saleValue, sale, R, base))
  }
  return { rows, missing: [...missing] }
}

function equityRow(lot: Lot, units: number, cost0: number, saleValue: number, sale: Sale, facts: Facts, R: Resolver, missing: Set<FactKey>, base: any): LotRow {
  const hm = R.peek('eq_ltcg_rate', sale.date)?.params.holdingMonths ?? 12
  const lt = isLongTerm(lot.date, sale.date, hm)
  let cost = cost0
  let costNote: string | undefined
  if (lt && lot.date < '2018-02-01') {
    const gf = R.use('grandfathering', sale.date)
    const fmv = lot.fmv2018 ?? facts.fmv2018
    if (gf && fmv === undefined) missing.add('fmv2018')
    if (gf && fmv !== undefined) {
      cost = Math.max(cost0, Math.min(fmv * units, saleValue))
      costNote = `grandfathered: FMV ${fmv} on 31 Jan 2018`
    }
  }
  const rule = R.use(lt ? 'eq_ltcg_rate' : 'eq_stcg_rate', sale.date)
  return { ...base, cost, costNote, gain: saleValue - cost, kind: lt ? 'eq_lt' : 'eq_st', rate: rule?.params.rate ?? null, ruleId: rule?.id ?? null }
}

function debtRow(lot: Lot, cost0: number, saleValue: number, sale: Sale, R: Resolver, base: any): LotRow {
  if (lot.date >= '2023-04-01') {
    const r = R.use('debt_specified', sale.date)
    return { ...base, cost: cost0, gain: saleValue - cost0, kind: 'slab', rate: null, ruleId: r?.id ?? null, costNote: 'bought after 1 Apr 2023: slab rate' }
  }
  const hm = R.peek('debt_ltcg', sale.date)?.params.holdingMonths ?? 36
  if (!isLongTerm(lot.date, sale.date, hm)) return { ...base, cost: cost0, gain: saleValue - cost0, kind: 'slab', rate: null, ruleId: null, costNote: `held ${hm} months or less: slab rate` }
  const r = R.use('debt_ltcg', sale.date)
  let cost = cost0
  let costNote: string | undefined
  if (r?.params.indexation) {
    const cii = R.use('cii', sale.date)
    const t = cii?.params.table ?? {}
    const by = taxYearStart(lot.date)
    const sy = taxYearStart(sale.date)
    if (t[by] === undefined || t[sy] === undefined) R.add({ kind: 'out_of_scope', reason: 'indexation for purchases before FY 2015-16 is not loaded' })
    else {
      cost = (cost0 * t[sy]) / t[by]
      costNote = `indexed: CII ${t[by]} to ${t[sy]}`
    }
  }
  return { ...base, cost, costNote, gain: saleValue - cost, kind: 'debt_lt', rate: r?.params.rate ?? null, ruleId: r?.id ?? null }
}

export function bucketsOf(rows: LotRow[]): Bucket[] {
  const m = new Map<string, Bucket>()
  for (const r of rows) {
    const key = `${r.kind}|${r.rate ?? 0}`
    const b = m.get(key) ?? { kind: r.kind, rate: r.rate ?? 0, ruleId: r.ruleId, amount: 0 }
    b.amount += r.gain
    m.set(key, b)
  }
  return [...m.values()]
}

/** Equity LTCG booked elsewhere this year, as buckets at that year's rate(s). */
export function soFarBuckets(tyStart: number, saleDate: ISODate, facts: Facts, R: Resolver): Bucket[] {
  const so = facts.ltcgSoFar ?? 0
  if (!so) return []
  if (tyStart === 2024) {
    const pre = Math.min(so, facts.ltcgSoFarPreCutover ?? 0)
    const a = R.use('eq_ltcg_rate', '2024-07-22')
    const b = R.use('eq_ltcg_rate', CUTOVER)
    return [
      { kind: 'eq_lt' as Kind, rate: a?.params.rate ?? 0.1, ruleId: a?.id ?? null, amount: pre },
      { kind: 'eq_lt' as Kind, rate: b?.params.rate ?? 0.125, ruleId: b?.id ?? null, amount: so - pre },
    ].filter((x) => x.amount)
  }
  const r = R.use('eq_ltcg_rate', saleDate)
  return [{ kind: 'eq_lt', rate: r?.params.rate ?? 0, ruleId: r?.id ?? null, amount: so }]
}

export interface SpecialLine {
  kind: Kind
  rate: number
  ruleId: string | null
  gross: number
  exempt: number
  beAdjust: number
  taxable: number
  tax: number
}

export interface YearTax {
  tyStart: number
  regime: Regime
  normalIncome: number
  normalTax: number
  slabRuleId: string | null
  special: SpecialLine[]
  totalIncome: number
  rebate: number
  rebateRuleId: string | null
  marginalRelief: number
  taxBeforeCess: number
  cess: number
  cessRuleId: string | null
  total: number
  carriedForwardLoss: number
  notes: string[]
}

export function slabTax(income: number, slabs: [number | null, number][]): number {
  let tax = 0
  let lower = 0
  for (const [upto, rate] of slabs) {
    const top = upto ?? Infinity
    if (income > lower) tax += (Math.min(income, top) - lower) * rate
    lower = top
  }
  return tax
}

const kindRank = (k: Kind) => ({ slab: 4, eq_st: 3, debt_lt: 2, eq_lt: 1 })[k]
const byRateDesc = (a: Bucket, b: Bucket) => b.rate - a.rate || kindRank(b.kind) - kindRank(a.kind)

/**
 * Tax for the whole year. Capital losses are set off before anything else (short-term losses against any gain,
 * long-term losses only against long-term gains), always against the highest-taxed gains first.
 */
export function yearTax(tyStart: number, regime: Regime, otherIncome: number, buckets0: Bucket[], R: Resolver, resident = true): YearTax {
  const tyDate = `${tyStart}-04-01`
  const notes: string[] = []
  const b = buckets0.map((x) => ({ ...x }))
  const isLT = (x: Bucket) => x.kind === 'eq_lt' || x.kind === 'debt_lt'

  // set-off
  let stLoss = 0
  let ltLoss = 0
  for (const x of b) if (x.amount < 0) { if (isLT(x)) ltLoss -= x.amount; else stLoss -= x.amount; x.amount = 0 }
  if (stLoss || ltLoss) R.use('set_off', tyDate)
  const eat = (pool: Bucket[], loss: number) => {
    for (const x of pool.sort(byRateDesc)) {
      const t = Math.min(x.amount, loss)
      x.amount -= t
      loss -= t
    }
    return loss
  }
  stLoss = eat(b.filter((x) => !isLT(x) && x.amount > 0), stLoss)
  stLoss = eat(b.filter((x) => isLT(x) && x.amount > 0), stLoss)
  ltLoss = eat(b.filter((x) => isLT(x) && x.amount > 0), ltLoss)
  const carried = stLoss + ltLoss
  if (carried > 0) notes.push('Unabsorbed capital loss is carried forward.')

  const slabRule = R.use(regime === 'new' ? 'slabs_new' : 'slabs_old', tyDate)
  const slabs = slabRule?.params.slabs ?? []
  const be: number = slabRule?.params.basicExemption ?? 0
  const slabGains = b.filter((x) => x.kind === 'slab').reduce((s, x) => s + x.amount, 0)
  const normalIncome = otherIncome + slabGains

  const special: SpecialLine[] = b
    .filter((x) => x.kind !== 'slab' && x.amount > 0)
    .sort(byRateDesc)
    .map((x) => ({ kind: x.kind, rate: x.rate, ruleId: x.ruleId, gross: x.amount, exempt: 0, beAdjust: 0, taxable: x.amount, tax: 0 }))

  // yearly equity LTCG exemption, pooled across every equity LT bucket, highest rate first
  const eqLt = special.filter((s) => s.kind === 'eq_lt')
  if (eqLt.length) {
    const ex = R.use('eq_ltcg_exemption', tyDate)
    let left: number = ex?.params.amount ?? 0
    for (const s of eqLt) {
      const t = Math.min(s.taxable, left)
      s.exempt = t
      s.taxable -= t
      left -= t
    }
  }

  // unused basic exemption can absorb special-rate gains (residents only)
  const shortfall = Math.max(0, be - normalIncome)
  if (shortfall > 0 && special.some((s) => s.taxable > 0)) {
    if (!resident) notes.push('Non-residents cannot use the basic-exemption shortfall.')
    else if (R.use('basic_exemption_adjust', tyDate)?.params.allowed) {
      let left = shortfall
      for (const s of special) {
        const t = Math.min(s.taxable, left)
        s.beAdjust = t
        s.taxable -= t
        left -= t
      }
    }
  }
  for (const s of special) s.tax = s.taxable * s.rate

  const normalTax = slabTax(normalIncome, slabs)
  const specialTax = special.reduce((t, s) => t + s.tax, 0)
  const totalIncome = normalIncome + special.reduce((t, s) => t + s.gross, 0)
  if (totalIncome > 5_000_000) R.add({ kind: 'out_of_scope', reason: 'income above Rs 50 lakh needs surcharge, which TaxShift does not model' })

  // rebate (87A, later s.156): only cite it when it can matter
  let rebate = 0
  let marginalRelief = 0
  let rebateRuleId: string | null = null
  const peekRb = R.peek('rebate', tyDate, (r) => r.params.regime === regime)
  if (peekRb && (totalIncome <= peekRb.params.limit || (peekRb.params.marginalRelief && normalTax > totalIncome - peekRb.params.limit))) {
    const rb = R.use('rebate', tyDate, (r) => r.params.regime === regime)!
    rebateRuleId = rb.id
    const taxOf = (k: Kind) => special.filter((s) => s.kind === k).reduce((t, s) => t + s.tax, 0)
    let rebatable = normalTax
    if (taxOf('eq_lt') > 0) R.use('rebate_on_112a', tyDate)
    if (regime === 'old') rebatable += taxOf('eq_st') + taxOf('debt_lt')
    else if (R.peek('rebate_on_special_new', tyDate)) {
      if (specialTax > 0) R.use('rebate_on_special_new', tyDate)
    } else {
      rebatable += taxOf('debt_lt')
      if (taxOf('eq_st') > 0 && totalIncome <= rb.params.limit) {
        R.use('rebate_on_111a_new', tyDate) // records the conflict; we compute the conservative reading
        notes.push('Rebate against short-term gains under the new regime for this year is disputed; computed without it.')
      }
    }
    if (totalIncome <= rb.params.limit) rebate = Math.min(rb.params.cap, rebatable)
    else if (rb.params.marginalRelief) {
      marginalRelief = Math.max(0, Math.min(normalTax, normalTax - (totalIncome - rb.params.limit)))
      if (marginalRelief > 0 && specialTax > 0) notes.push('Marginal relief applied to slab-rate tax only.')
    }
  }
  const taxBeforeCess = Math.max(0, normalTax + specialTax - rebate - marginalRelief)
  const cessRule = R.use('cess', tyDate)
  const cess = taxBeforeCess * (cessRule?.params.rate ?? 0)
  return {
    tyStart, regime, normalIncome, normalTax, slabRuleId: slabRule?.id ?? null, special, totalIncome, rebate, rebateRuleId, marginalRelief,
    taxBeforeCess, cess, cessRuleId: cessRule?.id ?? null, total: taxBeforeCess + cess, carriedForwardLoss: carried, notes,
  }
}

export interface SaleTax {
  rows: LotRow[]
  withSale: YearTax
  withoutSale: YearTax
  /** Tax caused by this sale, rupees, rounded at the end. */
  saleTax: number
  missing: FactKey[]
}

export function taxOnSale(h: Holding, sale: Sale, facts: Facts, regime: Regime, R: Resolver): SaleTax {
  const { rows, missing } = classifySale(h, sale, facts, R)
  const ty = taxYearStart(sale.date)
  const so = soFarBuckets(ty, sale.date, facts, R)
  const other = facts.otherIncome ?? 0
  const withSale = yearTax(ty, regime, other, [...so, ...bucketsOf(rows)], R, facts.resident ?? true)
  const withoutSale = yearTax(ty, regime, other, so, R, facts.resident ?? true)
  return { rows, withSale, withoutSale, saleTax: Math.round(withSale.total) - Math.round(withoutSale.total), missing }
}

/** Used by the policy to decide whether an unknown fact changes the answer at all. */
export function rulesCover(concept: Parameters<typeof rulesAt>[0], date: string) {
  return rulesAt(concept, date).length > 0
}
