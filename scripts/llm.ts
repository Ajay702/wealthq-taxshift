// One structured LLM call, cached on disk under cache/llm/ by a hash of (model, system, prompt, schema).
// Backends: the Anthropic Messages API when ANTHROPIC_API_KEY is set, else the `claude` CLI in print mode.
// The shipped cache makes every eval re-run offline and free.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, utimesSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'

const CACHE = new URL('../cache/llm/', import.meta.url)
const MODELS: Record<string, string> = { sonnet: 'claude-sonnet-5-5' }
export let calls = 0
export let hits = 0

export async function llm(prompt: string, opts: { system: string; schema: object; model?: string; tag: string; offline?: boolean }): Promise<any> {
  const model = opts.model ?? 'sonnet'
  mkdirSync(CACHE, { recursive: true })
  const s = JSON.stringify(opts.schema)
  const key = createHash('sha256').update([model, opts.system, prompt, s].join('\x1f')).digest('hex').slice(0, 24)
  const path = new URL(`${opts.tag}-${key}.json`, CACHE)
  if (existsSync(path)) { hits++; const now = new Date(); utimesSync(path, now, now); return JSON.parse(readFileSync(path, 'utf8')) }
  if (opts.offline) return null
  calls++
  const out = process.env.ANTHROPIC_API_KEY ? await api(prompt, opts.system, opts.schema, model) : await cli(prompt, opts.system, s, model)
  writeFileSync(path, JSON.stringify(out, null, 1))
  return out
}

async function api(prompt: string, system: string, schema: object, model: string) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODELS[model] ?? model, max_tokens: 4000, system, messages: [{ role: 'user', content: prompt }], tools: [{ name: 'answer', description: 'Return the answer', input_schema: schema }], tool_choice: { type: 'tool', name: 'answer' } }),
      })
      const j: any = await r.json()
      return j.content.find((c: any) => c.type === 'tool_use').input
    } catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 10000 * (i + 1))) }
  }
}

function cli(prompt: string, system: string, schema: string, model: string): Promise<any> {
  const args = ['-p', '--model', model, '--output-format', 'json', '--no-session-persistence', '--system-prompt', system, '--json-schema', schema, '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '']
  const once = () => new Promise<any>((resolve, reject) => {
    const p = spawn('claude', args, { stdio: ['pipe', 'pipe', 'pipe'], cwd: tmpdir() })
    let out = '', err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('close', () => {
      try {
        const j = JSON.parse(out)
        if (j.is_error) throw new Error(String(j.result).slice(0, 300))
        if (j.structured_output) return resolve(j.structured_output)
        const t = String(j.result ?? '').replace(/^```(?:json)?|```$/gm, '').trim()
        resolve(JSON.parse(t.slice(t.indexOf('{'))))
      } catch (e) { reject(new Error(`claude -p failed: ${e} ${err.slice(-300)}`)) }
    })
    p.stdin.end(prompt)
  })
  return (async () => { for (let i = 0; ; i++) { try { return await once() } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 15000 * (i + 1))) } } })()
}

/** Run tasks with a concurrency limit. */
export async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) } }))
  return out
}
