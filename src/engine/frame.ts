// Turns a free-text question (English or Hinglish) into a frame: what is being asked, which dates, which amounts,
// and which investor facts were stated. Deterministic regex extraction, so it runs offline and is testable; the
// frame says what it inferred so the UI can show it.

import { daysInMonth, exact, iso, isValid, parts, type DateRange, type ISODate } from './dates.ts'
import type { Facts } from './calc.ts'

export type Intent = 'sale_tax' | 'rate_lookup' | 'section_lookup' | 'out_of_scope' | 'unknown'
export type Topic = 'eq_ltcg' | 'eq_stcg' | 'eq_ltcg_exemption' | 'rebate' | 'rebate_111a' | 'debt' | '80c' | 'slabs' | 'std_deduction' | 'set_off'

export interface Frame {
  intent: Intent
  topic?: Topic
  assetClass?: 'equity' | 'debt'
  schemeHint?: string
  saleDate?: DateRange
  buyDate?: DateRange
  /** "for FY 2024-25", "AY 2025-26", "tax year 2026-27": the start year of the tax year named in the text */
  taxYear?: number
  units?: number | 'all'
  salePrice?: number
  saleValue?: number
  buyPrice?: number
  buyValue?: number
  gain?: number
  holdingMonths?: number
  holdingExact?: boolean
  regimeAsked?: boolean
  facts: Facts
  outOfScope?: string
  lang: 'en' | 'hinglish'
  inferred: string[]
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
}
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'

const HINGLISH = /\b(maine|mera|meri|mere|kitna|kitni|lagega|lagegi|hoga|hogi|becha|beche|bech|bechi|kharida|kharide|kharidi|hai|tha|thi|mein|aur|nahi|kya|kaunsa|kaun sa|saal|pichhle|pichle|munafa|faayda|fayda|kamai|chhoot|diye|liya|liye)\b/i

const BUY_KW = /\b(bought|buy|purchased|purchase|invested|invest|acquired|started|start|sip (?:since|from)|since|kharida|kharide|kharidi|kharidne|liya|liye|lagaya|lagaye|allotted)\b/gi
const SELL_KW = /\b(sold|sell|selling|sale|redeem|redeemed|redemption|redeeming|exit|exited|withdraw|withdrew|switched|becha|beche|bech|bechi|bechna|bechunga|bechu|nikala|nikale|nikalunga)\b/gi

const BUY_T = new RegExp(BUY_KW.source, 'i')
const SELL_T = new RegExp(SELL_KW.source, 'i')

const yr = (s: string) => {
  const n = Number(s.replace("'", ''))
  return s.replace("'", '').length === 2 ? 2000 + n : n
}

interface DateHit extends DateRange { index: number; end: number }

