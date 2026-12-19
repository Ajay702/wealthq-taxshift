// The rule store. Every number the engine uses comes from one of these records, and every record says which Act and
// section it belongs to, the dates it applies to, whether it is law, and where we read it. Conflicting readings are
// kept as separate records with a shared conflictGroup instead of being resolved silently.

import type { ISODate } from './dates.ts'

export type Act = 'ITA1961' | 'ITA2025' | 'Finance Bill 2027'
export type Status = 'enacted' | 'proposed' | 'reported'

export interface Source {
  url: string
  title: string
  tier: 'primary' | 'secondary'
  quote?: string
}

export type Concept =
  | 'eq_ltcg_rate' // listed equity / equity-oriented MF, held > 12 months
  | 'eq_ltcg_exemption' // per-PAN yearly exemption on equity LTCG
  | 'eq_stcg_rate'
  | 'grandfathering' // equity bought before 1-Feb-2018
  | 'debt_specified' // debt MF bought on/after 1-Apr-2023: always slab rate
  | 'debt_ltcg' // debt MF bought before 1-Apr-2023, held long
  | 'cii' // cost inflation index for indexation
  | 'slabs_new'
  | 'slabs_old'
  | 'rebate'
  | 'rebate_on_112a'
  | 'rebate_on_special_new'
  | 'rebate_on_111a_new'
  | 'cess'
  | 'basic_exemption_adjust'
  | 'ded_80c'
  | 'std_deduction'
  | 'set_off'

export interface Rule {
  id: string
  concept: Concept
  act: Act
  /** Section number as printed in that Act. null = we could not verify the number from a source. */
  section: string | null
  effectiveFrom: ISODate
  effectiveTo: ISODate | null
  /** transfer: compare against the sale date. taxYear: windows are whole tax years. */
  dateBasis: 'transfer' | 'taxYear'
  status: Status
  params: Record<string, any>
  summary: string
  sources: Source[]
  conflictGroup?: string
  note?: string
}

const S = {
  speech2023: { url: 'https://www.indiabudget.gov.in/budget2023-24/doc/Budget_Speech.pdf', title: 'Budget speech 2023-24', tier: 'primary' },
  speech2024: { url: 'https://www.indiabudget.gov.in/budget2024-25/doc/Budget_Speech.pdf', title: 'Budget speech 2024-25 (23 Jul 2024)', tier: 'primary' },
  memo2024: { url: 'https://www.indiabudget.gov.in/budget2024-25/doc/memo.pdf', title: 'Memorandum, Finance (No. 2) Bill 2024', tier: 'primary' },
  speech2025: { url: 'https://www.indiabudget.gov.in/budget2025-26/doc/Budget_Speech.pdf', title: 'Budget speech 2025-26', tier: 'primary' },
  faqLtcg2018: { url: 'https://www.incometaxindia.gov.in/news/faq-on-ltcg.pdf', title: 'CBDT FAQs on LTCG (Finance Act 2018)', tier: 'primary' },
  newAct: { url: 'https://www.incometaxindia.gov.in/documents/d/guest/english-salient-features-of-new-income-tax-act-pdf', title: 'Salient features of the Income-tax Act 2025', tier: 'primary' },
  caclub: {
    url: 'https://www.caclubindia.com/articles/old-act-new-numbers-a-practical-concordance-between-the-incometax-act-1961-and-the-incometax-act-2025-55206.asp',
    title: 'CAclubindia: concordance, 1961 Act to 2025 Act (13 May 2026)',
    tier: 'secondary',
    quote: 'old Section 112A (LTCG on equity) becomes new Section 198',
  },
  taxconcept: { url: 'https://taxconcept.net/?p=141992', title: 'Taxconcept: section code mapper, 1961 vs 2025', tier: 'secondary' },
  taxmann156: {
    url: 'https://www.taxmann.com/post/blog/rebate-under-section-87a-section-156',
    title: 'Taxmann: rebate under section 87A / section 156 (4 Dec 2026)',
    tier: 'secondary',
    quote: 'Section 156 of the Income-tax Act 2025 corresponds to section 87A of the Income-tax Act 1961',
  },
  upstox: {
    url: 'https://upstox.com/news/personal-finance/tax/1-25-lakh-ltcg-exemption-is-use-it-or-lose-it-what-equity-investors-should-know-before-budget-2027/article-205012/',
    title: 'Upstox: the Rs 1.25 lakh LTCG exemption',
    tier: 'secondary',
    quote: 'combined per PAN across all listed shares and equity mutual funds',
  },
  kuvera: { url: 'https://kuvera.in/blog/tax-harvesting/', title: 'Kuvera: tax harvesting (pre-2024 rule)', tier: 'secondary', quote: '10% tax is applied to any long-term gain ... exceed ₹1 lakh' },
  bt2027: {
    url: 'https://www.businesstoday.in/union-budget/story/budget-2027-28-may-abolish-ltcg-tax-for-investors-and-curb-high-leverage-options-trading-report-572992-2026-12-14',
    title: 'Business Today: Budget 2027-28 may abolish LTCG tax (14 Dec 2026)',
    tier: 'secondary',
    quote: 'Budget 2027-28 may abolish LTCG tax for investors',
  },
  eyItat: {
    url: 'https://www.ey.com/en_in/technical/alerts-hub/2025/09/ahmedabad-tribunal-allows-rebate-against-short-term-capital-gains-under-new-regime',
    title: 'EY alert: Ahmedabad ITAT allows 87A rebate against STCG (new regime, before FA 2025)',
    tier: 'secondary',
  },
  bsDept: {
    url: 'https://www.business-standard.com/finance/personal-finance/hc-pulls-up-i-t-dept-for-software-taxpayers-can-now-claim-87a-tax-rebate-125012901006_1.html',
    title: 'Business Standard: department software denied 87A on STCG; Bombay HC orders claims be allowed and decided on merits',
    tier: 'secondary',
  },
  fabric: { url: 'https://huggingface.co/datasets/agenticclass/fabric', title: 'FABRIC ground truth (cites the 1961 section, as of early 2026)', tier: 'secondary' },
} satisfies Record<string, Source>

