import { describe, expect, it } from 'vitest'
import { addMonths, taxYearStart, taxYearLabel } from '../src/engine/dates.ts'
import { fifo, NotEnoughUnits } from '../src/engine/lots.ts'
import { isLongTerm, slabTax, taxOnSale, yearTax } from '../src/engine/calc.ts'
import { Resolver } from '../src/engine/resolver.ts'
import { RULES, rulesAt } from '../src/engine/rules.ts'
import { inr, uncitedNumbers } from '../src/engine/format.ts'
import type { Holding } from '../src/engine/lots.ts'

const eq = (lots: Holding['lots']): Holding => ({ scheme: 'x', aliases: [], assetClass: 'equity', lots, latestNav: 0, latestNavDate: '2000-01-01' })

describe('dates', () => {
  it('clamps month ends', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonths('2023-01-31', 1)).toBe('2023-02-28')
    expect(addMonths('2024-03-10', -12)).toBe('2023-03-10')
  })
  it('maps dates to tax years and the Act renaming', () => {
    expect(taxYearStart('2026-03-31')).toBe(2025)
    expect(taxYearStart('2026-04-01')).toBe(2026)
    expect(taxYearLabel(2025)).toBe('FY 2025-26')
    expect(taxYearLabel(2026)).toBe('TY 2026-27')
  })
  it('long-term means more than 12 months', () => {
    expect(isLongTerm('2024-03-10', '2025-03-10', 12)).toBe(false)
    expect(isLongTerm('2024-03-10', '2025-03-11', 12)).toBe(true)
  })
})

describe('rule store', () => {
  it('every record has a source and a well-formed window', () => {
    for (const r of RULES) {
      expect(r.sources.length).toBeGreaterThan(0)
      if (r.effectiveTo) expect(r.effectiveFrom <= r.effectiveTo).toBe(true)
    }
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length)
  })
  it('enacted rate records do not overlap within a concept (outside conflict groups)', () => {
    for (const c of ['eq_ltcg_rate', 'eq_stcg_rate', 'eq_ltcg_exemption', 'debt_ltcg', 'slabs_new'] as const)
      for (let y = 2019; y <= 2028; y++)
        for (const d of [`${y}-04-01`, `${y}-07-22`, `${y}-07-23`, `${y}-12-31`])
          expect(rulesAt(c, d).filter((r) => r.status === 'enacted').length).toBeLessThanOrEqual(1)
  })
  it('switches from 112A to 198 on 1 Apr 2026, and from 10% to 12.5% on 23 Jul 2024', () => {
    const at = (d: string) => rulesAt('eq_ltcg_rate', d).filter((r) => r.status === 'enacted')[0]
    expect(at('2024-07-22').params.rate).toBe(0.1)
    expect(at('2024-07-23').params.rate).toBe(0.125)
    expect(at('2026-03-31').section).toBe('112A')
    expect(at('2026-04-01').section).toBe('198')
  })
})

describe('FIFO', () => {
  const lots = [
    { date: '2020-02-01', units: 10, nav: 20 },
    { date: '2019-01-01', units: 5, nav: 10 },
    { date: '2021-01-01', units: 8, nav: 30 },
  ]
  it('consumes oldest lots first, splitting the last', () => {
    const p = fifo(lots, 12, '2024-01-01')
    expect(p.map((x) => [x.lot.date, x.units])).toEqual([['2019-01-01', 5], ['2020-02-01', 7]])
  })
  it('ignores lots bought after the sale date', () => {
    expect(fifo(lots, 'all', '2020-06-01').reduce((s, x) => s + x.units, 0)).toBe(15)
  })
  it('refuses to sell more than held', () => {
    expect(() => fifo(lots, 100, '2024-01-01')).toThrow(NotEnoughUnits)
  })
  it('conserves units for any split (property)', () => {
    for (let k = 0; k < 200; k++) {
      const u = Math.round(Math.random() * 23 * 1000) / 1000
      const p = fifo(lots, u, '2024-01-01')
      expect(Math.abs(p.reduce((s, x) => s + x.units, 0) - u)).toBeLessThan(1e-6)
      for (let i = 1; i < p.length; i++) expect(p[i - 1].lot.date <= p[i].lot.date).toBe(true)
    }
  })
})

