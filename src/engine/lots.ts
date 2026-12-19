// Portfolio lots and FIFO matching. Each SIP instalment is its own lot with its own purchase date and NAV; a
// redemption consumes the oldest units first (CBDT and every AMC statement use FIFO for fund units).

import type { ISODate } from './dates.ts'

export interface Lot {
  date: ISODate
  units: number
  nav: number
  /** Per-unit fair market value on 31 Jan 2018, only needed for lots bought before 1 Feb 2018. */
  fmv2018?: number
}

export interface Holding {
  scheme: string
  /** Words a user might use for this scheme ("nifty", "index fund"). */
  aliases: string[]
  assetClass: 'equity' | 'debt'
  lots: Lot[]
  latestNav: number
  latestNavDate: ISODate
}

export interface Piece {
  lot: Lot
  lotIndex: number
  units: number
}

export class NotEnoughUnits extends Error {
  held: number
  asked: number
  constructor(held: number, asked: number) {
    super(`asked to sell ${asked} units but only ${held} were held`)
    this.held = held
    this.asked = asked
  }
}

const EPS = 1e-9

/** Match `units` against lots bought on or before the sale date, oldest first. 'all' sells everything held. */
export function fifo(lots: Lot[], units: number | 'all', saleDate: ISODate): Piece[] {
  const held = lots
    .map((lot, lotIndex) => ({ lot, lotIndex }))
    .filter((x) => x.lot.date <= saleDate)
    .sort((a, b) => (a.lot.date < b.lot.date ? -1 : a.lot.date > b.lot.date ? 1 : a.lotIndex - b.lotIndex))
  const total = held.reduce((s, x) => s + x.lot.units, 0)
  let left = units === 'all' ? total : units
  if (left > total + EPS) throw new NotEnoughUnits(round3(total), units as number)
  const out: Piece[] = []
  for (const { lot, lotIndex } of held) {
    if (left <= EPS) break
    const take = Math.min(lot.units, left)
    out.push({ lot, lotIndex, units: take })
    left -= take
  }
  return out
}

export const round3 = (x: number) => Math.round(x * 1000) / 1000

export const unitsHeld = (lots: Lot[], date: ISODate) => round3(lots.filter((l) => l.date <= date).reduce((s, l) => s + l.units, 0))
