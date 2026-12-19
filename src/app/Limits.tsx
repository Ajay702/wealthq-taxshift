import results from '@/data/results.json'
import { Section } from './shared'

const B = results.evalB
const declines = Object.fromEntries(B.taxshiftDeclines) as Record<string, number>

const LIMITS = [
  ['It declines a lot', `On TaxShift-300 it answered ${B.all.coverage.k} of ${B.all.coverage.n}. It asked for a fact ${declines['ask: missing_fact'] ?? 0} times and abstained ${B.all.n - B.all.coverage.k - (declines['ask: missing_fact'] ?? 0)} times (no law yet, conflicting or unverified section numbers, out of scope).`],
  ['Its own 100% is not the claim', 'The 300 questions come from templates I wrote while building the parser, and I labelled them. The LLM comparison and the hand-worked sums are the evidence; the frame parser is regex-based and will miss phrasings real users write.'],
  ['Some new section numbers are unverified', 'The 2025 Act numbers for 50AA (debt funds), old-regime slabs, standard deduction and set-off are not confirmed from the Act text, so those answers abstain. The brief\'s "87A → 159" could not be verified; published mappings say 156 or "155/156".'],
  ['Narrow scope', 'Resident individuals, listed equity and mutual funds, surcharge-free incomes (under Rs 50 lakh). No property, crypto, F&O, NRIs, ESOPs or international funds.'],
  ['Two judgement calls', 'The Rs 1.25 lakh exemption is applied to the whole of FY 2024-25. For FY 2023-25 the new-regime rebate on 111A gains is disputed (ITAT vs department software), so TaxShift reports the conflict instead of picking.'],
]

export function Limits() {
  return (
    <Section id="limits" eyebrow="3 · Limits" title="What it does not do yet">
      <div className="grid grid-cols-2 gap-x-10 gap-y-5">
        {LIMITS.map(([h, b]) => (
          <div key={h}>
            <p className="text-[15px] font-medium">{h}</p>
            <p className="mt-0.5 text-[14px] text-muted">{b}</p>
          </div>
        ))}
      </div>
    </Section>
  )
}

const STEPS = [
  ['Q keeps writing the answer', 'When a question touches capital gains, rates or a section number, Q calls TaxShift as a tool with the parsed statement and the user\'s facts.'],
  ['TaxShift returns a decision', 'Answer (figures, lines, rule ids, sources), ask (the one fact that changes the tax), or abstain (why). Q phrases it; numbers not produced by the engine are rejected by the post-check.'],
  ['Rules are data, not prompts', 'A new Finance Act is a few new records with dates and sources. Old answers stay reproducible because every record keeps its effective dates.'],
]

export function PlugIn() {
  return (
    <Section id="plug" eyebrow="4 · Fit" title="How it would sit inside Q">
      <div className="grid grid-cols-3 gap-4">
        {STEPS.map(([h, b], i) => (
          <div key={h} className="rounded-lg border border-line bg-white px-5 py-4">
            <p className="font-mono text-[13px] text-faint">{i + 1}</p>
            <p className="mt-1 text-[15px] font-medium">{h}</p>
            <p className="mt-1 text-[14px] text-muted">{b}</p>
          </div>
        ))}
      </div>
      <p className="mt-8 text-[13px] text-faint">
        Unofficial demo built from public information; not affiliated with WealthQ. Not tax advice. FABRIC questions © Rajkiran Panuganti, CC BY 4.0. Code MIT.
      </p>
    </Section>
  )
}
