// Deletes cached LLM answers no eval uses any more (e.g. after a question in TaxShift-300 was reworded).
// Re-runs every eval offline (each cache hit refreshes the file's mtime), then removes files not touched.
//   node scripts/prune-cache.ts
import { readdirSync, statSync, unlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const dir = new URL('../cache/llm/', import.meta.url)
const start = Date.now() - 1000
for (const s of [['scripts/eval-b.ts', '--check'], ['scripts/eval-a.ts', '--offline'], ['scripts/presets.ts']]) execFileSync('node', s, { stdio: 'ignore' })
let n = 0
for (const f of readdirSync(dir)) {
  const p = new URL(f, dir)
  if (statSync(p).mtimeMs < start) { unlinkSync(p); n++ }
}
console.log(`removed ${n} unused cached answers, kept ${readdirSync(dir).length}`)
