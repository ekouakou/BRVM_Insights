import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanyTags } from '../components/CompanyTags'
import { callApi } from '../lib/apiClient'
import { buildCompanyDossier, companyDossierToMarkdown } from '../lib/companyDossier'
import { STUDY_GUIDES } from '../lib/companyGuides'
import { GLOSSARY } from '../lib/glossary'
import { createQueryClient } from '../lib/queryClient'
import type { CompanyTag, CompanyTagsOverview } from '../lib/types'
import { StudyGuides } from './StudyGuides'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

const tag = (over: Partial<CompanyTag>): CompanyTag => ({ id: 1, code: 'cyclique', label: 'Cyclique', family: 'profil', description: 'Ses bénéfices suivent un cycle.', is_system: true, company_count: 1, auto_rule: 'Profil de cyclicité de la fiche société : forte.', ...over })
const overview = (): CompanyTagsOverview => ({
  tags: [
    tag({}),
    tag({ id: 2, code: 'banque', label: 'Banque', family: 'metier', description: 'Son métier est de prêter.', company_count: 0, auto_rule: 'Secteur de la société : Banques.' }),
    tag({ id: 3, code: 'peu_liquide', label: 'Peu liquide', family: 'bourse', description: 'Peu de titres s’échangent.', company_count: 0, auto_rule: 'Valeur échangée médiane sous 5 millions.' }),
    tag({ id: 4, code: 'valeur_actifs', label: 'Valeur d’actifs', family: 'profil', description: 'Elle vaut par ce qu’elle possède.', company_count: 0, auto_rule: null }),
    tag({ id: 9, code: 'perso_a_surveiller', label: 'À surveiller', family: 'perso', description: null, is_system: false, company_count: 1, auto_rule: null }),
  ],
  links: [
    { company_id: 41, symbol: 'SPHC', company_name: 'SAPH', tag_id: 1, note: 'Profil de cyclicité : forte', source: 'auto', created_at: '2026-12-28 17:00:00' },
    { company_id: 41, symbol: 'SPHC', company_name: 'SAPH', tag_id: 9, note: null, source: 'manuel', created_at: '2026-12-28 17:00:00' },
  ],
  exclusions: [{ company_id: 41, tag_id: 3 }],
})

let calls: { action: string; params: Record<string, unknown> }[]
beforeEach(() => {
  calls = []
  vi.mocked(callApi).mockImplementation(async (_endpoint: string, action: string, params: Record<string, unknown> = {}) => {
    calls.push({ action, params })
    return (action === 'overview' ? overview() : action === 'tag_save' ? { id: 12 } : action === 'recompute' ? { added: 2, removed: 1, updated: 0, skipped: [] } : {}) as never
  })
})
afterEach(cleanup)

const wrap = (ui: React.ReactNode, path = '/guides') =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

it('chaque guide est complet et ne renvoie qu’à des fiches existantes du dictionnaire', () => {
  const glossaryIds = new Set(GLOSSARY.map((e) => e.id))
  expect(Object.keys(STUDY_GUIDES).length).toBe(15)
  for (const [code, guide] of Object.entries(STUDY_GUIDES)) {
    for (const list of [guide.recognize, guide.study, guide.indicators, guide.buy, guide.sell, guide.traps]) expect(list.length, code).toBeGreaterThan(1)
    expect(guide.essence.length, code).toBeGreaterThan(80)
    for (const indicator of guide.indicators) if (indicator.glossaryId) expect(glossaryIds.has(indicator.glossaryId), `${code} → ${indicator.glossaryId}`).toBe(true)
  }
})

it('page des guides : étiquettes par famille, sociétés concernées et guide de chacune', async () => {
  wrap(<StudyGuides />)
  const card = await waitFor(() => {
    const element = document.getElementById('cyclique')
    if (!element) throw new Error('pas encore affiché')
    return element
  })
  expect(within(card).getByRole('link', { name: 'SPHC' }).getAttribute('href')).toBe('/company?symbol=SPHC')
  expect(within(card).getByText('1 société')).toBeTruthy()
  expect(within(card).getByText(/On gagne en achetant quand tout va mal/)).toBeTruthy()
  expect(within(card).getByRole('link', { name: 'PER' }).getAttribute('href')).toBe('/dictionnaire#per')
  expect(within(document.getElementById('banque') as HTMLElement).getByText('aucune société')).toBeTruthy()
  // Une étiquette personnelle n'a pas de guide, et le dit.
  expect(within(document.getElementById('perso_a_surveiller') as HTMLElement).getByText(/pas de guide d’étude/)).toBeTruthy()
})

