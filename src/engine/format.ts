// Indian-style money formatting and the post-check that rejects any number the engine did not produce.

/** 1250000 -> "12,50,000" */
export function inr(n: number): string {
  const neg = n < 0
  const s = String(Math.round(Math.abs(n)))
  const last3 = s.slice(-3)
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return (neg ? '-' : '') + (rest ? `${rest},${last3}` : last3)
}

export const rs = (n: number) => `Rs ${inr(n)}`
export const pct = (r: number) => `${+(r * 100).toFixed(2)}%`

/** Every numeric token in a text, normalised (commas dropped, lakh/crore expanded). */
export function numbersIn(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/(\d+(?:,\d{2,3})*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lac|l|k|%)?(?![\w])/gi)) {
    let v = Number(m[1].replace(/,/g, ''))
    const u = (m[2] ?? '').toLowerCase()
    if (/^cr/.test(u)) v *= 1e7
    else if (/^(lakh|lac|l$)/.test(u)) v *= 1e5
    else if (u === 'k') v *= 1e3
    out.push(Math.round(v * 100) / 100)
  }
  return out
}

/**
 * Numbers in `text` that are not in `allowed` (tolerance Rs 1). Small integers (<= 31) are ignored as they are
 * almost always day numbers, list markers or month counts; years and section numbers must be in `allowed`.
 */
export function uncitedNumbers(text: string, allowed: number[]): number[] {
  const ok = (v: number) => v <= 31 || allowed.some((a) => Math.abs(a - v) <= 1)
  return [...new Set(numbersIn(text).filter((v) => !ok(v)))]
}
