import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../../lib/apiClient'
import { triggerDownload } from '../../lib/download'
import { createQueryClient } from '../../lib/queryClient'
import type { Company } from '../../lib/types'
import { StudyTab } from './tabs/StudyTab'

vi.mock('../../lib/apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/apiClient')>()), callApi: vi.fn() }))

vi.mock('../../lib/download', () => ({ triggerDownload: vi.fn(), triggerBlobDownload: vi.fn() }))

const TAG = { id: 1, code: 'cyclique', label: 'Cyclique', family: 'profil', description: null, is_system: true, company_count: 1 }
const line = (id: number, label: string, values: number[]) => ({
  id, label, section: 'resultat', value_kind: 'montant', sort_order: id,
  values: values.map((value, i) => ({ period_end_date: `${2024 + i}-12-31`, value, source: 'rapport', source_report_id: 5 })),
})
let responses: Record<string, unknown>

beforeEach(() => {
  responses = {
    'api_company_tags.php:overview': { tags: [TAG], links: [{ company_id: 1, tag_id: 1, note: 'plantations' }], exclusions: [] },
    'api_account_lines.php:history': { periods: ['2024-12-31', '2025-12-31'], reports: [{ id: 5, title: 'AAA : Rapport 2025', report_type: 'annuel', publish_date: '2026-04-01' }], lines: [line(1, "Chiffre d'affaires", [100e9, 120e9]), line(2, 'Résultat net', [10e9, 15e9])] },
    'api_market_insights.php:valuation_overview': { rows: [{ company_id: 1, per: 6, per_history: { percentile: 5, median: 9 }, sector_per: 10, yield_percent: null, yield_history: null }] },
  }
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation((endpoint, action) => {
    const key = `${endpoint}:${action}`
    return key in responses ? Promise.resolve(responses[key] as never) : Promise.reject(new Error('Panne'))
  })
})
afterEach(cleanup)

const show = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <StudyTab companyId={1} selectedCompany={{ company_id: 1, symbol: 'AAA', name: 'Alpha' } as Company} />
      </MemoryRouter>
    </QueryClientProvider>,
  )

it('guide de la société rempli avec ses chiffres, comptes, et questions', async () => {
  show()
  // La carte « Étude automatique » reprend le même chiffre : on regarde ici la liste des indicateurs.
  const indicators = within((await screen.findByText('Les indicateurs qui comptent pour cette société')).parentElement!)
  expect(await indicators.findByText('6 fois le bénéfice')).toBeTruthy()
  expect(indicators.getByText(/souvent le haut du cycle/)).toBeTruthy()
  expect(screen.getByText('Pourquoi cette étiquette : plantations')).toBeTruthy()
  expect(await screen.findByRole('region', { name: 'Exercice 2025' })).toBeTruthy()
  expect(screen.getByText('Les questions à se poser, dans l’ordre')).toBeTruthy()
  // Sources en panne : dites, sans bloquer le reste.
  await waitFor(() => expect(screen.getByText(/certains indicateurs manquent/)).toBeTruthy(), { timeout: 5000 })
  expect(screen.getByText(/À vérifier toi-même/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: /^Favorables/ }))
  expect(indicators.queryByText('6 fois le bénéfice')).toBeNull()
})

it('société sans étiquette : dit quoi faire, et montre quand même les comptes', async () => {
  responses['api_company_tags.php:overview'] = { tags: [TAG], links: [], exclusions: [] }
  show()
  expect(await screen.findByText(/n’a pas encore d’étiquette/)).toBeTruthy()
  expect(await screen.findByRole('region', { name: 'Exercice 2025' })).toBeTruthy()
  expect(screen.queryByText('Les indicateurs qui comptent pour cette société')).toBeNull()
})

it('étude automatique : avis, conseil, et rapport téléchargé', async () => {
  show()
  // Un seul indicateur jugé (PER bas d'une cyclique) : pas assez pour un avis.
  expect(await screen.findByText('Avis : Pas assez de chiffres', undefined, { timeout: 5000 })).toBeTruthy()
  const advice = screen.getByRole('region', { name: 'Conseils' })
  expect(advice.textContent).toContain('À revoir dans l’onglet « Fondamentaux »')
  fireEvent.click(screen.getByRole('button', { name: 'Télécharger l’étude (Markdown)' }))
  await waitFor(() => expect(screen.getByText('Étude téléchargée.')).toBeTruthy())
  const [fileName, content] = vi.mocked(triggerDownload).mock.calls[0]
  expect(fileName).toMatch(/^etude_AAA_\d{4}-\d{2}-\d{2}\.md$/)
  expect(content).toContain('## 3. Points de vigilance')
  expect(content).toContain('### Exercice 2025')
})

it('étude automatique : absente sans étiquette', async () => {
  responses['api_company_tags.php:overview'] = { tags: [TAG], links: [], exclusions: [] }
  show()
  expect(await screen.findByText(/n’a pas encore d’étiquette/)).toBeTruthy()
  expect(screen.queryByText(/Étude automatique de/)).toBeNull()
})