it('page des guides : dit quelles étiquettes sont automatiques et permet de recalculer', async () => {
  wrap(<StudyGuides />)
  const card = await waitFor(() => {
    const element = document.getElementById('peu_liquide')
    if (!element) throw new Error('pas encore affiché')
    return element
  })
  expect(within(card).getByText('Automatique')).toBeTruthy()
  expect(within(card).getByText(/Valeur échangée médiane sous 5 millions/)).toBeTruthy()
  expect(within(document.getElementById('valeur_actifs') as HTMLElement).getByText(/posée à la main/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Recalculer maintenant' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('2 étiquettes posées, 1 retirée, 0 raison mise à jour.'))
  expect(calls.some((c) => c.action === 'recompute')).toBe(true)
})

it('page des guides : le lien d’une étiquette déplie son guide', async () => {
  wrap(<StudyGuides />, '/guides#cyclique')
  await waitFor(() => expect(document.getElementById('cyclique')?.querySelector('details')?.open).toBe(true))
  expect((document.getElementById('banque') as HTMLElement).querySelector('details')?.open).toBe(false)
})

it('société : affiche ses étiquettes, celles du catalogue mènent au guide', async () => {
  wrap(<CompanyTags companyId={41} symbol="SPHC" />)
  const link = await screen.findByRole('link', { name: 'Cyclique' })
  expect(link.getAttribute('href')).toBe('/guides#cyclique')
  expect(link.getAttribute('title')).toMatch(/Pourquoi : Profil de cyclicité : forte/)
  expect(screen.getByText('À surveiller').tagName).toBe('SPAN')
  expect(screen.queryByText('Banque')).toBeNull()
})

it('société : poser, retirer et créer une étiquette appellent l’API', async () => {
  wrap(<CompanyTags companyId={41} symbol="SPHC" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier les étiquettes' }))
  const banque = screen.getByRole('checkbox', { name: /Banque/ }) as HTMLInputElement
  expect(banque.checked).toBe(false)
  expect((screen.getByRole('checkbox', { name: /Cyclique/ }) as HTMLInputElement).checked).toBe(true)
  expect(screen.getByText('automatique')).toBeTruthy()
  expect(screen.getByText(/Règle automatique : Profil de cyclicité/)).toBeTruthy()
  // Refusée à la main : la règle ne la reposera pas, sauf si on lui rend la main.
  expect(screen.getByText('retirée à la main')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Laisser l’appli décider' }))
  await waitFor(() => expect(calls.find((c) => c.action === 'reset')?.params).toEqual({ company_id: 41, tag_id: 3 }))

  fireEvent.click(banque)
  await waitFor(() => expect(calls.find((c) => c.action === 'set')?.params).toEqual({ company_id: 41, tag_id: 2, note: '' }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Cyclique/ }))
  await waitFor(() => expect(calls.find((c) => c.action === 'unset')?.params).toEqual({ company_id: 41, tag_id: 1 }))

  fireEvent.change(screen.getByLabelText('Nom de la nouvelle étiquette'), { target: { value: ' Dossier 2027 ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Créer et poser sur SPHC' }))
  await waitFor(() => expect(calls.find((c) => c.action === 'tag_save')?.params).toEqual({ label: 'Dossier 2027', description: '' }))
  await waitFor(() => expect(calls.filter((c) => c.action === 'set').pop()?.params).toEqual({ company_id: 41, tag_id: 12, note: '' }))
})

it('société sans étiquette : propose d’en poser une', async () => {
  wrap(<CompanyTags companyId={7} symbol="SNTS" />)
  expect(await screen.findByRole('button', { name: '+ Étiqueter' })).toBeTruthy()
})

it('dossier exporté : étiquettes de la société et guide d’étude complet', () => {
  const company = { company_id: 41, symbol: 'SPHC', name: 'SAPH' }
  const markdown = companyDossierToMarkdown(buildCompanyDossier(company, '2026-06-01', '2026-12-28', { tags: overview() }))
  expect(markdown).toContain('## 2. Étiquettes et guides d’étude')
  expect(markdown).toMatch(/\| Cyclique \| Profil économique \|.*\| Profil de cyclicité : forte \| Automatique \|/)
  expect(markdown).toMatch(/\| À surveiller \| Mes étiquettes \|.*\| Choisie \|/)
  expect(markdown).toContain('Guide d’étude — Cyclique')
  for (const line of [...STUDY_GUIDES.cyclique.study, ...STUDY_GUIDES.cyclique.traps]) expect(markdown).toContain(line)
  expect(markdown).not.toContain('Guide d’étude — Banque')
  // Sans étiquette, la section disparaît au lieu de rester vide.
  expect(companyDossierToMarkdown(buildCompanyDossier({ ...company, company_id: 7 }, '2026-06-01', '2026-12-28', { tags: overview() }))).not.toMatch(/## \d+\. Étiquettes et guides/)
})
