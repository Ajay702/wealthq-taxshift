import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CircleCheck, CircleHelp, CircleSlash, ArrowRight, CornerDownLeft } from 'lucide-react'
import { ask, type Decision } from '@/engine/policy.ts'
import type { Facts, FactKey } from '@/engine/calc.ts'
import { SAMPLE_PORTFOLIO, SAMPLE_PROFILE, AS_OF } from '@/engine/sample.ts'
import { inr, rs } from '@/engine/format.ts'
import { taxYearLabel, taxYearStart, fmtDate } from '@/engine/dates.ts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import presets from '@/data/presets.json'
import { Section, RuleCard, RuleChip, actLabel } from './shared'

const WHAT_DIFFERS: Record<string, string> = {
  march: 'Same rupee figure, but the model cites section 112A of the 1961 Act. For a sale in TY 2026-27 the rule is section 198 of the Income-tax Act 2025.',
  april: 'The model gives a settled figure for TY 2027-28, whose Finance Act does not exist yet. TaxShift shows today\'s law only as a labelled scenario.',
  rebate: 'The model picks 156 and hedges in prose. TaxShift shows that the two published mappings disagree and does not pick one.',
  hinglish: 'The model guesses the sale NAV and applies the old Rs 1 lakh exemption. TaxShift asks for the NAV, then applies Rs 1.25 lakh for FY 2024-25.',
}

// facts that change how the question is read are appended as a sentence; the rest go in as structured facts
const APPEND: Partial<Record<FactKey, (v: string) => string>> = {
  salePrice: (v) => `Sold at NAV Rs ${v} per unit.`,
  saleDate: (v) => `Sold on ${v}.`,
  buyDate: (v) => `Bought on ${v}.`,
  units: (v) => `${v} units.`,
}

type Turn = { q: string; facts: Facts }

export function Playground() {
  const [draft, setDraft] = useState(presets.presets[0].q)
  const [turn, setTurn] = useState<Turn>({ q: presets.presets[0].q, facts: {} })
  const [presetId, setPresetId] = useState<string | null>('march')

  const decision = useMemo<{ d?: Decision; err?: string }>(() => {
    try {
      return { d: ask(turn.q, { asOf: AS_OF, portfolio: SAMPLE_PORTFOLIO, profile: SAMPLE_PROFILE }, turn.facts) }
    } catch (e) {
      return { err: e instanceof Error ? e.message : String(e) }
    }
  }, [turn])

  const run = (q: string, id: string | null) => {
    setDraft(q)
    setPresetId(id)
    setTurn({ q, facts: {} })
  }
  const supply = (key: FactKey, value: string | number) => {
    const app = APPEND[key]
    if (app) setTurn((t) => ({ ...t, q: `${t.q} ${app(String(value))}` }))
    else setTurn((t) => ({ ...t, facts: { ...t.facts, [key]: value } }))
  }

  return (
    <Section
      id="try"
      eyebrow="1 · The fix, working"
      title="Ask about a real-looking statement and see which rule answers"
      lead="Everything below runs in your browser: the question is turned into a frame, rules are looked up by date, the tax is computed lot by lot, and a policy decides to answer, ask or abstain."
    >
      <div className="grid grid-cols-[360px_1fr] gap-8">
        <div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim()) run(draft.trim(), presets.presets.find((p) => p.q === draft.trim())?.id ?? null)
            }}
          >
            <label htmlFor="q" className="text-[14px] font-medium">
              Question
            </label>
            <textarea
              id="q"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={4}
              className="mt-1.5 w-full resize-none rounded-md border border-line-strong bg-white px-3 py-2 text-[15px] focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-accent-soft"
            />
            <Button type="submit" variant="primary" className="mt-2 w-full" disabled={!draft.trim()}>
              Ask <CornerDownLeft className="size-4" />
            </Button>
          </form>

          <p className="mt-6 text-[14px] font-medium">Try</p>
          <div className="mt-2 flex flex-col gap-1.5">
            {presets.presets.map((p) => (
              <button
                key={p.id}
                onClick={() => run(p.q, p.id)}
                className={cn(
                  'flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 text-left text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                  presetId === p.id ? 'border-ink bg-white' : 'border-line bg-white/60 text-muted hover:border-line-strong hover:text-ink',
                )}
              >
                {p.label}
                <ArrowRight className="size-3.5 opacity-50" />
              </button>
            ))}
          </div>

          <div className="mt-6 rounded-lg border border-line bg-wash/60 px-4 py-3 text-[14px]">
            <p className="font-medium">Sample statement</p>
            <p className="mt-1 text-muted">Nifty 50 index fund: 36 monthly SIP lots of Rs 10,000, Jan 2019 to Dec 2021, latest NAV 268.4.</p>
            <p className="mt-1 text-muted">Corporate bond fund: 2 lots, 2022 and 2023.</p>
            <p className="mt-1 text-muted">New regime, other income Rs 24 lakh. Today is {fmtDate(AS_OF)}.</p>
          </div>
        </div>

        <div className="min-w-0">
          {decision.err ? (
            <div className="rounded-lg border border-bad/30 bg-bad-soft px-4 py-3 text-[14px] text-bad">The engine failed on this question: {decision.err}</div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div key={turn.q + JSON.stringify(turn.facts)} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <Result d={decision.d!} onSupply={supply} />
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>

      {presetId && turn.q.startsWith(presets.presets.find((p) => p.id === presetId)!.q) && (
        <Compare id={presetId} d={decision.d} />
      )}
    </Section>
  )
}

