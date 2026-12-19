// A sample statement, shaped like a CAS: one Nifty 50 index fund bought by monthly SIP, plus a debt fund.
// NAVs are illustrative round numbers, not any real scheme's history.
import type { Holding } from './lots.ts'
import type { Facts } from './calc.ts'

function sip(start: string, months: number, amount: number, nav0: number, growth: number) {
  const [y0, m0, d] = start.split('-').map(Number)
  const lots = []
  for (let i = 0; i < months; i++) {
    const t = y0 * 12 + (m0 - 1) + i
    const y = Math.floor(t / 12)
    const m = (t % 12) + 1
    const nav = Math.round(nav0 * Math.pow(1 + growth, i) * 100) / 100
    lots.push({ date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, units: Math.round((amount / nav) * 1000) / 1000, nav })
  }
  return lots
}

export const SAMPLE_PORTFOLIO: Holding[] = [
  {
    scheme: 'Nifty 50 Index Fund - Direct Growth',
    aliases: ['nifty50', 'nifty', 'index fund', 'indexfund'],
    assetClass: 'equity',
    // SIP of Rs 10,000 on the 5th, Jan 2019 to Dec 2021 (36 lots)
    lots: sip('2019-01-05', 36, 10000, 100, 0.011),
    latestNav: 268.4,
    latestNavDate: '2026-12-18',
  },
  {
    scheme: 'Corporate Bond Fund - Direct Growth',
    aliases: ['corporatebond', 'debt', 'bond fund'],
    assetClass: 'debt',
    lots: [
      { date: '2022-06-15', units: 10000, nav: 30.0 },
      { date: '2023-08-10', units: 6000, nav: 33.2 },
    ],
    latestNav: 38.9,
    latestNavDate: '2026-12-18',
  },
]

/** What Q would already know from onboarding: regime and income. Not: gains booked with other brokers. */
export const SAMPLE_PROFILE: Facts = { regime: 'new', otherIncome: 2400000, resident: true }

export const AS_OF = '2026-12-19'