describe('slabs and rebate', () => {
  const R = () => new Resolver()
  it('new regime FY 2025-26 slab tax', () => {
    const s = RULES.find((r) => r.id === 'R-115BAC-FY26')!.params.slabs
    expect(slabTax(1200000, s)).toBe(60000)
    expect(slabTax(2400000, s)).toBe(300000)
  })
  it('income up to 12 lakh pays nothing under the new regime (FY 2025-26)', () => {
    expect(yearTax(2025, 'new', 1200000, [], R()).total).toBe(0)
  })
  it('marginal relief just above 12 lakh', () => {
    const y = yearTax(2025, 'new', 1210000, [], R())
    expect(Math.round(y.taxBeforeCess)).toBe(10000)
  })
  it('rebate never reduces tax on equity LTCG (s.112A / s.156)', () => {
    const y = yearTax(2025, 'new', 900000, [{ kind: 'eq_lt', rate: 0.125, ruleId: 'R-112A-12.5', amount: 225000 }], R())
    // slab tax on 9L = 30,000 rebated; LTCG (2.25L - 1.25L) x 12.5% = 12,500 stays
    expect(y.rebate).toBe(30000)
    expect(Math.round(y.total)).toBe(13000)
  })
  it('unused basic exemption absorbs special-rate gains', () => {
    // FY 2025-26, other income 1L: shortfall 3L against STCG 5L -> taxable 2L at 20% = 40,000; total income 6L <= 12L
    // but rebate cannot be set against special-rate tax in FY 2025-26 -> 40,000 + cess
    const y = yearTax(2025, 'new', 100000, [{ kind: 'eq_st', rate: 0.2, ruleId: 'R-111A-20', amount: 500000 }], R())
    expect(Math.round(y.total)).toBe(41600)
  })
  it('the FY 2023-24 new-regime rebate against STCG is flagged as a source conflict', () => {
    const r = R()
    yearTax(2023, 'new', 300000, [{ kind: 'eq_st', rate: 0.15, ruleId: 'R-111A-15', amount: 200000 }], r)
    expect(r.issues.some((i) => i.kind === 'conflict')).toBe(true)
  })
})

describe('sale computations', () => {
  it('splits FY 2024-25 at 23 Jul and sets the exemption against the 12.5% gains first', () => {
    const R = new Resolver()
    const h = eq([{ date: '2022-01-01', units: 100, nav: 1000 }])
    const t = taxOnSale(h, { date: '2024-09-01', units: 100, price: 3000 }, { otherIncome: 2000000, ltcgSoFar: 100000, ltcgSoFarPreCutover: 100000 }, 'new', R)
    // 1L at 10% (pre), 2L at 12.5% (post); exemption 1.25L against 12.5% -> 75k x 12.5% = 9,375 + 1L x 10% = 10,000
    expect(Math.round(t.withSale.special.reduce((s, x) => s + x.tax, 0))).toBe(19375)
  })
  it('grandfathers pre-2018 lots using the 31 Jan 2018 FMV', () => {
    const R = new Resolver()
    const h = eq([{ date: '2015-05-01', units: 100, nav: 100, fmv2018: 250 }])
    const t = taxOnSale(h, { date: '2025-06-01', units: 100, price: 400 }, { otherIncome: 2000000, ltcgSoFar: 0 }, 'new', R)
    expect(t.rows[0].cost).toBe(25000)
    expect(t.rows[0].gain).toBe(15000)
  })
  it('grandfathering never creates a loss when the sale is below the FMV', () => {
    const R = new Resolver()
    const h = eq([{ date: '2015-05-01', units: 100, nav: 100, fmv2018: 250 }])
    const t = taxOnSale(h, { date: '2025-06-01', units: 100, price: 180 }, { otherIncome: 2000000, ltcgSoFar: 0 }, 'new', R)
    expect(t.rows[0].gain).toBe(0)
  })
  it('a short-term loss offsets long-term gains', () => {
    const R = new Resolver()
    const h = eq([{ date: '2020-01-01', units: 10, nav: 100 }, { date: '2025-02-01', units: 10, nav: 500 }])
    const t = taxOnSale(h, { date: '2025-06-01', units: 'all', price: 300 }, { otherIncome: 2000000, ltcgSoFar: 200000 }, 'new', R)
    // LT +2,000 + so-far 2L; ST -2,000 offsets LT -> LT 2L -> (2L - 1.25L) x 12.5% = 9,375
    expect(Math.round(t.withSale.special.reduce((s, x) => s + x.tax, 0))).toBe(9375)
  })
})

describe('format and post-check', () => {
  it('formats Indian grouping', () => {
    expect(inr(125000)).toBe('1,25,000')
    expect(inr(12345678)).toBe('1,23,45,678')
  })
  it('flags numbers the engine did not produce', () => {
    expect(uncitedNumbers('Tax is Rs 9,375 at 12.5%', [9375, 12.5])).toEqual([])
    expect(uncitedNumbers('Tax is Rs 9,500 at 10%', [9375, 12.5])).toEqual([9500])
  })
})
