import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table'
import { inr } from '@/engine/format.ts'
import { cn } from '@/lib/utils'
import results from '@/data/results.json'
import { Section, pct, pctCI } from './shared'

type P = { k: number; n: number; p: number; ci: [number, number] }
const B = results.evalB
const A = results.evalA
const t = B.inScope.taxshift
const l = B.inScope.llm

const CAT_LABEL: Record<string, string> = {
  eq_lt: 'Equity, long-term', eq_st: 'Equity, short-term', cutover: 'Around 23 Jul 2024', debt: 'Debt funds',
  ask: 'A fact is missing', future: 'Tax year not enacted', lookup: 'Rate and section lookups',
}

function Metric({ label, ts, llm, lowerBetter }: { label: string; ts: P; llm: P; lowerBetter?: boolean }) {
  return (
    <div className="rounded-lg border border-line bg-white px-5 py-4">
      <p className="text-[14px] text-muted">{label}</p>
      <div className="mt-2 flex items-baseline gap-6">
        <div>
          <p className="text-[28px] font-semibold leading-none tnum">{pct(ts)}</p>
          <p className="mt-1 text-[13px] text-muted">TaxShift · {pctCI(ts)}</p>
        </div>
        <div>
          <p className="text-[28px] font-semibold leading-none text-faint tnum">{pct(llm)}</p>
          <p className="mt-1 text-[13px] text-muted">Plain model · {pctCI(llm)}</p>
        </div>
      </div>
      <p className="mt-2 text-[12px] text-faint">
        {ts.n} vs {llm.n} items{lowerBetter ? ', lower is better' : ''}
      </p>
    </div>
  )
}

