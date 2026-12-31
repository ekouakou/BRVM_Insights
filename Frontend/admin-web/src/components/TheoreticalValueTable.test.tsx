import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import { latestAnnual } from '../lib/theoreticalValue'
import type { Company, FundamentalsRow, ValuationModel, ValuationSummary } from '../lib/types'
import { TheoreticalValueCard } from './company/TheoreticalValueCard'
import { TheoreticalValueTable } from './TheoreticalValueTable'

vi.mock('../lib/apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/apiClient')>()), callApi: vi.fn() }))

const off = { applicable: false, reason: 'Pas de chiffre.', value_per_share: null, upside_percent: null, growth_rate_percent: null, implied_growth_percent: null }
const on = (value: number, upside: number) => ({ ...off, applicable: true, reason: null, value_per_share: value, upside_percent: upside, growth_rate_percent: 2.5, implied_growth_percent: 9.4 })
const model = (id: number, summary: Partial<ValuationSummary>, dcf: object, ddm: object) =>
  ({
    company_id: id, dcf, ddm,
    assumptions: { risk_free_rate_percent: 6.5, market_risk_premium_percent: 6, corporate_tax_rate_percent: 25, terminal_growth_rate_percent: 2.5, dcf_explicit_years: 5 },
    inputs: { market_price: 4000, price_date: '2026-12-30', shares_outstanding: 1e9, dividend_per_share: 174, dividend_date: '2026-05-26', dividend_source: 'bulletin', report_title: 'Exercice 2025' },
    summary: { verdict: null, confidence: null, warnings: [], ...summary },
  }) as unknown as ValuationModel
const company = (id: number, symbol: string) => ({ company_id: id, symbol, name: `Société ${symbol}`, sector: 'Télécoms', source_report_id: id, dividend_history: [1, 2, 3] })

beforeEach(() => {
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation(async (endpoint, action) =>
    (endpoint === 'api_companies.php'
      ? [company(1, 'SNTS'), company(4, 'NEIC')]
      : action === 'list'
      ? [company(1, 'SNTS'), company(2, 'SDSC'), company(3, 'BNBC')]
      : [
          model(1, { verdict: 'surcoté', confidence: 'correcte' }, on(3500, -12), on(1500, -62)),
          model(2, { verdict: 'contradictoire', confidence: 'faible', warnings: ['La trésorerie est exceptionnelle.'] }, on(16000, 527), on(1500, -42)),
          model(3, {}, off, off),
        ]) as never,
  )
})
afterEach(cleanup)

const show = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

it('classe les sociétés, masque les résultats douteux et liste celles sans valeur', async () => {
  show(<TheoreticalValueTable />)
  await screen.findByText('SNTS')
  expect(callApi).toHaveBeenCalledWith('api_fundamentals.php', 'list', { annual_only: true })
  const sent = (vi.mocked(callApi).mock.calls.find((c) => c[1] === 'compute_all')![2] as { rows: object[] }).rows
  expect(sent).toHaveLength(3)
  expect(sent[0]).not.toHaveProperty('dividend_history')
  expect(screen.getByText('Valeur non calculable (2)')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Masquer les résultats douteux (1)'))
  await waitFor(() => expect(screen.queryByText('SDSC')).toBeNull())
  fireEvent.click(screen.getByText('SNTS'))
  expect(screen.getByText('9,4 % par an')).toBeTruthy()
})

it('explique dans l’étude pourquoi se méfier', async () => {
  show(<TheoreticalValueCard company={company(2, 'SDSC') as unknown as Company} />)
  expect(await screen.findByText('Les méthodes se contredisent')).toBeTruthy()
  expect(screen.getByText('La trésorerie est exceptionnelle.')).toBeTruthy()
})

it('dit quand aucun rapport annuel n’existe', async () => {
  show(<TheoreticalValueCard company={company(9, 'XXXX') as unknown as Company} />)
  expect(await screen.findByText(/Aucun rapport annuel analysé/)).toBeTruthy()
})

it('préfère un rapport annuel plus ancien à un trimestre récent', () => {
  const rows = [
    { source_report_type: 'trimestriel', source_publish_date: '2026-10-30' },
    { source_report_type: 'annuel', source_publish_date: '2026-04-30' },
  ] as FundamentalsRow[]
  expect(latestAnnual(rows)?.source_report_type).toBe('annuel')
  expect(latestAnnual(rows.slice(0, 1))?.source_report_type).toBe('trimestriel')
})
