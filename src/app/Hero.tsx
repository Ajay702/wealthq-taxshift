import { useMemo } from 'react'
import { ask } from '@/engine/policy.ts'
import { SAMPLE_PORTFOLIO, SAMPLE_PROFILE, AS_OF } from '@/engine/sample.ts'
import { rs } from '@/engine/format.ts'
import { taxYearLabel, fmtDate } from '@/engine/dates.ts'
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table'
import { actShort, Status } from './shared'

const DATES = ['2024-07-15', '2024-08-15', '2027-03-10', '2027-04-10']
const LAW_EVENTS = [
  { date: '23 Jul 2024', what: 'Equity LTCG 10% → 12.5%, STCG 15% → 20%' },
  { date: '1 Apr 2026', what: 'Income-tax Act 2025 replaces the 1961 Act; sections renumbered' },
  { date: '1 Feb 2027', what: 'Budget 2027 due; reports say equity LTCG may change' },
]

export function Hero() {
  const rows = useMemo(
    () =>
      DATES.map((d) => {
        const q = `I sold 1,500 Nifty index fund units on ${d} at NAV Rs 268.4 per unit. How much tax?`
        const r = ask(q, { asOf: AS_OF, portfolio: SAMPLE_PORTFOLIO, profile: SAMPLE_PROFILE }, { ltcgSoFar: 0, ltcgSoFarPreCutover: 0 })
        const main = r.rules.find((x) => x.concept === 'eq_ltcg_rate' && x.status === 'enacted')
        return { d, r, main }
      }),
    [],
  )
  return (
    <header className="pt-14 pb-14">
      <p className="font-mono text-[13px] text-faint">TaxShift · an unofficial demo for WealthQ's Q, built from public information</p>
      <h1 className="mt-3 max-w-[860px] text-[38px] font-semibold leading-[1.15] tracking-[-0.02em]">
        Tax answers that know which year's law applies, and say so when it isn't settled
      </h1>
      <p className="mt-4 max-w-[760px] text-[17px] text-muted">
        Indian capital-gains rules changed mid-year in 2024, the whole Act was renumbered in April 2026, and Budget 2027 may change them again.
        A model answering from memory blends these. TaxShift ties every number to a dated rule record, and asks or abstains when it can't.
      </p>

      <div className="mt-9 grid grid-cols-3 gap-3">
        {LAW_EVENTS.map((e) => (
          <div key={e.date} className="border-l-2 border-line-strong pl-3">
            <p className="font-mono text-[13px] text-ink">{e.date}</p>
            <p className="text-[14px] text-muted">{e.what}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 rounded-lg border border-line bg-white">
        <p className="border-b border-line px-4 py-2.5 text-[14px] text-muted">
          The same sale on four dates: 1,500 Nifty index fund units from a 2019 SIP, sold at NAV 268.4, other income Rs 24 lakh, new regime.
        </p>
        <Table>
          <THead>
            <TR>
              <TH>Sale date</TH>
              <TH>Tax year</TH>
              <TH>Rule that applies</TH>
              <TH>Status</TH>
              <TH className="text-right">Tax this sale causes</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map(({ d, r, main }) => (
              <TR key={d}>
                <TD className="font-mono text-[13px]">{fmtDate(d)}</TD>
                <TD>{r.taxYear !== undefined ? taxYearLabel(r.taxYear) : '–'}</TD>
                <TD>
                  {main ? `${actShort(main.act)}, s.${main.section}, ${(main.params.rate * 100).toFixed(1).replace('.0', '')}%` : '–'}
                  {r.action !== 'answer' && <span className="text-muted"> today; Budget 2027 may change it</span>}
                </TD>
                <TD>{r.action === 'answer' ? <Status status="enacted" /> : <span className="text-[13px] font-medium text-warn">not enacted yet</span>}</TD>
                <TD className="text-right tnum font-medium">{r.action === 'answer' ? rs(r.amount ?? 0) : <span className="font-normal text-warn">won't answer</span>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
    </header>
  )
}
