import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { callApi } from '../../lib/apiClient'
import { createQueryClient } from '../../lib/queryClient'
import { CompanyCarousel } from '../CompanyCarousel'
import { CompanyBanner } from './CompanyBanner'

vi.mock('../../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/apiClient')>()),
  callApi: vi.fn(),
}))
afterEach(cleanup)

const idle = { data: undefined, isLoading: false, error: null }
const companies = [
  { company_id: 1, symbol: 'SNTS', name: 'Sonatel' },
  { company_id: 2, symbol: 'BOAN', name: 'BOA Niger' },
  { company_id: 3, symbol: 'ORAC', name: 'Orange CI' },
]
const figures = [
  { company_id: 1, close_price: 3990, variation_percent: 1.5, quote_date: '2026-12-28', quote_updated_at: null, market_cap: 3.99e12, per: 9.67, sector_per: 13.07, yield_percent: 4.35, valuation_date: '2026-12-24' },
  { company_id: 2, close_price: 4700, variation_percent: 0, quote_date: '2026-12-28', quote_updated_at: null, market_cap: null, per: null, sector_per: null, yield_percent: null, valuation_date: '2026-12-24' },
  { company_id: 3, close_price: 20445, variation_percent: 0, quote_date: '2026-12-28', quote_updated_at: null, market_cap: null, per: 17.96, sector_per: 13.07, yield_percent: 3.52, valuation_date: '2026-12-24' },
]
// Le classement des dividendes donne un rendement légèrement différent (dernier dividende ÷ dernier cours).
const ranking = (companyId: number) => ({ row: { company_id: companyId, yield_percent: 4.45, last_amount: 209.25, last_date: '2025-06-03' }, rank: 1, total: 1 })

function show(companyId: number, dividendStanding: unknown) {
  vi.mocked(callApi).mockImplementation(async (endpoint: string) => (endpoint === 'api_company_tags.php' ? { tags: [], links: [] } : figures) as never)
  const banner = { signalQuery: idle, dividendRankingQuery: { ...idle, data: { rows: [] } }, liquidityRankingQuery: idle, marketPerfQuery: idle, dividendStanding, liquidityStanding: null, forSaleStanding: null, tradedStanding: null, myLiquidityRow: null, perfStanding: null, volatilityStanding: null }
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <CompanyCarousel companies={companies} selectedId={companyId} onSelect={() => {}} />
        <div data-testid="bandeau">
          <CompanyBanner selectedCompany={companies.find((c) => c.company_id === companyId) as never} startDate="2026-06-01" endDate="2026-12-28" banner={banner as never} setActiveTab={() => {}} />
        </div>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('bandeau : PER et rendement identiques à ceux de la carte du carrousel (bulletin officiel BRVM)', async () => {
  show(1, { ...ranking(1), row: { ...ranking(1).row, yield_percent: 4.36 } })
  const card = screen.getByRole('button', { name: /SNTS/ })
  await waitFor(() => expect(card.textContent).toMatch(/PER9,7/))
  expect(card.textContent).toMatch(/Rendement4,4 %|Rendement4,3 %/)
  const banner = screen.getByTestId('bandeau')
  expect(banner.textContent).toMatch(/PER9,7/)
  // Même arrondi des deux côtés, et pas le 4,36 % du classement des dividendes.
  const shown = /Rendement(\d,\d) %/.exec(card.textContent ?? '')?.[1]
  expect(banner.textContent).toContain(`Rendement${shown} %`)
  // PER : rang 1 = le plus bas ; rendement : rang 1 = le plus haut.
  expect(banner.textContent).toMatch(/PER9,71er/)
})

it('bandeau : sans rendement officiel, l’estimation par le dernier dividende est dite comme telle', async () => {
  show(2, ranking(2))
  const banner = screen.getByTestId('bandeau')
  await waitFor(() => expect(banner.textContent).toContain('Rendement (estimé)4,5 %'))
  expect(banner.textContent).not.toMatch(/PER\d/)
})