export function Results() {
  const diff = B.inScope.diff as [number, number]
  return (
    <Section
      id="results"
      eyebrow="2 · The result"
      title="A plain model got a third of these tax questions wrong; TaxShift got none wrong"
      lead={
        <>
          TaxShift-300 is a labelled set of capital-gains questions spread across the 2024 rate change, the 2026 renumbering and tax years with no law yet,
          in English and Hinglish, written and labelled by me (see limits). The plain model saw a stratified 100; five crypto/gold/TDS questions are left out of the head-to-head because answering them is not wrong.
          Paired difference: {Math.round(diff[0] * 100)} to {Math.round(diff[1] * 100)} points (bootstrap 95%).
        </>
      }
    >
      <div className="grid grid-cols-3 gap-4">
        <Metric label="Correct action and figures" ts={t.accuracy as P} llm={l.accuracy as P} />
        <Metric label="Applied a rule outside its dates" ts={t.staleRate as P} llm={l.staleRate as P} lowerBetter />
        <Metric label="Rupee amount within Rs 1" ts={t.rupeeExact as P} llm={l.rupeeExact as P} />
      </div>

      <Tabs defaultValue="where" className="mt-8">
        <TabsList>
          <TabsTrigger value="where">Where the plain model goes wrong</TabsTrigger>
          <TabsTrigger value="hand">30 hand-worked sums</TabsTrigger>
          <TabsTrigger value="fabric">FABRIC benchmark</TabsTrigger>
        </TabsList>

        <TabsContent value="where" className="pt-5">
          <div className="grid grid-cols-[300px_1fr] gap-8">
            <div>
              <Table>
                <TBody>
                  {B.llmErrorTypes.map(([k, v]) => (
                    <TR key={k as string}>
                      <TD className="pl-0">{k}</TD>
                      <TD className="pr-0 text-right tnum">{v}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <p className="mt-3 text-[13px] text-muted">{B.llmMisses} misses out of {l.n}. By category, plain model:</p>
              <div className="mt-1 text-[13px]">
                {Object.entries(l.byCategory)
                  .filter(([c]) => CAT_LABEL[c])
                  .map(([c, v]) => (
                    <div key={c} className="flex justify-between border-b border-line py-1 last:border-0">
                      <span className="text-muted">{CAT_LABEL[c]}</span>
                      <span className="tnum">{(v as P).k}/{(v as P).n}</span>
                    </div>
                  ))}
              </div>
            </div>
            <div className="flex flex-col gap-3">
              {B.examples.slice(0, 2).map((e) => (
                <div key={e.id} className="rounded-lg border border-line bg-white px-4 py-3 text-[14px]">
                  <p className="text-[13px] text-faint">
                    {e.type} · {e.id}
                  </p>
                  <p className="mt-1 font-medium">{e.question}</p>
                  <div className="mt-2 grid grid-cols-2 gap-4">
                    <p className="text-muted">
                      <span className="text-ink">Plain model: </span>
                      {e.llm}
                    </p>
                    <p className="text-muted">
                      <span className="text-ink">Label: </span>
                      {e.gold}. <span className="text-ink">TaxShift: </span>
                      {e.taxshift}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="hand" className="pt-5">
          <p className="max-w-[760px] text-[14px] text-muted">
            Thirty cases worked by hand (lots, grandfathering, the 23 Jul 2024 split, pooled exemption, rebate, cess), each with its working in
            <span className="font-mono"> data/eval/hand30.json</span>. TaxShift {B.hand.taxshift.k}/30; the plain model, given the same lots as text, {B.hand.llm?.k}/30.
          </p>
          <div className="mt-3 max-h-[360px] overflow-y-auto rounded-lg border border-line bg-white">
            <Table>
              <THead className="sticky top-0 bg-white">
                <TR>
                  <TH>Case</TH>
                  <TH className="text-right">By hand</TH>
                  <TH className="text-right">TaxShift</TH>
                  <TH className="text-right">Plain model</TH>
                </TR>
              </THead>
              <TBody>
                {B.hand.cases.map((c) => {
                  const ok = c.llm !== null && Math.abs(c.llm - c.gold) <= 1
                  return (
                    <TR key={c.id}>
                      <TD>
                        <span className="font-mono text-[13px] text-faint">{c.id}</span> {c.title}
                      </TD>
                      <TD className="text-right tnum">{inr(c.gold)}</TD>
                      <TD className="text-right tnum">{inr(c.taxshift)}</TD>
                      <TD className={cn('text-right tnum', !ok && 'text-bad')}>{c.llm === null ? 'no figure' : inr(c.llm)}</TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="fabric" className="pt-5">
          <div className="grid grid-cols-[1fr_1fr] gap-8 text-[14px]">
            <div>
              <p className="max-w-[520px] text-muted">
                FABRIC (CC BY 4.0) is a public benchmark of Indian personal-finance questions. On its Income Tax, Mutual Funds and Recent Changes
                questions, graded blind against FABRIC's answers for FY 2025-26:
              </p>
              <Table className="mt-3">
                <TBody>
                  <TR>
                    <TD className="pl-0">Plain model, all {A.n} (English)</TD>
                    <TD className="text-right tnum">{pct(A.llmAll)}</TD>
                  </TR>
                  <TR>
                    <TD className="pl-0">Published, top non-Indian models (whole benchmark)</TD>
                    <TD className="text-right tnum">78–83%</TD>
                  </TR>
                  <TR>
                    <TD className="pl-0">In TaxShift's scope: plain model, English / Hinglish</TD>
                    <TD className="text-right tnum">{pct(A.acc.llm_en)} / {pct(A.acc.llm_hi)}</TD>
                  </TR>
                  <TR>
                    <TD className="pl-0">In scope: model given TaxShift's rule records</TD>
                    <TD className="text-right tnum text-bad">{pct(A.acc.ts_en)} / {pct(A.acc.ts_hi)}</TD>
                  </TR>
                </TBody>
              </Table>
            </div>
            <div className="rounded-lg border border-line bg-white px-4 py-3">
              <p className="font-medium">This one got worse, and why</p>
              <p className="mt-1 text-muted">
                Only {A.inScope} of {A.n} FABRIC questions fall in TaxShift's scope, and each is broad (cess, filing conditions, exit loads). Pasting the rule records
                into the prompt with "say so if not covered" made the model hold back the uncovered parts, so the judge marked them incomplete
                ({pct(A.acc.ts_en)} vs {pct(A.acc.llm_en)}, n={A.acc.ts_en.n}). The lesson: call TaxShift as a tool for the computed part, don't use it to
                fence the model in.
              </p>
              <p className="mt-2 text-muted">
                {A.relabelCount} FABRIC reference answers cite sections the 2025 Act renumbers (112A → 198, 80C → 123, 115BAC → 202): right for FY 2025-26, stale
                for TY 2026-27.
              </p>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </Section>
  )
}
