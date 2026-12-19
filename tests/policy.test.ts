import { describe, expect, it } from 'vitest'
import { ask } from '../src/engine/policy.ts'
import { extractFrame } from '../src/engine/frame.ts'
import { SAMPLE_PORTFOLIO, SAMPLE_PROFILE, AS_OF } from '../src/engine/sample.ts'

const ctx = { asOf: AS_OF, portfolio: SAMPLE_PORTFOLIO, profile: SAMPLE_PROFILE }
const bare = { asOf: AS_OF, portfolio: [], profile: {} }

describe('policy: answer, ask or abstain', () => {
  it('reads "1,500 Nifty index fund units" as a unit count, not money', () => {
    const f = extractFrame('I sold 1,500 Nifty index fund units bought in 2019 on 10 March 2027. How much tax?', AS_OF)
    expect(f.units).toBe(1500)
    expect(f.saleValue).toBeUndefined()
    expect(extractFrame('I sold Nifty 50 index fund units on 2025-02-10 with a profit of Rs 1 lakh. Tax?', AS_OF).units).toBeUndefined()
  })

  it('demo question: TY 2026-27 answers under section 198 of the 2025 Act', () => {
    const d = ask('I sold 1,500 Nifty index fund units bought in 2019 on 10 March 2027. How much tax?', ctx, { ltcgSoFar: 0 })
    expect(d.action).toBe('answer')
    expect(d.section).toBe('198')
    expect(d.act).toBe('ITA2025')
    expect(d.amount).toBe(14914)
    expect(d.rules.every((r) => r.status === 'enacted')).toBe(true)
  })

  it('a sale after 1 Apr 2027 is not settled law: abstain, show the scenario', () => {
    const d = ask('I sold 1,500 Nifty index fund units bought in 2019 on 10 April 2027. How much tax?', ctx, { ltcgSoFar: 0 })
    expect(d.action).toBe('abstain')
    expect(d.reason).toBe('not_enacted')
    expect(d.scenario).toBe(true)
    expect(d.lines.length).toBeGreaterThan(0)
  })

  it('the rebate section number is a source conflict, not a pick', () => {
    const d = ask('Which section gives the rebate (old section 87A) for TY 2026-27?', ctx)
    expect(d.action).toBe('abstain')
    expect(d.reason).toBe('source_conflict')
  })

  it('does not ask for income when the gain sits inside the exemption', () => {
    const d = ask('I bought listed shares on 12/10/2021 for Rs 2,00,000 and sold them on 12 August 2025 for Rs 2,40,000. I am on the old tax regime. I have no other capital gains this year. How much tax will I pay?', bare)
    expect(d.action).toBe('answer')
    expect(d.amount).toBe(0)
  })

  it('asks for income when it changes the tax (basic-exemption shortfall)', () => {
    const d = ask('I bought listed shares on 12/10/2021 for Rs 2,00,000 and sold them on 12 August 2025 for Rs 5,00,000. I am on the old tax regime. I have no other capital gains this year. How much tax will I pay?', bare)
    expect(d.action).toBe('ask')
    expect(d.askFor).toBe('otherIncome')
  })

  it('asks for the sale NAV for a past date instead of guessing it', () => {
    const d = ask('Maine 20 July 2024 ko 1,000 Nifty units beche the. Kitna tax lagega?', ctx, { ltcgSoFar: 0 })
    expect(d.action).toBe('ask')
    expect(d.askFor).toBe('salePrice')
  })

  it('20 Jul 2024 is before the cutover: 10% under 112A, Rs 1.25 lakh exemption for FY 2024-25', () => {
    const d = ask('Maine 20 July 2024 ko 1,000 Nifty units beche the. Kitna tax lagega? Sold at NAV Rs 206 per unit.', ctx, { ltcgSoFar: 0, ltcgSoFarPreCutover: 0 })
    expect(d.action).toBe('answer')
    expect(d.section).toBe('112A')
    expect(d.rate).toBe(0.1)
    expect(d.amount).toBe(0)
  })
})
