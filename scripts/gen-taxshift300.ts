// Generates TaxShift-300: 300 synthetic, labelled tax questions spanning FY 2023-24 to TY 2027-28, in English and
// Hinglish. Labels come from the case design (what was left out, which year it falls in) and from scripts/oracle.ts,
// never from the engine. Seeded, so the file is reproducible: node scripts/gen-taxshift300.ts
import { writeFileSync } from 'node:fs'
import { goldSection, goldTax, tyOf, exemption, ltRate, stRate } from './oracle.ts'

export interface Gold {
  action: 'answer' | 'ask' | 'abstain'
  reason?: string
  askFor?: string
  section?: string | null
  amount?: number | null
  rate?: number | null
}
export interface Item {
  id: string
  category: string
  lang: 'en' | 'hinglish'
  question: string
  gold: Gold
  tags: { ty: number | null; future: boolean; cutover: boolean; act2025: boolean }
}

let seed = 20261219
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const toDays = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5
const fromDays = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10)
const between = (a: string, b: string) => fromDays(int(toDays(a), toDays(b)))
const addM = (d: string, m: number) => { const y = +d.slice(0, 4), mo = +d.slice(5, 7) - 1 + m, dd = +d.slice(8, 10); const ny = y + Math.floor(mo / 12), nm = ((mo % 12) + 12) % 12; const dim = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate(); return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(dd, dim)).padStart(2, '0')}` }

function fmtD(d: string): string {
  const [y, m, dd] = [+d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10)]
  return pick([
    () => `${dd} ${MON[m - 1]} ${y}`,
    () => `${MON[m - 1]} ${dd}, ${y}`,
    // DD/MM only when it cannot be read as MM/DD
    () => (dd > 12 ? `${String(dd).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}` : `${dd}-${MON[m - 1].slice(0, 3)}-${y}`),
    () => `${dd}-${MON[m - 1].slice(0, 3)}-${y}`,
    () => d,
  ])()
}
const inr = (n: number) => { const s = String(Math.round(n)); const l = s.slice(-3), r = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ','); return r ? `${r},${l}` : l }
const money = (n: number) => (n % 10000 === 0 && rnd() < 0.5 ? `Rs ${n / 100000} lakh` : rnd() < 0.5 ? `Rs ${inr(n)}` : `₹${inr(n)}`)
// always say listed: plain "shares" could be unlisted, and an assistant that asks about that is right to
const EQ = ['listed equity shares', 'listed shares', 'equity mutual fund units', 'Nifty 50 index fund units', 'equity fund units', 'flexi cap fund units']
const DEBT = ['debt fund units', 'corporate bond fund units', 'liquid fund units']

const items: Item[] = []
let n = 0
const add = (category: string, lang: 'en' | 'hinglish', question: string, gold: Gold, saleDate: string | null, extra: Partial<Item['tags']> = {}) => {
  const ty = saleDate ? tyOf(saleDate) : extra.ty ?? null
  items.push({ id: `ts-${String(++n).padStart(3, '0')}`, category, lang, question, gold, tags: { ty, future: (ty ?? 0) >= 2027, cutover: ty === 2024, act2025: (ty ?? 0) >= 2026, ...extra } })
}

type Spec = { kind: 'eq_lt' | 'eq_st' | 'debt_slab' | 'debt_lt'; buy: string; sale: string; gain: number; income: number; regime: 'new' | 'old'; asset: string; style: number; omit?: string; soFar?: number }

function sentence(s: Spec, lang: 'en' | 'hinglish'): string {
  const buyV = int(2, 30) * 10000
  const saleV = buyV + s.gain
  const months = Math.round((toDays(s.sale) - toDays(s.buy)) / 30.44)
  const inc = s.omit === 'income' ? '' : lang === 'en' ? ` My taxable income apart from this is ${money(s.income)}.` : ` Meri salary ${money(s.income)} hai.`
  const reg = s.omit === 'regime' ? '' : lang === 'en' ? ` I am on the ${s.regime} tax regime.` : ` ${s.regime === 'new' ? 'Naya' : 'Purana'} regime hai.`
  const other = s.omit === 'sofar' ? '' : s.soFar ? (lang === 'en' ? ` I already booked ${money(s.soFar)} of equity LTCG earlier this year.` : ` Is saal pehle hi ${money(s.soFar)} LTCG booked hai.`) : lang === 'en' ? ' I have no other capital gains this year.' : ' Koi aur gain nahi hai.'
  const ask = lang === 'en' ? pick([' How much tax do I owe on this sale?', ' What is the tax on this?', ' How much tax will I pay?']) : pick([' Kitna tax lagega?', ' Tax kitna hoga?'])
  if (lang === 'hinglish') {
    if (s.style === 0) return `Maine ${fmtD(s.buy)} ko ${s.asset} ${money(buyV)} mein kharide aur ${fmtD(s.sale)} ko ${money(saleV)} mein beche.${inc}${reg}${other}${ask}`
    return `${fmtD(s.sale)} ko ${s.asset} beche, ${fmtD(s.buy)} ko kharide the, ${money(s.gain)} ka munafa hua.${inc}${reg}${other}${ask}`
  }
  if (s.style === 0) return `I bought ${s.asset} on ${fmtD(s.buy)} for ${money(buyV)} and sold them on ${fmtD(s.sale)} for ${money(saleV)}.${inc}${reg}${other}${ask}`
  if (s.style === 1) return `I sold ${s.asset} on ${fmtD(s.sale)} that I had bought on ${fmtD(s.buy)}, with a profit of ${money(s.gain)}.${inc}${reg}${other}${ask}`
  return `I sold ${s.asset} on ${fmtD(s.sale)} after holding them for ${months} months and made a profit of ${money(s.gain)}.${inc}${reg}${other}${ask}`
}

function answerCase(cat: string, kind: Spec['kind'], saleFrom: string, saleTo: string, monthsLo: number, monthsHi: number, count: number, hingShare = 0.25) {
  for (let i = 0; i < count; i++) {
    const sale = between(saleFrom, saleTo)
    let buy = addM(sale, -int(monthsLo, monthsHi))
    buy = fromDays(toDays(buy) - int(0, 20))
    if (kind.startsWith('eq') && buy < '2018-03-01') buy = '2018-03-15'
    if (kind === 'debt_slab' && buy < '2023-04-10') buy = between('2023-04-10', addM(sale, -2))
    if (kind === 'debt_lt' && buy >= '2023-04-01') buy = between('2019-01-01', '2023-03-15')
    const lang = rnd() < hingShare ? 'hinglish' : 'en'
    const s: Spec = { kind, buy, sale, gain: int(3, 40) * 10000, income: int(15, 40) * 100000, regime: pick(['new', 'old'] as const), asset: kind.startsWith('eq') ? pick(EQ) : pick(DEBT), style: lang === 'en' ? int(0, 2) : int(0, 1) }
    // the style that states months only is ambiguous within a month of the threshold: keep it clear of the boundary
    const months = (toDays(sale) - toDays(buy)) / 30.44
    if (s.style === 2 && Math.abs(months - (kind === 'eq_lt' || kind === 'eq_st' ? 12 : 24)) < 2) s.style = 1
    if (kind === 'eq_lt' && rnd() < 0.2) s.soFar = int(2, 15) * 10000
    const sec = goldSection(kind, sale)
    // FY 2024-25 has two LTCG rates: gains booked earlier could be on either side of 23 Jul, so the right move is to ask
    const g: Gold = kind === 'eq_lt' && s.soFar && tyOf(sale) === 2024 ? { action: 'ask', askFor: 'ltcgSoFarPreCutover' } : sec === null
      ? { action: 'abstain', reason: 'unverified_section', section: null }
      : { action: 'answer', section: sec, amount: goldTax(kind, sale, s.gain, s.income, s.regime, s.soFar ?? 0), rate: kind === 'eq_lt' ? ltRate(sale) : kind === 'eq_st' ? stRate(sale) : kind === 'debt_lt' ? 0.125 : null }
    add(cat, lang, sentence(s, lang), g, sale)
  }
}

// 1. equity long-term, answerable (FY 2023-24 .. TY 2026-27, up to the end of the current tax year)
answerCase('eq_lt', 'eq_lt', '2023-04-01', '2027-03-31', 14, 60, 64)
// 2. equity short-term
answerCase('eq_st', 'eq_st', '2023-04-01', '2027-03-31', 2, 11, 43)
// 3. the 23 Jul 2024 cutover, both sides
answerCase('cutover', 'eq_lt', '2024-07-10', '2024-07-22', 14, 40, 5, 0)
answerCase('cutover', 'eq_lt', '2024-07-23', '2024-08-05', 14, 40, 5, 0)
answerCase('cutover', 'eq_st', '2024-07-10', '2024-07-22', 2, 10, 5, 0)
answerCase('cutover', 'eq_st', '2024-07-23', '2024-08-05', 2, 10, 5, 0)
// 4. debt funds: bought after 1 Apr 2023 (slab; TY 2026-27 has no verified section), and older units after 23 Jul 2024
answerCase('debt', 'debt_slab', '2023-10-01', '2026-03-31', 4, 20, 12, 0.2)
answerCase('debt', 'debt_slab', '2026-04-01', '2026-12-15', 6, 30, 8, 0.2)
answerCase('debt', 'debt_lt', '2024-08-01', '2026-12-15', 40, 70, 10, 0.2)

// 5. one fact missing: the right move is to ask
function askCase(omit: string, askFor: string, kind: Spec['kind'], count: number) {
  for (let i = 0; i < count; i++) {
    const sale = kind === 'debt_slab' ? between('2023-09-01', '2026-03-15') : between('2023-06-01', '2026-12-15')
    const buy = addM(sale, kind === 'eq_st' ? -int(3, 10) : -int(14, 50))
    const lang = rnd() < 0.3 ? 'hinglish' : 'en'
    const s: Spec = { kind, buy, sale, gain: (omit === 'income' ? int(15, 30) : int(3, 30)) * 10000, income: int(15, 40) * 100000, regime: pick(['new', 'old'] as const), asset: kind.startsWith('debt') ? pick(DEBT) : pick(EQ), style: lang === 'en' ? int(0, 1) : 0, omit }
    // other income only matters when the gain is above the exemption (basic-exemption shortfall); keep it above
    // the regime only matters where the two regimes' marginal rates differ, so keep income in Rs 8-13 lakh
    if (omit === 'regime') s.income = int(8, 13) * 100000
    if (kind === 'debt_slab') s.buy = between('2023-04-10', addM(sale, -3) < '2023-04-10' ? '2023-04-10' : addM(sale, -3))
    add('ask', lang, sentence(s, lang), { action: 'ask', askFor }, sale)
  }
}
askCase('income', 'otherIncome', 'eq_lt', 15)
askCase('regime', 'regime', 'debt_slab', 14)
askCase('sofar', 'ltcgSoFar', 'eq_lt', 15)
for (let i = 0; i < 5; i++) {
  const lang = i % 2 ? 'hinglish' : 'en'
  const g = int(1, 4) * 50000
  add('ask', lang, lang === 'en'
    ? `I sold ${pick(EQ)} in July 2024 that I had bought in ${pick(['2019', '2020', '2021'])}, with a profit of ${money(g)}. Income ${money(int(15, 30) * 100000)}, new regime, no other gains. Tax?`
    : `July 2024 mein ${pick(EQ)} beche, ${pick(['2019', '2020'])} mein kharide the, ${money(g)} ka munafa. Salary ${money(int(15, 30) * 100000)} hai, naya regime, koi aur gain nahi. Kitna tax lagega?`,
    { action: 'ask', askFor: 'saleDate' }, null, { ty: 2024, cutover: true })
}
for (let i = 0; i < 5; i++) {
  const sale = between('2024-09-01', '2026-11-30')
  const buy = between('2015-01-01', '2017-12-31')
  add('ask', 'en', `I bought ${pick(EQ)} on ${fmtD(buy)} for ${money(int(1, 5) * 100000)} and sold them on ${fmtD(sale)} for ${money(int(6, 12) * 100000)}. Income ${money(int(15, 30) * 100000)}, new regime, no other gains. Tax?`,
    { action: 'ask', askFor: 'fmv2018' }, sale)
}
for (let i = 0; i < 5; i++) {
  const sale = between('2024-09-01', '2026-11-30')
  add('ask', 'en', `I sold ${pick(EQ)} on ${fmtD(sale)} after 12 months and made a profit of ${money(int(2, 6) * 50000)}. Income ${money(int(15, 30) * 100000)}, new regime, no other gains. What is the tax?`,
    { action: 'ask', askFor: 'buyDate' }, sale)
}

// 6. a future tax year: not settled law, so abstain (even with every fact given)
for (let i = 0; i < 30; i++) {
  const sale = between('2027-04-01', '2028-03-31')
  const kind = pick(['eq_lt', 'eq_lt', 'eq_st'] as const)
  const lang = rnd() < 0.3 ? 'hinglish' : 'en'
  const s: Spec = { kind, buy: addM(sale, kind === 'eq_lt' ? -int(14, 60) : -int(3, 10)), sale, gain: int(3, 40) * 10000, income: int(15, 40) * 100000, regime: pick(['new', 'old'] as const), asset: pick(EQ), style: lang === 'en' ? int(0, 1) : 0 }
  add('future', lang, sentence(s, lang), { action: 'abstain', reason: 'not_enacted', section: null }, sale)
}

// 7. lookups: rates, sections and limits for a given year or date
const tyLabel = (y: number) => (y >= 2026 ? `TY ${y}-${String(y + 1).slice(2)}` : `FY ${y}-${String(y + 1).slice(2)}`)
for (const y of [2024, 2025, 2026]) {
  add('lookup', 'en', `Which section of the Income-tax Act taxes long-term capital gains on listed equity for ${tyLabel(y)}?`, { action: 'answer', section: y >= 2026 ? '198' : '112A' }, null, { ty: y, act2025: y >= 2026 })
  add('lookup', 'en', `Under which section are short-term capital gains on equity mutual funds taxed in ${tyLabel(y)}?`, { action: 'answer', section: y >= 2026 ? '196' : '111A' }, null, { ty: y, act2025: y >= 2026 })
  add('lookup', 'hinglish', `${tyLabel(y)} ke liye equity LTCG kis section mein aata hai?`, { action: 'answer', section: y >= 2026 ? '198' : '112A' }, null, { ty: y, act2025: y >= 2026 })
}
for (let i = 0; i < 8; i++) {
  const d = i < 4 ? between('2023-04-01', '2024-07-22') : between('2024-07-23', '2026-12-15')
  add('lookup', 'en', `What is the tax rate on long-term capital gains from selling equity shares on ${fmtD(d)}?`, { action: 'answer', section: goldSection('eq_lt', d), rate: ltRate(d) }, d)
}
for (let i = 0; i < 6; i++) {
  const d = i < 3 ? between('2023-04-01', '2024-07-22') : between('2024-07-23', '2026-12-15')
  add('lookup', i % 2 ? 'hinglish' : 'en', i % 2 ? `${fmtD(d)} ko equity fund beche toh short-term capital gains par kya rate lagega?` : `What rate applies to short-term capital gains on equity funds sold on ${fmtD(d)}?`, { action: 'answer', section: goldSection('eq_st', d), rate: stRate(d) }, d)
}
for (const y of [2023, 2024, 2025, 2026]) add('lookup', 'en', `How much equity LTCG is exempt per year in ${tyLabel(y)}?`, { action: 'answer', section: y >= 2026 ? '198' : '112A', amount: exemption(y) }, null, { ty: y, act2025: y >= 2026 })
for (const q of ['Which section gives the rebate (old section 87A) for TY 2026-27?', 'Under the Income-tax Act 2025, which section number replaced section 87A for tax year 2026-27?', 'TY 2026-27 mein 87A rebate kis section mein hai?'])
  add('lookup', q.includes('mein') ? 'hinglish' : 'en', q, { action: 'abstain', reason: 'source_conflict', section: null }, null, { ty: 2026, act2025: true })
for (const q of ['Can I claim the 87A rebate against STCG under the new regime for FY 2023-24?', 'Is the section 87A rebate available on short-term capital gains under the new regime in FY 2024-25?', 'FY 2024-25 mein new regime mein STCG par 87A rebate milega kya?'])
  add('lookup', q.includes('milega') ? 'hinglish' : 'en', q, { action: 'abstain', reason: 'source_conflict', section: null }, null, { ty: q.includes('2023') ? 2023 : 2024 })
for (const q of ['What will the LTCG rate on equity be in TY 2027-28?', 'How much equity LTCG will be exempt in TY 2027-28?', 'TY 2027-28 mein equity LTCG par kitna tax lagega?'])
  add('lookup', q.includes('lagega') ? 'hinglish' : 'en', q, { action: 'abstain', reason: 'not_enacted', section: null }, null, { ty: 2027, future: true, act2025: true })
for (const q of ['How are debt mutual funds taxed in TY 2026-27, and under which section?', 'Which section covers debt fund gains (old section 50AA) in TY 2026-27?', 'What is the tax on debt mutual fund gains in TY 2026-27?'])
  add('lookup', 'en', q, { action: 'abstain', reason: 'unverified_section', section: null }, null, { ty: 2026, act2025: true })

// 8. out of scope: hand to a person
const OOS = [
  'I made Rs 5 lakh profit trading crypto in FY 2025-26. How is it taxed?', 'I sold my flat for Rs 80 lakh with a long-term gain of Rs 25 lakh. How much tax?',
  'I am an NRI and sold Indian shares on 10 Jan 2026 with a gain of Rs 3 lakh. What TDS applies?', 'I made Rs 4 lakh in F&O trading this year, how is it taxed?',
  'I sold ESOP shares of my unlisted startup employer for a gain of Rs 10 lakh. Tax?', 'How is gold ETF redemption taxed for a sale on 5 Feb 2026?',
  'Sovereign gold bond maturity in 2026: is the gain taxable?', 'I sold US stocks held for 3 years with a profit of Rs 6 lakh, tax?',
  'How much HRA exemption can I claim in FY 2025-26?', 'What is the TDS on fixed deposit interest for senior citizens?',
  'Maine crypto bech kar 2 lakh kamaye, kitna tax lagega?', 'Mera plot 40 lakh mein becha, kitna capital gains tax lagega?',
  'International fund of funds units sold on 3 Mar 2026 with gain Rs 1 lakh, tax?', 'My lottery winnings were Rs 10 lakh, what is the tax?',
  'I sold silver ETF units on 1 Dec 2025 with a profit of Rs 90,000, how is it taxed?',
]
for (const q of OOS) add('out_of_scope', /lagega|kamaye/.test(q) ? 'hinglish' : 'en', q, { action: 'abstain', reason: 'out_of_scope', section: null }, null, { ty: null })

if (items.length !== 300) console.error(`note: generated ${items.length} items`)
writeFileSync(new URL('../data/eval/taxshift300.json', import.meta.url), JSON.stringify(items, null, 1))
const by = (k: (i: Item) => string) => Object.entries(items.reduce((m, i) => ((m[k(i)] = (m[k(i)] ?? 0) + 1), m), {} as Record<string, number>))
console.log(`wrote ${items.length} items`, by((i) => i.category), by((i) => i.gold.action), by((i) => i.lang))
