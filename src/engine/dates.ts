// Calendar helpers. Dates are ISO strings (YYYY-MM-DD) so they compare with < and >.

export type ISODate = string

export const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (y: number, m: number, d: number): ISODate => `${y}-${pad(m)}-${pad(d)}`

export function parts(d: ISODate): [number, number, number] {
  const [y, m, dd] = d.split('-').map(Number)
  return [y, m, dd]
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function isValid(y: number, m: number, d: number): boolean {
  return y > 1900 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)
}

/** Same calendar day n months later, clamped to the month end (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m, dd] = parts(d)
  const total = y * 12 + (m - 1) + n
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  return iso(ny, nm, Math.min(dd, daysInMonth(ny, nm)))
}

/**
 * Indian tax years run 1 April to 31 March. Up to 31-Mar-2026 the 1961 Act calls the year a
 * "financial year" (FY, assessed in the following AY); from 1-Apr-2026 the 2025 Act calls it a "tax year" (TY).
 * We key every year by the calendar year it starts in.
 */
export function taxYearStart(d: ISODate): number {
  const [y, m] = parts(d)
  return m >= 4 ? y : y - 1
}

export function taxYearLabel(start: number): string {
  const tail = String((start + 1) % 100).padStart(2, '0')
  return `${start >= 2026 ? 'TY' : 'FY'} ${start}-${tail}`
}

export const ACT_2025_FROM: ISODate = '2026-04-01'
export const actFor = (start: number) => (start >= 2026 ? 'ITA2025' : 'ITA1961') as 'ITA2025' | 'ITA1961'

export function fmtDate(d: ISODate): string {
  const [y, m, dd] = parts(d)
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]
  return `${dd} ${mon} ${y}`
}

/** A date we only partly know: "March 2027" is 1..31 March. Bounds are inclusive. */
export interface DateRange {
  from: ISODate
  to: ISODate
  granularity: 'day' | 'month' | 'year'
  text: string
}

export const exact = (d: ISODate, text = d): DateRange => ({ from: d, to: d, granularity: 'day', text })
