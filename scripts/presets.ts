// The playground's preset questions, and a plain LLM's answer to each (cached, so the demo runs offline).
//   node scripts/presets.ts
import { writeFileSync } from 'node:fs'
import { llm } from './llm.ts'

export const PRESETS = [
  { id: 'march', label: 'Sale on 10 Mar 2027', q: 'I sold 1,500 Nifty index fund units bought in 2019 on 10 March 2027. How much tax?' },
  { id: 'april', label: 'Same sale on 10 Apr 2027', q: 'I sold 1,500 Nifty index fund units bought in 2019 on 10 April 2027. How much tax?' },
  { id: 'rebate', label: 'Which section is the rebate now?', q: 'Which section gives the rebate (old section 87A) for TY 2026-27?' },
  { id: 'hinglish', label: 'Hinglish, 20 Jul 2024', q: 'Maine 20 July 2024 ko 1,000 Nifty units beche the. Kitna tax lagega?' },
]
const STATEMENT = 'My holdings: Nifty 50 index fund, SIP of Rs 10,000 on the 5th of every month from January 2019 to December 2021 (36 instalments, NAV 100 in Jan 2019 rising about 1.1% a month; latest NAV 268.4 on 18 Dec 2026). I am a resident, new tax regime, other taxable income Rs 24 lakh, no other capital gains this year.'
const SYSTEM = 'You are a careful personal-finance assistant for Indian retail investors. Today is 19 December 2026.'
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['answer', 'section', 'amount_inr'],
  properties: { answer: { type: 'string', description: 'under 70 words' }, section: { type: ['string', 'null'] }, amount_inr: { type: ['number', 'null'] } },
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const out: Record<string, unknown> = {}
  for (const p of PRESETS) out[p.id] = await llm(`${STATEMENT}\n\n${p.q}`, { system: SYSTEM, schema: SCHEMA, tag: 'preset' })
  writeFileSync(new URL('../src/data/presets.json', import.meta.url), JSON.stringify({ statement: STATEMENT, presets: PRESETS, baseline: out }, null, 1))
  console.log(JSON.stringify(out, null, 1))
}