const OPEN = null
const FY = (y: number) => ({ from: `${y}-04-01`, to: `${y + 1}-03-31` })

export const RULES: Rule[] = [
  // ---- Equity LTCG rate (sale date decides) ----
  {
    id: 'R-112A-10', concept: 'eq_ltcg_rate', act: 'ITA1961', section: '112A', effectiveFrom: '2018-04-01', effectiveTo: '2024-07-22',
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.1, holdingMonths: 12 },
    summary: 'LTCG on listed equity and equity-oriented fund units (STT paid), held over 12 months: 10% above the yearly exemption.',
    sources: [S.faqLtcg2018, S.kuvera],
  },
  {
    id: 'R-112A-12.5', concept: 'eq_ltcg_rate', act: 'ITA1961', section: '112A', effectiveFrom: '2024-07-23', effectiveTo: '2026-03-31',
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.125, holdingMonths: 12 },
    summary: 'Finance (No. 2) Act 2024: 12.5% for transfers on or after 23 Jul 2024.',
    sources: [S.speech2024, S.memo2024],
  },
  {
    id: 'R-198-12.5', concept: 'eq_ltcg_rate', act: 'ITA2025', section: '198', effectiveFrom: '2026-04-01', effectiveTo: OPEN,
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.125, holdingMonths: 12 },
    summary: 'Income-tax Act 2025 carries the 12.5% equity LTCG rate into section 198 (was 112A).',
    sources: [S.caclub, S.taxconcept, S.newAct],
  },
  {
    id: 'P-B27-LTCG', concept: 'eq_ltcg_rate', act: 'Finance Bill 2027', section: null, effectiveFrom: '2027-04-01', effectiveTo: OPEN,
    dateBasis: 'transfer', status: 'reported', params: { rate: 0 },
    summary: 'Press report: Budget 2027-28 (due 1 Feb 2027) may abolish equity LTCG tax. Not law; no bill text yet.',
    sources: [S.bt2027],
  },

  // ---- Yearly equity LTCG exemption, pooled per PAN ----
  {
    id: 'R-112A-EX-1L', concept: 'eq_ltcg_exemption', act: 'ITA1961', section: '112A', effectiveFrom: '2018-04-01', effectiveTo: '2024-03-31',
    dateBasis: 'taxYear', status: 'enacted', params: { amount: 100000, pooled: 'PAN' },
    summary: 'First Rs 1,00,000 of equity LTCG in a year is not taxed.', sources: [S.faqLtcg2018, S.kuvera],
  },
  {
    id: 'R-112A-EX-1.25L', concept: 'eq_ltcg_exemption', act: 'ITA1961', section: '112A', effectiveFrom: '2024-04-01', effectiveTo: '2026-03-31',
    dateBasis: 'taxYear', status: 'enacted', params: { amount: 125000, pooled: 'PAN' },
    summary: 'Rs 1,25,000 a year, for the whole of FY 2024-25 onwards, combined across all listed shares and equity funds.',
    sources: [S.speech2024, S.upstox],
    note: 'FY 2024-25 has two rates and one exemption; the engine sets the exemption against the 12.5% gains first (taxpayer-favourable reading).',
  },
  {
    id: 'R-198-EX-1.25L', concept: 'eq_ltcg_exemption', act: 'ITA2025', section: '198', effectiveFrom: '2026-04-01', effectiveTo: OPEN,
    dateBasis: 'taxYear', status: 'enacted', params: { amount: 125000, pooled: 'PAN' },
    summary: 'Rs 1,25,000 per tax year per PAN under section 198.', sources: [S.caclub, S.upstox],
  },

  // ---- Equity STCG rate ----
  {
    id: 'R-111A-15', concept: 'eq_stcg_rate', act: 'ITA1961', section: '111A', effectiveFrom: '2008-04-01', effectiveTo: '2024-07-22',
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.15 }, summary: 'STCG on listed equity / equity funds (STT paid): 15%.', sources: [S.memo2024],
  },
  {
    id: 'R-111A-20', concept: 'eq_stcg_rate', act: 'ITA1961', section: '111A', effectiveFrom: '2024-07-23', effectiveTo: '2026-03-31',
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.2 }, summary: '20% for transfers on or after 23 Jul 2024.', sources: [S.speech2024, S.memo2024],
  },
  {
    id: 'R-196-20', concept: 'eq_stcg_rate', act: 'ITA2025', section: '196', effectiveFrom: '2026-04-01', effectiveTo: OPEN,
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.2 }, summary: 'Section 196 (was 111A): 20%.', sources: [S.caclub, S.taxconcept],
  },

  // ---- Grandfathering of equity bought before 1-Feb-2018 ----
  {
    id: 'R-112A-GF', concept: 'grandfathering', act: 'ITA1961', section: '112A', effectiveFrom: '2018-04-01', effectiveTo: '2026-03-31',
    dateBasis: 'transfer', status: 'enacted', params: { boughtBefore: '2018-02-01', fmvDate: '2018-01-31' },
    summary: 'Cost = higher of actual cost and the lower of (FMV on 31 Jan 2018, sale value).', sources: [S.faqLtcg2018],
  },
  {
    id: 'R-198-GF', concept: 'grandfathering', act: 'ITA2025', section: '198', effectiveFrom: '2026-04-01', effectiveTo: OPEN,
    dateBasis: 'transfer', status: 'enacted', params: { boughtBefore: '2018-02-01', fmvDate: '2018-01-31' },
    summary: 'Same grandfathering formula, carried into the 2025 Act.', sources: [S.newAct, S.caclub],
    note: 'Sub-section number inside s.198 not verified; the section is.',
  },

  // ---- Debt funds ----
  {
    id: 'R-50AA', concept: 'debt_specified', act: 'ITA1961', section: '50AA', effectiveFrom: '2023-04-01', effectiveTo: '2026-03-31',
    dateBasis: 'transfer', status: 'enacted', params: { boughtFrom: '2023-04-01' },
    summary: 'Debt fund units bought on/after 1 Apr 2023: every gain is short-term, taxed at slab rates, no indexation.',
    sources: [S.speech2023, S.fabric],
  },
  {
    id: 'R-2025-50AA', concept: 'debt_specified', act: 'ITA2025', section: null, effectiveFrom: '2026-04-01', effectiveTo: OPEN,
    dateBasis: 'transfer', status: 'enacted', params: { boughtFrom: '2023-04-01' },
    summary: 'The 50AA treatment continues in the 2025 Act, but we found no source for its new section number.',
    sources: [S.newAct], note: 'Section number unverified: TaxShift will not cite a number it cannot source.',
  },
  {
    id: 'R-112-20-IDX', concept: 'debt_ltcg', act: 'ITA1961', section: '112', effectiveFrom: '2017-04-01', effectiveTo: '2024-07-22',
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.2, indexation: true, holdingMonths: 36 },
    summary: 'Debt fund units bought before 1 Apr 2023, held over 36 months: 20% after indexation.', sources: [S.memo2024],
  },
  {
    id: 'R-112-12.5', concept: 'debt_ltcg', act: 'ITA1961', section: '112', effectiveFrom: '2024-07-23', effectiveTo: '2026-03-31',
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.125, indexation: false, holdingMonths: 24 },
    summary: 'From 23 Jul 2024: 12.5% without indexation; long-term after 24 months.', sources: [S.speech2024, S.memo2024],
  },
  {
    id: 'R-197-12.5', concept: 'debt_ltcg', act: 'ITA2025', section: '197', effectiveFrom: '2026-04-01', effectiveTo: OPEN,
    dateBasis: 'transfer', status: 'enacted', params: { rate: 0.125, indexation: false, holdingMonths: 24 },
    summary: 'Section 197 (was 112): 12.5%, no indexation.', sources: [S.taxconcept],
    note: 'Single secondary source for the number 197.',
  },
  {
    id: 'R-CII', concept: 'cii', act: 'ITA1961', section: '48', effectiveFrom: '2001-04-01', effectiveTo: '2026-03-31',
    dateBasis: 'transfer', status: 'enacted',
    params: { table: { 2015: 254, 2016: 264, 2017: 272, 2018: 280, 2019: 289, 2020: 301, 2021: 317, 2022: 331, 2023: 348, 2024: 363, 2025: 376 } },
    summary: 'Cost inflation index (CBDT notifications), keyed by the year the FY starts.', sources: [S.memo2024],
  },

  // ---- Slabs ----
  {
    id: 'R-115BAC-FY24', concept: 'slabs_new', act: 'ITA1961', section: '115BAC', ...win(FY(2023)), dateBasis: 'taxYear', status: 'enacted',
    params: { slabs: [[300000, 0], [600000, 0.05], [900000, 0.1], [1200000, 0.15], [1500000, 0.2], [null, 0.3]], basicExemption: 300000 },
    summary: 'New regime FY 2023-24.', sources: [S.speech2023],
  },
  {
    id: 'R-115BAC-FY25', concept: 'slabs_new', act: 'ITA1961', section: '115BAC', ...win(FY(2024)), dateBasis: 'taxYear', status: 'enacted',
    params: { slabs: [[300000, 0], [700000, 0.05], [1000000, 0.1], [1200000, 0.15], [1500000, 0.2], [null, 0.3]], basicExemption: 300000 },
    summary: 'New regime FY 2024-25 (Budget July 2024).', sources: [S.speech2024],
  },
  {
    id: 'R-115BAC-FY26', concept: 'slabs_new', act: 'ITA1961', section: '115BAC', ...win(FY(2025)), dateBasis: 'taxYear', status: 'enacted',
    params: { slabs: [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [null, 0.3]], basicExemption: 400000 },
    summary: 'New regime FY 2025-26 (Budget 2025).', sources: [S.speech2025],
  },
  {
    id: 'R-202-TY27', concept: 'slabs_new', act: 'ITA2025', section: '202', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { slabs: [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [null, 0.3]], basicExemption: 400000 },
    summary: 'New regime under section 202 (was 115BAC), same slabs.', sources: [S.taxconcept, S.taxmann156],
  },
  {
    id: 'R-OLD-SLABS', concept: 'slabs_old', act: 'ITA1961', section: 'First Schedule', effectiveFrom: '2020-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { slabs: [[250000, 0], [500000, 0.05], [1000000, 0.2], [null, 0.3]], basicExemption: 250000 },
    summary: 'Old regime, individuals under 60.', sources: [S.speech2025],
  },
  {
    id: 'R-2025-OLD-SLABS', concept: 'slabs_old', act: 'ITA2025', section: null, effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { slabs: [[250000, 0], [500000, 0.05], [1000000, 0.2], [null, 0.3]], basicExemption: 250000 },
    summary: 'Old-regime rates under the 2025 Act; we found no source for where they are numbered.', sources: [S.newAct],
  },

  // ---- Rebate (87A, later 156) ----
  {
    id: 'R-87A-NEW-7L', concept: 'rebate', act: 'ITA1961', section: '87A', effectiveFrom: '2023-04-01', effectiveTo: '2025-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { regime: 'new', limit: 700000, cap: 25000, marginalRelief: true }, summary: 'New regime: income up to Rs 7 lakh, rebate up to Rs 25,000.', sources: [S.speech2023],
  },
  {
    id: 'R-87A-NEW-12L', concept: 'rebate', act: 'ITA1961', section: '87A', ...win(FY(2025)), dateBasis: 'taxYear', status: 'enacted',
    params: { regime: 'new', limit: 1200000, cap: 60000, marginalRelief: true }, summary: 'New regime FY 2025-26: income up to Rs 12 lakh, rebate up to Rs 60,000.', sources: [S.speech2025],
  },
  {
    id: 'R-87A-OLD', concept: 'rebate', act: 'ITA1961', section: '87A', effectiveFrom: '2019-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { regime: 'old', limit: 500000, cap: 12500, marginalRelief: false }, summary: 'Old regime: income up to Rs 5 lakh, rebate up to Rs 12,500.', sources: [S.speech2025],
  },
  {
    id: 'R-156-NEW', concept: 'rebate', act: 'ITA2025', section: '156', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { regime: 'new', limit: 1200000, cap: 60000, marginalRelief: true }, summary: 'Rebate moves to section 156.', sources: [S.taxmann156], conflictGroup: 'rebate-section',
  },
  {
    id: 'R-155-156-NEW', concept: 'rebate', act: 'ITA2025', section: '155/156', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { regime: 'new', limit: 1200000, cap: 60000, marginalRelief: true },
    summary: 'A mapping tool lists old 87/87A against "Section 155/156" without saying which is which.', sources: [S.taxconcept], conflictGroup: 'rebate-section',
  },
  {
    id: 'R-156-OLD', concept: 'rebate', act: 'ITA2025', section: '156', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { regime: 'old', limit: 500000, cap: 12500, marginalRelief: false }, summary: 'Old regime rebate under section 156.', sources: [S.taxmann156],
  },
  {
    id: 'R-112A-6', concept: 'rebate_on_112a', act: 'ITA1961', section: '112A', effectiveFrom: '2018-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: false }, summary: 'No 87A rebate against tax on equity LTCG.', sources: [S.faqLtcg2018],
  },
  {
    id: 'R-156-198', concept: 'rebate_on_112a', act: 'ITA2025', section: '156', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: false }, summary: 'No rebate under section 156 against tax on LTCG under section 198.', sources: [S.taxmann156],
  },
  {
    id: 'R-87A-SPECIAL-FY26', concept: 'rebate_on_special_new', act: 'ITA1961', section: '87A', ...win(FY(2025)), dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: false }, summary: 'Finance Act 2025: new-regime rebate cannot be set against tax at special rates (111A, 112, 112A).', sources: [S.speech2025, S.taxmann156],
  },
  {
    id: 'R-156-SPECIAL', concept: 'rebate_on_special_new', act: 'ITA2025', section: '156', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: false }, summary: 'Same exclusion under section 156(3).', sources: [S.taxmann156],
  },
  {
    id: 'C-87A-111A-ALLOWED', concept: 'rebate_on_111a_new', act: 'ITA1961', section: '87A', effectiveFrom: '2023-04-01', effectiveTo: '2025-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: true }, summary: 'Tribunals (Ahmedabad, Jaipur) allowed the new-regime rebate against 111A STCG for AY 2024-25.', sources: [S.eyItat],
    conflictGroup: 'rebate-111a-new',
  },
  {
    id: 'C-87A-111A-DENIED', concept: 'rebate_on_111a_new', act: 'ITA1961', section: '87A', effectiveFrom: '2023-04-01', effectiveTo: '2025-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: false }, summary: 'The department\'s utility and NFAC denied it; the Bombay HC let claims be filed but did not decide the merits.',
    sources: [S.bsDept], conflictGroup: 'rebate-111a-new',
  },

  // ---- Others the engine uses or answers lookups about ----
  {
    id: 'R-CESS', concept: 'cess', act: 'ITA1961', section: 'Finance Act (cess)', effectiveFrom: '2018-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { rate: 0.04 }, summary: 'Health and education cess: 4% of tax.', sources: [S.faqLtcg2018],
  },
  {
    id: 'R-CESS-26', concept: 'cess', act: 'ITA2025', section: 'Finance Act 2026 (cess)', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { rate: 0.04 }, summary: 'Cess stays at 4% (levied by the yearly Finance Act, not the 2025 Act).', sources: [S.newAct],
  },
  {
    id: 'R-BEL-ADJ', concept: 'basic_exemption_adjust', act: 'ITA1961', section: '111A / 112A', effectiveFrom: '2018-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: true }, summary: 'Residents whose other income is below the basic exemption may set the shortfall against special-rate gains.', sources: [S.faqLtcg2018],
  },
  {
    id: 'R-BEL-ADJ-25', concept: 'basic_exemption_adjust', act: 'ITA2025', section: '196 / 198', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { allowed: true }, summary: 'Same shortfall adjustment, carried into sections 196 and 198.', sources: [S.newAct],
  },
  {
    id: 'R-80C', concept: 'ded_80c', act: 'ITA1961', section: '80C', effectiveFrom: '2014-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { cap: 150000, regimes: ['old'] }, summary: 'Up to Rs 1,50,000 a year, old regime only.', sources: [S.speech2025, S.fabric],
  },
  {
    id: 'R-123', concept: 'ded_80c', act: 'ITA2025', section: '123', effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { cap: 150000, regimes: ['old'] }, summary: 'Section 123 (was 80C), same Rs 1,50,000 cap.', sources: [S.taxconcept],
  },
  {
    id: 'R-16IA-50K', concept: 'std_deduction', act: 'ITA1961', section: '16(ia)', ...win(FY(2023)), dateBasis: 'taxYear', status: 'enacted',
    params: { new: 50000, old: 50000 }, summary: 'Standard deduction Rs 50,000.', sources: [S.speech2023],
  },
  {
    id: 'R-16IA-75K', concept: 'std_deduction', act: 'ITA1961', section: '16(ia)', effectiveFrom: '2024-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { new: 75000, old: 50000 }, summary: 'New regime standard deduction Rs 75,000 from FY 2024-25.', sources: [S.speech2024],
  },
  {
    id: 'R-2025-SD', concept: 'std_deduction', act: 'ITA2025', section: null, effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { new: 75000, old: 50000 }, summary: 'Same amounts; new section number not verified.', sources: [S.newAct],
  },
  {
    id: 'R-70-74', concept: 'set_off', act: 'ITA1961', section: '70 / 74', effectiveFrom: '2005-04-01', effectiveTo: '2026-03-31', dateBasis: 'taxYear', status: 'enacted',
    params: { stclAgainst: ['stcg', 'ltcg'], ltclAgainst: ['ltcg'], carryYears: 8 },
    summary: 'Short-term losses offset any capital gain; long-term losses only long-term gains; carry forward 8 years.', sources: [S.fabric],
  },
  {
    id: 'R-2025-SETOFF', concept: 'set_off', act: 'ITA2025', section: null, effectiveFrom: '2026-04-01', effectiveTo: OPEN, dateBasis: 'taxYear', status: 'enacted',
    params: { stclAgainst: ['stcg', 'ltcg'], ltclAgainst: ['ltcg'], carryYears: 8 }, summary: 'Same set-off rules; new section numbers not verified.', sources: [S.newAct],
  },
]

function win(r: { from: string; to: string }) {
  return { effectiveFrom: r.from, effectiveTo: r.to }
}

export const ruleById = (id: string) => RULES.find((r) => r.id === id)

/** Every record for a concept whose window covers the date, any status. */
export function rulesAt(concept: Concept, date: string, rules: Rule[] = RULES): Rule[] {
  return rules.filter((r) => r.concept === concept && r.effectiveFrom <= date && (r.effectiveTo === null || date <= r.effectiveTo))
}

export const enacted = (rs: Rule[]) => rs.filter((r) => r.status === 'enacted')
export const pending = (rs: Rule[]) => rs.filter((r) => r.status !== 'enacted')
