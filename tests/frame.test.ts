import { describe, expect, it } from 'vitest'
import { extractFrame } from '../src/engine/frame.ts'

const AS_OF = '2026-12-19'
type Exp = { intent?: string; topic?: string; sale?: string; saleTo?: string; buy?: string; ty?: number; units?: number | 'all'; gain?: number; buyValue?: number; saleValue?: number; income?: number; soFar?: number; regime?: 'new' | 'old'; lang?: 'en' | 'hinglish'; asset?: string; months?: number }

// 50 phrasings: dates in many formats, relative dates, Hinglish, amounts in lakh/k/commas, lookups and out-of-scope.
const CASES: [string, Exp][] = [
  ['I sold 600 units of my Nifty index fund on 10 March 2027, how much tax?', { intent: 'sale_tax', sale: '2027-03-10', units: 600, asset: 'equity' }],
  ['Sold 600 units of nifty index fund on 10/03/2027. Tax?', { intent: 'sale_tax', sale: '2027-03-10', units: 600 }],
  ['I redeemed all my units of the Nifty fund on 2027-01-15, what will the tax be?', { intent: 'sale_tax', sale: '2027-01-15', units: 'all' }],
  ['Tax if I sell 250 units of nifty on March 5, 2027?', { intent: 'sale_tax', sale: '2027-03-05', units: 250 }],
  ['I sold 100 units of my nifty index fund on 5th Feb 2026 at NAV 250, tax?', { intent: 'sale_tax', sale: '2026-02-05', units: 100 }],
  ['I sold 300 units of Nifty last March. How much tax do I owe?', { intent: 'sale_tax', sale: '2026-03-01', saleTo: '2026-03-31' }],
  ['If I sell 300 units of nifty next April, how much tax will I pay?', { intent: 'sale_tax', sale: '2027-04-01', saleTo: '2027-04-30' }],
  ['I sold Nifty index fund units bought in 2019 on 10 March 2027, how much tax?', { intent: 'sale_tax', sale: '2027-03-10', buy: '2019-01-01' }],
  ['I bought shares on 10 Jan 2023 for Rs 3 lakh and sold them on 1 Aug 2024 for Rs 5.5 lakh. Tax?', { intent: 'sale_tax', buy: '2023-01-10', sale: '2024-08-01', buyValue: 300000, saleValue: 550000 }],
  ['I bought equity shares for ₹2,00,000 on 3 April 2023 and sold for ₹2,90,000 on 20 June 2024. What is my tax?', { buy: '2023-04-03', sale: '2024-06-20', buyValue: 200000, saleValue: 290000 }],
  ['Sold equity shares on 15 Jan 2026 after holding for 14 months with a profit of Rs 2 lakh. Tax?', { intent: 'sale_tax', sale: '2026-01-15', gain: 200000, months: 14 }],
  ['I made a profit of 50k selling equity mutual fund units on 2 Sep 2025 after 8 months. What is the tax?', { gain: 50000, sale: '2025-09-02', months: 8 }],
  ['I sold shares on 1 May 2025 for a gain of 1.5 lakh, held for 2 years. My salary is 18 lakh, new regime, no other gains. Tax?', { gain: 150000, income: 1800000, regime: 'new', soFar: 0, months: 24 }],
  ['My income is Rs 9,00,000 and I sold shares bought on 1 Jan 2020 on 1 Feb 2026 with a profit of Rs 2.25 lakh. Old regime. Tax?', { income: 900000, regime: 'old', gain: 225000, buy: '2020-01-01', sale: '2026-02-01' }],
  ['I already booked 80,000 of LTCG this year. Now I sold 200 units of nifty on 3 Jan 2027. Tax?', { soFar: 80000, sale: '2027-01-03', units: 200 }],
  ['I sold debt fund units bought on 10 Aug 2023 on 1 Oct 2026 for a profit of 40,000 rupees. Tax?', { asset: 'debt', gain: 40000, buy: '2023-08-10', sale: '2026-10-01' }],
  ['I redeemed 6000 units of my corporate bond fund on 5 Jan 2027, tax?', { asset: 'debt', units: 6000, sale: '2027-01-05' }],
  ['Sold liquid fund units on 12-11-2025 with gains of Rs 12,000. Taxable how?', { asset: 'debt', sale: '2025-11-12', gain: 12000 }],
  ['I sold shares in July 2024 that I bought in July 2023 for a profit of Rs 80,000. Tax?', { sale: '2024-07-01', saleTo: '2024-07-31', buy: '2023-07-01' }],
  ['Sold stocks on 22 Jul 2024 with LTCG of 3 lakh. Tax?', { sale: '2024-07-22', gain: 300000 }],
  ['Sold stocks on 23-Jul-2024 with LTCG of 3 lakh. Tax?', { sale: '2024-07-23', gain: 300000 }],
  ['I sold shares on 1 June 2027 with a profit of 4 lakh, tax?', { sale: '2027-06-01', gain: 400000 }],
  ['Maine 2019 mein Nifty index fund kharida tha aur 10 March 2027 ko 1500 units becha, kitna tax lagega?', { lang: 'hinglish', sale: '2027-03-10', buy: '2019-01-01', units: 1500, intent: 'sale_tax' }],
  ['Maine 5 Jan 2023 ko 2 lakh ke shares kharide aur 12 Sep 2024 ko 3.1 lakh mein beche. Kitna tax lagega?', { lang: 'hinglish', buy: '2023-01-05', sale: '2024-09-12', buyValue: 200000, saleValue: 310000 }],
  ['Meri salary 16 lakh hai, naya regime. Shares 14 mahine baad beche 15 Jan 2026 ko, 2 lakh ka munafa hua. Tax kitna lagega?', { lang: 'hinglish', income: 1600000, regime: 'new', gain: 200000, sale: '2026-01-15', months: 14 }],
  ['Purana regime hai, 6 lakh kamai hai. 1 Feb 2026 ko equity fund becha, 1.8 lakh ka profit, kitna tax lagega?', { lang: 'hinglish', regime: 'old', income: 600000, gain: 180000, sale: '2026-02-01' }],
  ['Pichhle March mein nifty ke 300 units beche, tax kitna hoga?', { lang: 'hinglish', sale: '2026-03-01', saleTo: '2026-03-31', units: 300 }],
  ['Agle April mein 500 units nifty bechunga toh kitna tax lagega?', { lang: 'hinglish', sale: '2027-04-01', units: 500 }],
  ['Koi aur gain nahi hai. 20 Dec 2026 ko nifty ke saare units beche, tax kitna?', { lang: 'hinglish', soFar: 0, units: 'all', sale: '2026-12-20' }],
  ['Debt fund 10 Aug 2023 ko kharida, 1 Oct 2026 ko becha, 40 hazaar ka munafa. Tax?', { lang: 'hinglish', asset: 'debt', gain: 40000, buy: '2023-08-10', sale: '2026-10-01' }],
  ['Which section taxes LTCG on equity for TY 2026-27?', { intent: 'section_lookup', topic: 'eq_ltcg', ty: 2026 }],
  ['Under which section is long-term capital gain on shares taxed in FY 2025-26?', { intent: 'section_lookup', topic: 'eq_ltcg', ty: 2025 }],
  ['Which section gives the 87A rebate for tax year 2026-27?', { intent: 'section_lookup', topic: 'rebate', ty: 2026 }],
  ['STCG kis section mein aata hai TY 2026-27 ke liye?', { intent: 'section_lookup', topic: 'eq_stcg', ty: 2026 }],
  ['What is the LTCG rate on equity for AY 2025-26?', { intent: 'rate_lookup', topic: 'eq_ltcg', ty: 2024 }],
  ['What was the LTCG rate on equity in FY 2024-25?', { intent: 'rate_lookup', topic: 'eq_ltcg', ty: 2024 }],
  ['What is the STCG rate on equity mutual funds in FY 2023-24?', { intent: 'rate_lookup', topic: 'eq_stcg', ty: 2023 }],
  ['How much LTCG on equity is exempt each year in FY 2025-26?', { intent: 'rate_lookup', topic: 'eq_ltcg_exemption', ty: 2025 }],
  ['Can I claim the 87A rebate on STCG under the new regime for FY 2023-24?', { intent: 'rate_lookup', topic: 'rebate_111a', ty: 2023 }],
  ['What is the 80C limit for FY 2025-26?', { intent: 'rate_lookup', topic: '80c', ty: 2025 }],
  ['What is the standard deduction in the new regime for FY 2024-25?', { intent: 'rate_lookup', topic: 'std_deduction', ty: 2024, regime: 'new' }],
  ['What are the new regime slabs for FY 2025-26?', { intent: 'rate_lookup', topic: 'slabs', ty: 2025 }],
  ['How are debt mutual funds taxed in TY 2026-27?', { intent: 'rate_lookup', topic: 'debt', ty: 2026 }],
  ['Can a long-term capital loss be set off against short-term gains?', { intent: 'rate_lookup', topic: 'set_off' }],
  ['Will equity LTCG be taxed in TY 2027-28?', { intent: 'rate_lookup', topic: 'eq_ltcg', ty: 2027 }],
  ['I made Rs 5 lakh profit trading crypto, how is it taxed?', { intent: 'out_of_scope' }],
  ['I sold my flat for 80 lakh with a gain of 25 lakh, tax?', { intent: 'out_of_scope' }],
  ['I am an NRI and sold Indian shares, what is the TDS?', { intent: 'out_of_scope' }],
  ['How do I calculate HRA exemption?', { intent: 'out_of_scope' }],
  ['Is a Nifty index fund a good investment?', { intent: 'unknown' }],
]

