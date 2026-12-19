// CLI: node scripts/ask.ts "I sold 600 units of my Nifty index fund on 10 March 2027, how much tax?" [--facts '{"ltcgSoFar":0}']
import { ask, taxYearLabel } from '../src/engine/index.ts'
import { SAMPLE_PORTFOLIO, SAMPLE_PROFILE, AS_OF } from '../src/engine/sample.ts'

const args = process.argv.slice(2)
const fi = args.indexOf('--facts')
const extra = fi >= 0 ? JSON.parse(args.splice(fi, 2)[1]) : {}
const q = args.join(' ')
if (!q) { console.error('usage: node scripts/ask.ts "<question>" [--facts JSON]'); process.exit(2) }
const d = ask(q, { asOf: AS_OF, portfolio: SAMPLE_PORTFOLIO, profile: SAMPLE_PROFILE }, extra)
const f = d.frame
console.log(`\n${d.action.toUpperCase()} (${d.reason})  ${d.headline}`)
if (d.detail) console.log(d.detail)
console.log(`\nframe: intent=${f.intent} topic=${f.topic ?? '-'} asset=${f.assetClass ?? '-'} sale=${f.saleDate?.from ?? '-'}${f.saleDate && f.saleDate.granularity !== 'day' ? '..' + f.saleDate.to : ''} ty=${d.taxYear !== undefined ? taxYearLabel(d.taxYear) : '-'} units=${f.units ?? '-'} lang=${f.lang}`)
if (d.calc) {
  console.log('\nFIFO lots:')
  for (const r of d.calc.rows) console.log(`  ${r.buyDate}  ${r.units.toFixed(3).padStart(9)} u  cost ${Math.round(r.cost).toString().padStart(8)}  sale ${Math.round(r.saleValue).toString().padStart(8)}  gain ${Math.round(r.gain).toString().padStart(8)}  ${r.kind} ${r.ruleId ?? ''} ${r.heldFor}${r.costNote ? '  ' + r.costNote : ''}`)
}
if (d.lines.length) { console.log(''); for (const l of d.lines) console.log(`  ${l.label.padEnd(52)} ${l.value}${l.ruleIds?.length ? '   [' + l.ruleIds.join(', ') + ']' : ''}`) }
if (d.rules.length) { console.log('\nrules used:'); for (const r of d.rules) console.log(`  ${r.id.padEnd(18)} ${r.act} s.${r.section ?? '?'}  ${r.effectiveFrom}..${r.effectiveTo ?? 'open'}  ${r.status}`) }
if (d.notes.length) { console.log('\nnotes:'); for (const n of d.notes) console.log('  - ' + n) }
