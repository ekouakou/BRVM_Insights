import { describe, expect, it } from 'vitest'
import type { AccountHistory, AccountSection } from './accountLines'
import { STUDY_GUIDES } from './companyGuides'
import { annualGrowth, hasIndicator, studyCompany, studyCounts, type StudySources } from './companyStudy'
import type { AssignedTag } from './useCompanyTags'

const YEARS = [2023, 2024, 2025]
const history = (lines: Record<string, number[]>, section: AccountSection = 'resultat'): AccountHistory => ({
  periods: YEARS.map((y) => `${y}-12-31`),
  reports: [],
  lines: Object.entries(lines).map(([label, values], i) => ({
    id: i + 1,
    label,
    section,
    value_kind: 'montant' as const,
    sort_order: i,
    values: values.map((value, k) => ({ period_end_date: `${YEARS[YEARS.length - values.length + k]}-12-31`, value, source: 'rapport' as const, source_report_id: null })),
  })),
})
const tags = (...codes: string[]) => codes.map((code, id) => ({ tag: { id, code, label: code, family: 'profil' }, link: { note: null } })) as unknown as AssignedTag[]
const market = (per: number | null, yieldPercent: number | null, percentile = 10): Partial<StudySources> => ({
  valuation: { rows: [{ company_id: 1, per, yield_percent: yieldPercent, per_history: per === null ? null : { percentile, median: 9, min: 1, max: 20, sessions: 400 }, yield_history: null, sector_per: 10 }] } as unknown as StudySources['valuation'],
  keyFigures: [{ company_id: 1, market_cap: 1000, close_price: 10, per, yield_percent: yieldPercent, sector_per: 10 }] as unknown as StudySources['keyFigures'],
})
const study = (sources: Partial<StudySources>, ...codes: string[]) => studyCompany({ company: { company_id: 1, symbol: 'AAA' } as never, ...sources }, tags(...codes), '2026-12-30')
const reading = (s: ReturnType<typeof study>, id: string) => s.readings.find((r) => r.id === id)!
const status = (s: ReturnType<typeof study>, id: string, code: string) => reading(s, id).guides.find((g) => g.code === code)?.verdict?.status

it('chaque indicateur des guides a sa règle de lecture', () => {
  const wanted = Object.values(STUDY_GUIDES).flatMap((g) => g.indicators.map((i) => i.glossaryId))
  expect(wanted.filter((id) => !id || !hasIndicator(id))).toEqual([])
})

it('sans aucune donnée : tout est dit manquant, rien ne casse', () => {
  const empty = study({}, ...Object.keys(STUDY_GUIDES))
  expect(empty.accounts).toBeNull()
  expect(empty.readings.filter((r) => r.value !== null).map((r) => r.id).sort()).toEqual(['frais', 'obligation-etat'])
  expect(empty.readings.every((r) => r.value !== null || r.missing)).toBe(true)
})

describe('le même chiffre se lit selon le type de société', () => {
  it('un PER au plus bas : bonne nouvelle pour une défensive, prudence pour une cyclique', () => {
    const s = study(market(6, 8), 'cyclique', 'defensive')
    expect(s.readings.filter((r) => r.id === 'per')).toHaveLength(1)
    expect([status(s, 'per', 'cyclique'), status(s, 'per', 'defensive')]).toEqual(['vigilance', 'bon'])
  })
  it('cours / actif net d’une banque : jugé d’après son ROE', () => {
    const bank = (net: number) => study({ ...market(10, 5), accounts: history({ 'Produit net bancaire': [900, 950, 990], 'Résultat net': [net, net, net], 'Capitaux propres': [800, 800, 800] }) }, 'banque')
    // 1000 / 800 = 1,25 ; un ROE de 20 % justifie 1,5, un ROE de 5 % moins de 0,4.
    expect(status(bank(160), 'pb', 'banque')).toBe('bon')
    expect(status(bank(40), 'pb', 'banque')).toBe('vigilance')
  })
  it('l’endettement d’une banque n’est pas jugé', () => {
    const s = study({ accounts: history({ 'Produit net bancaire': [1, 1, 1], 'Résultat net': [1, 1, 1], 'Dette totale': [9, 9, 9], Trésorerie: [1, 1, 1] }) }, 'croissance')
    expect(reading(s, 'endettement').value).toBeNull()
    expect(reading(s, 'endettement').missing).toContain('banque')
  })
})

it('dividende : part du bénéfice et couverture, d’après le rendement et le PER', () => {
  const s = study(market(12.38, 5.43), 'rendement')
  expect(reading(s, 'taux-distribution').value).toBe('67 % du bénéfice')
  expect(reading(s, 'couverture-dividende').value).toBe('1,49 fois')
  expect(status(study(market(20, 6), 'rendement'), 'taux-distribution', 'rendement')).toBe('vigilance')
})

it('bénéfice normalisé : trois exercices au moins, et un bénéfice record signalé', () => {
  expect(reading(study({ accounts: history({ 'Résultat net': [10, 40] }) }, 'cyclique'), 'benefice-normalise').missing).toContain('2 connus')
  const s = study({ accounts: history({ 'Résultat net': [10, 10, 40] }) }, 'cyclique')
  expect(reading(s, 'benefice-normalise').value).toBe('20 FCFA')
  expect(status(s, 'benefice-normalise', 'cyclique')).toBe('vigilance')
})

it('capitaux propres entamés par la perte de l’année', () => {
  expect(status(study({ accounts: history({ 'Résultat net': [1, 1, -46], 'Capitaux propres': [100, 100, 100] }) }, 'retournement'), 'capitaux-propres', 'retournement')).toBe('vigilance')
})

it('croissance moyenne : pas de calcul à partir d’une perte', () => {
  const points = (values: number[]) => values.map((value, i) => ({ year: 2020 + i, value, source: 'rapport' as const }))
  expect(annualGrowth(points([100, 110, 121]))?.percent).toBeCloseTo(10)
  expect(annualGrowth(points([-5, 110]))).toBeNull()
  expect(annualGrowth(points([100]))).toBeNull()
})

it('les points à surveiller d’abord, les données absentes en dernier ; le compte tombe juste', () => {
  const s = study({ ...market(6, 8), accounts: history({ 'Résultat net': [10, 10, 40] }) }, 'cyclique', 'rendement')
  const statuses = s.readings.map((r) => (r.value === null ? 3 : r.guides.some((g) => g.verdict?.status === 'vigilance') ? 0 : r.guides.some((g) => g.verdict?.status === 'bon') ? 1 : 2))
  expect(statuses).toEqual([...statuses].sort())
  expect(Object.values(studyCounts(s.readings)).reduce((a, b) => a + b)).toBe(s.readings.length)
})

it('comptes : dernier exercice, ancienneté signalée', () => {
  const s = study({ accounts: history({ "Chiffre d'affaires": [100, 110, 121], 'Résultat net': [10, 11, 12] }) }, 'defensive')
  expect(s.accounts).toMatchObject({ years: YEARS, outdated: false, annual: { label: '2025' }, interim: null })
  expect(studyCompany({ company: { company_id: 1 } as never, accounts: history({ 'Résultat net': [10, 11, 12] }) }, [], '2028-01-01').accounts?.outdated).toBe(true)
})