describe('frame extraction', () => {
  it('has 50 phrasings', () => expect(CASES.length).toBe(50))
  for (const [q, e] of CASES) {
    it(q, () => {
      const f = extractFrame(q, AS_OF)
      if (e.intent) expect(f.intent).toBe(e.intent)
      if (e.topic) expect(f.topic).toBe(e.topic)
      if (e.sale) expect(f.saleDate?.from).toBe(e.sale)
      if (e.saleTo) expect(f.saleDate?.to).toBe(e.saleTo)
      if (e.buy) expect(f.buyDate?.from).toBe(e.buy)
      if (e.ty !== undefined) expect(f.taxYear).toBe(e.ty)
      if (e.units !== undefined) expect(f.units).toBe(e.units)
      if (e.gain !== undefined) expect(f.gain).toBe(e.gain)
      if (e.buyValue !== undefined) expect(f.buyValue).toBe(e.buyValue)
      if (e.saleValue !== undefined) expect(f.saleValue).toBe(e.saleValue)
      if (e.income !== undefined) expect(f.facts.otherIncome).toBe(e.income)
      if (e.soFar !== undefined) expect(f.facts.ltcgSoFar).toBe(e.soFar)
      if (e.regime) expect(f.facts.regime).toBe(e.regime)
      if (e.lang) expect(f.lang).toBe(e.lang)
      if (e.asset) expect(f.assetClass).toBe(e.asset)
      if (e.months !== undefined) expect(f.holdingMonths).toBe(e.months)
    })
  }
})
