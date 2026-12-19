// Gold labels for TaxShift-300, written separately from the engine on purpose: closed-form formulas for single-lot
// cases only, with rates typed in from the Finance Acts rather than read from src/engine/rules.ts. If the engine and
// this file disagree, one of them is wrong, and the eval shows it.

export const GOLD_AS_OF = '2026-12-19'

/** Equity LTCG rate by sale date (Finance Act 2018; Finance (No. 2) Act 2024 from 23 Jul 2024). */
export const ltRate = (sale: string) => (sale < '2024-07-23' ? 0.1 : 0.125)
export const stRate = (sale: string) => (sale < '2024-07-23' ? 0.15 : 0.2)
/** Yearly exemption by tax year start: Rs 1 lakh up to FY 2023-24, Rs 1.25 lakh from FY 2024-25 (whole year). */
export const exemption = (ty: number) => (ty <= 2023 ? 100000 : 125000)
export const tyOf = (d: string) => { const [y, m] = d.split('-').map(Number); return m >= 4 ? y : y - 1 }

/** Section the answer must cite: the 1961 number up to 31 Mar 2026, the 2025 Act number after. */
export function goldSection(kind: 'eq_lt' | 'eq_st' | 'debt_slab' | 'debt_lt', sale: string): string | null {
  const neu = sale >= '2026-04-01'
  return { eq_lt: neu ? '198' : '112A', eq_st: neu ? '196' : '111A', debt_slab: neu ? null : '50AA', debt_lt: neu ? '197' : '112' }[kind]
}

// slab tables, typed in from each year's Budget (individual under 60)
const NEW: Record<number, [number, number][]> = {
  2023: [[300000, 0], [600000, 0.05], [900000, 0.1], [1200000, 0.15], [1500000, 0.2], [Infinity, 0.3]],
  2024: [[300000, 0], [700000, 0.05], [1000000, 0.1], [1200000, 0.15], [1500000, 0.2], [Infinity, 0.3]],
  2025: [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]],
}
const OLD: [number, number][] = [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]]

export function slab(income: number, ty: number, regime: 'new' | 'old'): number {
  const t = regime === 'old' ? OLD : NEW[Math.min(ty, 2025)]
  let tax = 0, lo = 0
  for (const [hi, r] of t) { if (income > lo) tax += (Math.min(income, hi) - lo) * r; lo = hi }
  return tax
}

/**
 * Tax caused by one sale for an investor whose other income is high enough (>= Rs 15 lakh, total < Rs 50 lakh) that
 * no rebate, marginal relief, basic-exemption shortfall or surcharge applies. Then the answer is just the
 * special-rate tax (or the slab difference) plus 4% cess.
 */
export function goldTax(kind: 'eq_lt' | 'eq_st' | 'debt_slab' | 'debt_lt', sale: string, gain: number, income: number, regime: 'new' | 'old', soFarLt = 0): number {
  const ty = tyOf(sale)
  if (kind === 'eq_lt') {
    const ex = exemption(ty)
    const before = Math.max(0, soFarLt - ex)
    const after = Math.max(0, soFarLt + gain - ex)
    return Math.round((after - before) * ltRate(sale) * 1.04)
  }
  if (kind === 'eq_st') return Math.round(gain * stRate(sale) * 1.04)
  if (kind === 'debt_lt') return Math.round(gain * 0.125 * 1.04) // sales after 23 Jul 2024 only
  return Math.round(slab(income + gain, ty, regime) * 1.04) - Math.round(slab(income, ty, regime) * 1.04)
}