/** All date mentions with their positions. `asOf` resolves relative phrases ("last March"). */
export function findDates(text: string, asOf: ISODate): DateHit[] {
  const t = text.toLowerCase()
  const hits: DateHit[] = []
  const taken: [number, number][] = []
  const free = (a: number, b: number) => !taken.some(([x, y]) => a < y && b > x)
  const push = (h: DateHit) => {
    if (free(h.index, h.end)) { hits.push(h); taken.push([h.index, h.end]) }
  }
  // mask tax-year phrases ("FY 2024-25") so they are not read as dates
  for (const m of t.matchAll(/\b(fy|ay|ty|financial year|assessment year|tax year|previous year)\s*'?(\d{4})\s*[-–/]\s*(\d{2,4})\b/g)) taken.push([m.index!, m.index! + m[0].length])
  const rules: [RegExp, (m: RegExpMatchArray) => DateRange | null][] = [
    [/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => day(+m[1], +m[2], +m[3], m[0])],
    [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]*(?:of\\s+)?${MON}[\\s,'-]*('?\\d{2,4})\\b`, 'g'), (m) => day(yr(m[3]), MONTHS[m[2]], +m[1], m[0])],
    [new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'g'), (m) => day(+m[3], MONTHS[m[1]], +m[2], m[0])],
    [/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g, (m) => day(yr(m[3]), +m[2], +m[1], m[0])], // Indian DD/MM/YYYY
    [new RegExp(`\\b(last|pichhle|pichle|previous)\\s+${MON}\\b`, 'g'), (m) => relMonth(MONTHS[m[2]], asOf, -1, m[0])],
    [new RegExp(`\\b(this|is|next|agle|agli)\\s+${MON}\\b`, 'g'), (m) => relMonth(MONTHS[m[2]], asOf, m[1] === 'next' || m[1].startsWith('ag') ? 1 : 0, m[0])],
    [new RegExp(`\\b${MON}[\\s,'-]*(\\d{4})\\b`, 'g'), (m) => month(+m[2], MONTHS[m[1]], m[0])],
    [/\b(?:in|since|from|year|saal|mein|of)\s+(20\d{2}|19\d{2})\b|\b(20\d{2}|19\d{2})\s+(?:mein|me|se)\b/g, (m) => year(+(m[1] ?? m[2]), m[0])],
    [/\b(last|pichhle|pichle)\s+(?:year|saal)\b/g, (m) => year(parts(asOf)[0] - 1, m[0])],
  ]
  for (const [re, fn] of rules)
    for (const m of t.matchAll(re)) {
      const r = fn(m)
      if (r) push({ ...r, index: m.index!, end: m.index! + m[0].length })
    }
  return hits.sort((a, b) => a.index - b.index)
}

function day(y: number, m: number, d: number, text: string): DateRange | null {
  return m && isValid(y, m, d) ? exact(iso(y, m, d), text) : null
}
function month(y: number, m: number, text: string): DateRange | null {
  return m && y > 1990 && y < 2100 ? { from: iso(y, m, 1), to: iso(y, m, daysInMonth(y, m)), granularity: 'month', text } : null
}
function year(y: number, text: string): DateRange {
  return { from: iso(y, 1, 1), to: iso(y, 12, 31), granularity: 'year', text }
}
/** dir -1: the most recent such month strictly before asOf's month; 0: this year's; 1: the next one after asOf. */
function relMonth(m: number, asOf: ISODate, dir: number, text: string): DateRange | null {
  const [y, am] = parts(asOf)
  let yy = y
  if (dir < 0) yy = m < am ? y : y - 1
  if (dir > 0) yy = m > am ? y : y + 1
  return month(yy, m, text)
}

interface MoneyHit { value: number; index: number; end: number; perUnit: boolean; text: string }

/** Rupee amounts: "Rs 2,00,000", "₹1.5 lakh", "2L", "50k", "1.2 crore". Bare numbers count only with a currency mark. */
export function findMoney(text: string): MoneyHit[] {
  const out: MoneyHit[] = []
  const re = /(₹|rs\.?|inr|rupees?)?\s*(\d+(?:,\d{2,3})*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lac|l|k|thousand|hazaar|hazar)?(?![\w%])(\s*(?:per unit|\/unit|a unit|each))?(\s*rupees?)?/gi
  for (const m of text.matchAll(re)) {
    const cur = m[1] || m[5]
    const unit = (m[3] ?? '').toLowerCase()
    // bare numbers count only with a currency mark, a lakh/k unit, or Indian comma grouping ("80,000")
    if (!cur && !unit && !/,\d{3}$/.test(m[2])) continue
    if (/^\s*units?\b/i.test(text.slice(m.index! + m[0].length))) continue
    // a bare grouped number followed by a scheme name and "units" is a unit count: "1,500 Nifty index fund units"
    if (!cur && !unit && /^\s+(?:[a-z&-]+\s+){1,4}units?\b/i.test(text.slice(m.index! + m[0].length))) continue
    let v = Number(m[2].replace(/,/g, ''))
    if (/^cr/.test(unit)) v *= 1e7
    else if (/^(lakh|lac|l$)/.test(unit)) v *= 1e5
    else if (unit === 'k' || /^(thousand|haza)/.test(unit)) v *= 1e3
    const lead = m[0].length - m[0].trimStart().length
    out.push({ value: Math.round(v * 100) / 100, index: m.index! + lead, end: m.index! + m[0].length, perUnit: !!m[4], text: m[0].trim() })
  }
  return out
}

const near = (t: string, i: number, re: RegExp, before = 45, after = 25) => {
  const w = t.slice(Math.max(0, i - before), i + after)
  return re.test(w)
}

/** Clause boundaries: sentence punctuation, ", ", and joining words (English and Hinglish). */
function clauseOf(t: string, i: number): [number, number] {
  const re = /[.;!?](?:\s|$)|,\s(?!\d{4}\b)|\s(?:and|aur|but|lekin|then|phir|while|jabki)\s/g
  let a = 0
  let b = t.length
  for (const m of t.matchAll(re)) {
    const e = m.index! + m[0].length
    if (e <= i) a = e
    else if (m.index! >= i) { b = m.index!; break }
  }
  return [a, b]
}

/** Nearest keyword inside the same clause; falls back to the whole text. Hinglish is verb-final, so a keyword
 *  after the value binds as tightly as one before it. */
function nearest(t: string, h: { index: number; end: number }, classes: [RegExp, string][], hinglish: boolean, wholeText = true): string | null {
  const scan = (a: number, b: number) => {
    let best: { d: number; r: string } | null = null
    for (const [re, r] of classes) {
      const g = new RegExp(re.source, 'gi')
      for (const m of t.slice(a, b).matchAll(g)) {
        const i = a + m.index!
        const before = i < h.index
        const d = before ? h.index - (i + m[0].length) : (i - h.end) * (hinglish ? 0.8 : 2.5)
        if (!best || d < best.d) best = { d, r }
      }
    }
    return best?.r ?? null
  }
  const [a, b] = clauseOf(t, h.index)
  return scan(a, b) ?? (wholeText ? scan(0, t.length) : null)
}

function role(t: string, h: { index: number; end: number }, hinglish: boolean): 'buy' | 'sell' | null {
  return nearest(t, h, [[BUY_KW, 'buy'], [SELL_KW, 'sell']], hinglish) as 'buy' | 'sell' | null
}

export function extractFrame(question: string, asOf: ISODate): Frame {
  const t = question.toLowerCase().replace(/\s+/g, ' ')
  const inferred: string[] = []
  const facts: Facts = {}
  const lang = HINGLISH.test(t) ? 'hinglish' : 'en'
  const f: Frame = { intent: 'unknown', facts, lang, inferred }

  // ---- scope ----
  const oos: [RegExp, string][] = [
    [/\b(crypto|bitcoin|ethereum|vda|virtual digital)/, 'crypto (section 115BBH) is not in the rule store'],
    [/\b(gold|sgb|sovereign gold|silver)\b/, 'gold and silver products are not in the rule store'],
    [/\b(house|flat|property|land|plot|real estate|apartment|ghar|makaan)\b/, 'property gains (indexation, section 54) are not in the rule store'],
    [/\b(nri|non[- ]resident)\b/, 'non-resident rules and TDS are not in the rule store'],
    [/\b(f&o|futures|options trading|intraday|derivative)/, 'F&O and intraday are business income, not capital gains'],
    [/\b(international fund|us stocks?|foreign (?:shares|stocks|fund)|nasdaq|global fund|fund of funds?|fof)\b/, 'foreign and fund-of-fund units are not in the rule store'],
    [/\b(unlisted|esops?|rsus?|pre-ipo)\b/, 'unlisted shares and ESOPs are not in the rule store'],
    [/\b(hra|80d|80g|80e|tds|advance tax|gift|agricultur|presumptive|44ada|surcharge|game show|lottery)\b/, 'this topic is outside the capital-gains rule store'],
  ]
  for (const [re, why] of oos) if (re.test(t)) { f.outOfScope = why; break }

  // ---- asset class / scheme ----
  if (/\b(debt|liquid|gilt|corporate bond|banking (?:and|&) psu|overnight|money market|target maturity|bond fund)\b/.test(t)) f.assetClass = 'debt'
  else if (/\b(equity|shares?|stocks?|index fund|nifty|sensex|elss|flexi ?cap|large ?cap|mid ?cap|small ?cap|etf|equity fund|mutual fund units|mf units|niftybees)\b/.test(t)) f.assetClass = 'equity'
  const scheme = t.match(/\b(nifty ?50|nifty next 50|nifty|sensex|flexi ?cap|elss|liquid|corporate bond|midcap|mid ?cap|small ?cap)\b/)
  if (scheme) f.schemeHint = scheme[1].replace(/\s/g, '')

  // ---- tax year named explicitly ----
  const ty = t.match(/\b(fy|ay|ty|financial year|assessment year|tax year|previous year)\s*'?(\d{4})\s*[-–/]\s*(\d{2,4})\b/)
  if (ty) {
    const start = Number(ty[2])
    f.taxYear = ty[1] === 'ay' || ty[1] === 'assessment year' ? start - 1 : start
    if (ty[1] === 'ay' || ty[1] === 'assessment year') inferred.push(`AY ${ty[2]} means the tax year starting ${start - 1}`)
  }

  // ---- dates: assign buy / sell by nearest verb ----
  const dates = findDates(t, asOf)
  const hing = lang === 'hinglish'
  for (const h of dates) {
    const r = role(t, h, hing)
    const { index: _i, end: _e, ...range } = h
    if (r === 'buy' && !f.buyDate) f.buyDate = range
    else if (r === 'sell' && !f.saleDate) f.saleDate = range
    else if (!r && !f.saleDate && SELL_T.test(t)) f.saleDate = range
    // two dates, same nearest verb: the other date fills the open role (order fixed below)
    else if (r === 'sell' && f.saleDate && !f.buyDate && BUY_T.test(t)) f.buyDate = range
    else if (r === 'buy' && f.buyDate && !f.saleDate && SELL_T.test(t)) f.saleDate = range
  }
  if (!f.saleDate && dates.length >= 2 && SELL_T.test(t)) {
    const other = dates.find((d) => d.text !== f.buyDate?.text)
    if (other) { const { index: _i, end: _e, ...range } = other; f.saleDate = range }
  }
  // chronological sanity: a purchase cannot come after the sale
  if (f.buyDate && f.saleDate && f.buyDate.from > f.saleDate.to) [f.buyDate, f.saleDate] = [f.saleDate, f.buyDate]
  if (f.saleDate && f.saleDate.granularity !== 'day') inferred.push(`sale date known only to the ${f.saleDate.granularity}: "${f.saleDate.text}"`)

  // ---- holding period stated ----
  const hp = t.match(/\b(?:after|held(?: it)?(?: for)?|holding(?: period)?(?: of| for)?|for|rakhne ke baad|rakha)\s*(?:about |around |nearly |just )?(\d+(?:\.\d+)?)\s*(months?|mahine|mahino|years?|yrs?|saal)\b/)
  const hp2 = t.match(/\b(\d+(?:\.\d+)?)\s*(mahine|mahino|saal|months?|years?)\s*(?:baad|tak|rakhne|rakha|hold)/)
  if (!hp && hp2) {
    f.holdingMonths = /^(month|mahin)/.test(hp2[2]) ? Number(hp2[1]) : Number(hp2[1]) * 12
    f.holdingExact = true
  }
  if (hp) {
    const n = Number(hp[1])
    f.holdingMonths = /^(month|mahin)/.test(hp[2]) ? n : n * 12
    f.holdingExact = !/(about|around|nearly|just)/.test(hp[0])
  }

  // ---- units ----
  // "1,500 units", "1,500 Nifty index fund units": skip numbers that are part of a scheme name (Nifty 50) or money
  for (const u of t.matchAll(/(\d[\d,]*(?:\.\d+)?)\s+(?:[a-z&-]+\s+){0,4}units\b|(\d[\d,]*(?:\.\d+)?)\s*units\b/g)) {
    const before = t.slice(Math.max(0, u.index! - 10), u.index!)
    if (/(nifty|sensex|next|midcap|smallcap|bse|top|rs\.?|inr|₹)\s*$/.test(before)) continue
    f.units = Number((u[1] ?? u[2]).replace(/,/g, ''))
    break
  }
  if (/\b(all (?:my |the |of my )?(?:units|holdings?|of it)|entire (?:holding|investment)|everything|saare units|sab units|poore units|pura|poora|sab bech|all units)\b/.test(t)) f.units = 'all'

  // ---- money: role by the nearest keyword in the same clause ----
  const MONEY_ROLES: [RegExp, string][] = [
    [/\b(salary|income|earn|earns|earning|earnings|ctc|kamata|kamati|kamai|package)\b/, 'income'],
    [/\b(already|so far|earlier this year|pehle hi|booked|realised|realized)\b/, 'sofar'],
    [/\b(profit|gain|gains|munafa|faayda|fayda|ltcg|stcg)\b/, 'gain'],
    [/\b(invested|bought|purchased|cost|kharida|kharide|kharidi|lagaye|lagaya|paid|buy|purchase)\b/, 'buy'],
    [/\b(sold|sale|redeemed|received|got|becha|beche|bech|bechi|mile|mila|sell|redemption)\b/, 'sell'],
  ]
  for (const m of findMoney(t)) {
    const [ca, cb] = clauseOf(t, m.index)
    const clause = t.slice(ca, cb)
    const r = /\b(already|so far|earlier this year|pehle hi|booked)\b/.test(clause) ? 'sofar' : nearest(t, m, MONEY_ROLES, hing, false)
    const perUnit = m.perUnit || near(t, m.index, /\b(nav|per unit|price)\b/, 22, 12)
    if (r === 'income') facts.otherIncome = m.value
    else if (r === 'sofar') facts.ltcgSoFar = m.value
    else if (r === 'gain') f.gain = m.value
    else if (perUnit) {
      if (r === 'buy') f.buyPrice = m.value
      else f.salePrice = m.value
    } else if (r === 'buy') f.buyValue = m.value
    else if (r === 'sell') f.saleValue = m.value
  }
  if (/\b(no other (?:capital |equity )?(?:gains?|ltcg|profits?|sales?)|nothing else (?:sold|this year)|first sale this year|only sale this year|koi aur (?:gain|profit|munafa|sale) nahi|aur koi (?:gain|profit) nahi)\b/.test(t)) {
    facts.ltcgSoFar = 0
    inferred.push('no other gains booked this year')
  }
  if (/\b(new (?:tax )?regime|naya regime|nayi regime|naye regime|default regime|115bac)\b/.test(t)) facts.regime = 'new'
  if (/\b(old (?:tax )?regime|purana regime|purani regime|purane regime)\b/.test(t)) facts.regime = 'old'
  if (/\bno other income\b|\bkoi aur income nahi\b|\bkoi income nahi\b/.test(t)) facts.otherIncome = 0
  if (/\bnon[- ]resident|nri\b/.test(t)) facts.resident = false

  // ---- intent ----
  const saleVerb = SELL_T.test(t)
  const sectionQ = /\b(which section|what section|section number|kaunsa section|kaun sa section|kis section|under which (?:section|provision)|which provision)\b/.test(t)
  const topic = topicOf(t)
  f.topic = topic
  if (f.outOfScope) f.intent = 'out_of_scope'
  else if (sectionQ && topic) f.intent = 'section_lookup'
  else if (topic && f.gain === undefined && f.saleValue === undefined && f.units === undefined && /\b(tax rate|what rate|which rate|kya rate|kitna rate|rate (?:is|on|for|lagega))\b/.test(t)) f.intent = 'rate_lookup'
  else if ((saleVerb || f.gain !== undefined) && (f.assetClass || f.schemeHint || f.gain !== undefined) && /\b(tax|taxed|lagega|lagegi|liability|owe|pay|bharna)\b/.test(t)) f.intent = 'sale_tax'
  else if (topic) f.intent = 'rate_lookup'
  return f
}

function topicOf(t: string): Topic | undefined {
  if (/\b(87a|rebate|156|chhoot)\b/.test(t)) return /\b(stcg|short[- ]term|111a)\b/.test(t) ? 'rebate_111a' : 'rebate'
  if (/\b(set[- ]?off|carry forward|carried forward)\b/.test(t)) return 'set_off'
  if (/\b(80c|section 123|elss deduction|tax[- ]saving deduction)\b/.test(t)) return '80c'
  if (/\bstandard deduction\b/.test(t)) return 'std_deduction'
  if (/\b(slabs?|slab rates?)\b/.test(t)) return 'slabs'
  if (/\b(debt (?:mutual )?funds?|50aa|liquid funds?|gilt)\b/.test(t)) return 'debt'
  if (/\b(exemption|exempt|1\.25 lakh|1,25,000|one lakh)\b/.test(t) && /\b(ltcg|long[- ]term|equity)\b/.test(t)) return 'eq_ltcg_exemption'
  if (/\b(stcg|short[- ]term|111a|196)\b/.test(t)) return 'eq_stcg'
  if (/\b(ltcg|long[- ]term|112a|198|capital gains?)\b/.test(t)) return 'eq_ltcg'
  return undefined
}
