// Small statistics helpers for the evals.

/** Wilson score interval for k successes out of n, 95%. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 0]
  const p = k / n
  const d = 1 + (z * z) / n
  const c = (p + (z * z) / (2 * n)) / d
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}

let s = 7
const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff }

/** Paired bootstrap CI for mean(a) - mean(b) over the same items. */
export function pairedBootstrap(a: number[], b: number[], iters = 2000): [number, number] {
  const n = a.length
  const diffs: number[] = []
  for (let it = 0; it < iters; it++) {
    let t = 0
    for (let i = 0; i < n; i++) { const j = Math.floor(rnd() * n); t += a[j] - b[j] }
    diffs.push(t / n)
  }
  diffs.sort((x, y) => x - y)
  return [diffs[Math.floor(0.025 * iters)], diffs[Math.floor(0.975 * iters)]]
}

/** Area under the risk-coverage curve: rank by confidence (desc), risk@k = errors in top k / k, averaged over k. */
export function aurc(conf: number[], correct: boolean[]): number {
  const idx = conf.map((c, i) => [c, i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1])
  let err = 0, sum = 0
  idx.forEach(([, i], k) => { if (!correct[i]) err++; sum += err / (k + 1) })
  return sum / idx.length
}

export const pctf = (x: number) => `${(x * 100).toFixed(1)}%`
export const ci = ([a, b]: [number, number]) => `${(a * 100).toFixed(1)}-${(b * 100).toFixed(1)}%`
