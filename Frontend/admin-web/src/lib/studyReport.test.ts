import { expect, it } from 'vitest'
import { companyDossierToMarkdown } from './companyDossier'
import type { CompanyStudy, StudyReading, StudyStatus } from './companyStudy'
import { buildStudyReport, summarizeStudy } from './studyReport'
import type { AssignedTag } from './useCompanyTags'

const reading = (id: string, status: StudyStatus | null, value: string | null = '10 %'): StudyReading => ({
  id, label: `Indicateur ${id}`, value, detail: null, missing: value === null ? 'jamais publié' : null, tab: 'fondamentaux',
  guides: [{ code: 'cyclique', tag: 'Cyclique', hint: `repère ${id}`, verdict: status ? { status, why: `raison ${id}` } : null }],
})
const study = (statuses: (StudyStatus | null)[], accounts: CompanyStudy['accounts'] = null): CompanyStudy => ({ readings: statuses.map((s, i) => reading(`i${i}`, s)), accounts })
const period = (label: string) => ({ end: `${label}-12-31`, label, report: null, highlights: [], rows: [{ label: 'Résultat net', kind: 'montant' as const, current: 15e9, previous: 10e9, change: 50, trend: 'bon' as const }] })
const tags = [{ tag: { id: 1, code: 'cyclique', label: 'Cyclique' }, link: { note: null } }] as unknown as AssignedTag[]

it('l’avis suit la part des indicateurs à surveiller', () => {
  expect(summarizeStudy(study(['bon', 'bon', 'bon', 'vigilance', 'neutre'])).opinion).toBe('favorable')
  expect(summarizeStudy(study(['bon', 'bon', 'vigilance'])).opinion).toBe('mitige')
  expect(summarizeStudy(study(['bon', 'vigilance', 'vigilance', 'bon'])).opinion).toBe('prudence')
})

it('trop peu d’indicateurs jugés : pas d’avis', () => {
  const s = summarizeStudy({ readings: [reading('a', 'bon'), reading('b', 'vigilance'), reading('c', null), reading('d', null, null)], accounts: null })
  expect(s.opinion).toBe('insuffisant')
  expect(s.counts).toEqual({ vigilance: 1, bon: 1, neutre: 1, missing: 1 })
  expect(s.missing).toEqual([{ label: 'Indicateur d', why: 'jamais publié' }])
})

it('des comptes trop anciens empêchent un avis favorable', () => {
  const s = summarizeStudy(study(['bon', 'bon', 'bon'], { norm: '', annual: period('2022'), interim: null, years: [2022], outdated: true }))
  expect(s.opinion).toBe('mitige')
  expect(s.why).toContain('2022')
  expect(s.advice.some((a) => a.includes('comptes plus récents'))).toBe(true)
})

it('un conseil par point de vigilance, avec son repère et son onglet', () => {
  const s = summarizeStudy(study(['vigilance', 'bon', 'bon']))
  expect(s.watch).toEqual([{ id: 'i0', label: 'Indicateur i0', value: '10 %', detail: null, why: ['raison i0'], tab: 'Fondamentaux' }])
  expect(s.advice[0]).toBe('Indicateur i0 (10 %) : repère i0. À revoir dans l’onglet « Fondamentaux ».')
})

it('le rapport porte l’avis, les points, les conseils, les indicateurs et les comptes', () => {
  const s = study(['vigilance', 'bon', 'bon', 'bon'], { norm: 'IFRS', annual: period('2025'), interim: null, years: [2025], outdated: false })
  const md = companyDossierToMarkdown(buildStudyReport({ symbol: 'AAA', name: 'Alpha' }, tags, s, '2026-12-30', 2))
  expect(md).toContain('# AAA — Alpha')
  expect(md).toContain('## 1. Avis : Favorable')
  expect(md).toContain('2 sources n’ont pas répondu')
  expect(md).toContain('| Indicateur i1 | 10 % | raison i1 |')
  expect(md).toContain('## 4. Conseils')
  expect(md).toContain('| Indicateur i0 | 10 % | À surveiller | raison i0 |')
  expect(md).toContain('### Exercice 2025 (IFRS)')
  expect(md).toContain('| Résultat net | 15 Md | 10 Md | +50 % |')
  expect(md).toContain('## 7. Repères pour ce type de société')
  expect(md).toContain('pas un conseil d’achat ou de vente')
})

it('le rapport se met en page en PDF', async () => {
  const { companyDossierToPdf } = await import('./companyDossierPdf')
  const s = study(['vigilance', 'bon', 'bon', 'bon'], { norm: 'IFRS', annual: period('2025'), interim: period('2026'), years: [2025], outdated: false })
  const pdf = await companyDossierToPdf(buildStudyReport({ symbol: 'AAA', name: 'Alpha' }, tags, s, '2026-12-30'))
  expect(pdf.size).toBeGreaterThan(3000)
})