function Verdict({ d }: { d: Decision }) {
  const cfg =
    d.action === 'answer'
      ? { Icon: CircleCheck, label: 'Answer', tone: 'text-good' }
      : d.action === 'ask'
        ? { Icon: CircleHelp, label: 'One fact needed', tone: 'text-accent' }
        : { Icon: CircleSlash, label: d.reason === 'not_enacted' ? 'Not settled law yet' : d.reason === 'source_conflict' ? 'Sources disagree' : 'Won\'t answer', tone: 'text-warn' }
  return (
    <p className={cn('flex items-center gap-1.5 text-[14px] font-medium', cfg.tone)}>
      <cfg.Icon className="size-4" /> {cfg.label}
    </p>
  )
}

function Result({ d, onSupply }: { d: Decision; onSupply: (k: FactKey, v: string | number) => void }) {
  const [showAll, setShowAll] = useState(false)
  const f = d.frame
  const law = d.rules.find((r) => r.status === 'enacted')
  const rows = d.calc?.rows ?? []
  const ty = d.taxYear ?? f.taxYear ?? (f.saleDate?.granularity === 'day' ? taxYearStart(f.saleDate.from) : undefined)
  const shown = showAll ? rows : rows.slice(0, 4)
  return (
    <div className="rounded-lg border border-line bg-white">
      <div className="px-5 pt-4 pb-4">
        <Verdict d={d} />
        <p className="mt-1.5 text-[22px] font-semibold leading-snug">{d.action === 'ask' && d.detail ? d.detail : d.headline}</p>
        {d.detail && d.action !== 'ask' && <p className="mt-1 text-[14px] text-muted">{d.detail}</p>}
        {d.action === 'answer' && law && d.section && !d.detail && (
          <p className="mt-1 text-[14px] text-muted">
            {actLabel(d.act ?? law.act)}, section {d.section}, {d.taxYear !== undefined ? taxYearLabel(d.taxYear) : ''}, enacted.
          </p>
        )}
        {d.action === 'ask' && d.askFor && <AskForm k={d.askFor} onSupply={onSupply} />}
      </div>

      <dl className="grid grid-cols-4 border-t border-line text-[14px]">
        {[
          ['Sale date', f.saleDate ? (f.saleDate.granularity === 'day' ? fmtDate(f.saleDate.from) : f.saleDate.text) : '–'],
          ['Tax year', ty !== undefined ? taxYearLabel(ty) : '–'],
          ['Law', ty !== undefined ? (ty >= 2026 ? '2025 Act' : '1961 Act') : '–'],
          ['Units', f.units === 'all' ? 'all' : f.units !== undefined ? inr(f.units) : '–'],
        ].map(([k, v]) => (
          <div key={k} className="border-r border-line px-4 py-2.5 last:border-0">
            <dt className="text-[12px] text-faint">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      {d.lines.length > 0 && (
        <div className="border-t border-line px-2 py-2">
          {d.scenario && <p className="px-3 pt-1 pb-2 text-[13px] text-warn">Scenario under today's law, not an answer</p>}
          <Table>
            <TBody>
              {d.lines.map((l, i) => (
                <TR key={i} className="border-0">
                  <TD className={cn('py-1', l.strong && 'font-medium')}>{l.label}</TD>
                  <TD className="py-1">
                    <span className="flex flex-wrap gap-1">{l.ruleIds?.map((id) => <RuleChip key={id} id={id} />)}</span>
                  </TD>
                  <TD className={cn('py-1 text-right tnum', l.strong && 'font-semibold')}>{l.value}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}

      {rows.length > 0 && (
        <div className="border-t border-line px-2 pt-2 pb-1">
          <p className="px-3 pb-1 text-[14px] font-medium">Lots sold, oldest first (FIFO)</p>
          <Table>
            <THead>
              <TR>
                <TH>Bought</TH>
                <TH className="text-right">Units</TH>
                <TH className="text-right">Cost</TH>
                <TH className="text-right">Gain</TH>
                <TH>Held</TH>
                <TH>Rule</TH>
              </TR>
            </THead>
            <TBody>
              {shown.map((r, i) => (
                <TR key={i}>
                  <TD className="py-1.5 font-mono text-[13px]">{r.buyDate}</TD>
                  <TD className="py-1.5 text-right tnum">{r.units.toFixed(3)}</TD>
                  <TD className="py-1.5 text-right tnum">{rs(r.cost)}</TD>
                  <TD className="py-1.5 text-right tnum">{rs(r.gain)}</TD>
                  <TD className="py-1.5 text-muted">{r.heldFor}</TD>
                  <TD className="py-1.5">{r.ruleId && <RuleChip id={r.ruleId} />}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {rows.length > 4 && (
            <button onClick={() => setShowAll((s) => !s)} className="cursor-pointer px-3 py-2 text-[14px] text-accent hover:underline">
              {showAll ? 'Show fewer lots' : `Show all ${rows.length} lots`}
            </button>
          )}
        </div>
      )}

      {d.rules.length > 0 && (
        <div className="border-t border-line px-5 py-4">
          <p className="text-[14px] font-medium">Rule records used</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {d.rules.slice(0, 4).map((r) => (
              <RuleCard key={r.id} rule={r} />
            ))}
          </div>
        </div>
      )}

      {d.notes.length > 0 && (
        <ul className="border-t border-line px-5 py-3 text-[13px] text-muted">
          {d.notes.slice(0, 4).map((n, i) => (
            <li key={i}>· {n}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AskForm({ k, onSupply }: { k: FactKey; onSupply: (k: FactKey, v: string | number) => void }) {
  const [v, setV] = useState('')
  if (k === 'regime')
    return (
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => onSupply('regime', 'new')}>New regime</Button>
        <Button size="sm" onClick={() => onSupply('regime', 'old')}>Old regime</Button>
      </div>
    )
  const quick = k === 'ltcgSoFar' || k === 'ltcgSoFarPreCutover' ? [{ label: 'None booked', value: 0 }] : k === 'salePrice' ? [{ label: 'NAV 206', value: 206 }] : []
  const isDate = k === 'saleDate' || k === 'buyDate'
  return (
    <form
      className="mt-3 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!v) return
        onSupply(k, isDate || k === 'salePrice' || k === 'units' ? v : Number(v.replace(/,/g, '')))
      }}
    >
      {quick.map((q) => (
        <Button key={q.label} size="sm" type="button" onClick={() => onSupply(k, q.value)}>
          {q.label}
        </Button>
      ))}
      <Input className="h-8 w-44 text-[14px]" type={isDate ? 'date' : 'text'} inputMode={isDate ? undefined : 'decimal'} placeholder={isDate ? '' : k === 'salePrice' ? 'NAV' : 'Amount in Rs'} value={v} onChange={(e) => setV(e.target.value)} aria-label={k} />
      <Button size="sm" type="submit" variant="ghost" disabled={!v}>
        Use
      </Button>
    </form>
  )
}

function Compare({ id, d }: { id: string; d?: Decision }) {
  const b = (presets.baseline as Record<string, { answer: string; section: string | null; amount_inr: number | null }>)[id]
  if (!b) return null
  return (
    <div className="mt-8">
      <p className="text-[16px] font-semibold">Same question to a plain model</p>
      <p className="mt-1 text-[14px] text-muted">Claude Sonnet, given the same statement as text, asked once. Saved answer.</p>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div className="rounded-lg border border-line bg-white px-4 py-3">
          <p className="text-[13px] text-faint">Plain model</p>
          <p className="mt-1 text-[14px]">{b.answer}</p>
          <p className="mt-2 font-mono text-[13px] text-muted">
            section {b.section ?? '–'} · {b.amount_inr !== null ? rs(b.amount_inr) : 'no figure'}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-white px-4 py-3">
          <p className="text-[13px] text-faint">What differs</p>
          <p className="mt-1 text-[14px]">{WHAT_DIFFERS[id]}</p>
          {d && (
            <p className="mt-2 font-mono text-[13px] text-muted">
              TaxShift now: {d.action}
              {d.section ? ` · section ${d.section}` : ''}
              {d.action === 'answer' && d.amount !== undefined ? ` · ${rs(d.amount)}` : ''}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
