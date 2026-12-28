import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import type { CompanyKeyFigures } from '../lib/types'
import { sortCompanies, type CompanySortId } from '../lib/companySort'
import { CompanyCarousel } from './CompanyCarousel'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))
afterEach(() => {
  cleanup()
  localStorage.clear()
})

const companies = [
  { company_id: 1, symbol: 'SNTS', name: 'Sonatel' },
  { company_id: 2, symbol: 'BBGC', name: 'Bridge Bank' },
]
const show = (onSelect = vi.fn()) => {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <CompanyCarousel companies={companies} selectedId={1} onSelect={onSelect} />
    </QueryClientProvider>,
  )
  return onSelect
}

it('affiche cours, PER, rendement et capitalisation, et un tiret quand la donnée manque', async () => {
  vi.mocked(callApi).mockResolvedValue([
    { company_id: 1, close_price: 3990, variation_percent: 1.5, quote_date: '2026-12-28', quote_updated_at: '2026-12-28 10:43:00', market_cap: 3.99e12, per: 9.62, sector_per: 12, yield_percent: 5.24, valuation_date: '2026-12-24' },
    { company_id: 2, close_price: 5000, variation_percent: null, quote_date: '2026-12-28', quote_updated_at: '2026-12-28 10:40:00', market_cap: null, per: null, sector_per: null, yield_percent: null, valuation_date: null },
  ])
  show()
  const sonatel = screen.getByRole('button', { name: /SNTS/ })
  await waitFor(() => expect(sonatel.textContent).toMatch(/PER9,6/))
  expect(sonatel.textContent).toMatch(/\+1,5 %Rendement|\+1,5 %PER/)
  expect(sonatel.textContent).toMatch(/Rendement5,2 %/)
  expect(screen.getByText(/cours du 28\/12\/2026 à 10:43/)).toBeTruthy()
  expect(sonatel.title).toContain('24/12/2026')
  expect(screen.getByRole('button', { name: /BBGC/ }).textContent).toMatch(/PER—Rendement—Capi\.—/)
})

it('reste utilisable sans les chiffres clés', async () => {
  vi.mocked(callApi).mockRejectedValue(new Error('Action non reconnue'))
  const onSelect = show()
  fireEvent.click(screen.getByRole('button', { name: /BBGC/ }))
  expect(onSelect).toHaveBeenCalledWith(2)
  expect(screen.queryByText('PER')).toBeNull()
})

it('classe par variation du jour ; cours absent ou d’une autre séance en dernier', () => {
  const figure = (company_id: number, variation_percent: number | null, quote_date = '2026-12-28') =>
    [company_id, { company_id, variation_percent, quote_date } as CompanyKeyFigures] as const
  const list = ['A', 'B', 'C', 'D', 'E', 'F'].map((symbol, i) => ({ company_id: i + 1, symbol, name: symbol }))
  const figures = new Map([figure(1, -2), figure(2, 7.4, '2026-12-24'), figure(3, 3), figure(4, null), figure(5, 0), figure(6, 3)])
  expect(sortCompanies(list, { sort: 'variation', figures, performance: new Map() }).map((c) => c.symbol).join('')).toBe('CFEABD')
  expect(sortCompanies(list, { sort: 'variation', figures: new Map(), performance: new Map() })).toBe(list)
})

it('classe par dividende, PER, décote sectorielle et performance ; données absentes en dernier', () => {
  const figure = (company_id: number, yield_percent: number | null, per: number | null, sector_per: number | null) =>
    [company_id, { company_id, yield_percent, per, sector_per } as CompanyKeyFigures] as const
  const list = ['A', 'B', 'C', 'D'].map((symbol, i) => ({ company_id: i + 1, symbol, name: symbol }))
  // A : dividende exceptionnel ; D : société en perte, sans PER.
  const figures = new Map([figure(1, 127.9, 40, 80), figure(2, 5, 10, 10), figure(3, 8, 20, 25), figure(4, null, null, 10)])
  const performance = new Map([[1, -3], [2, 12], [3, null], [4, 4]])
  const order = (sort: CompanySortId) => sortCompanies(list, { sort, figures, performance }).map((c) => c.symbol).join('')
  expect(order('dividende')).toBe('CBAD')
  expect(order('per')).toBe('BCAD')
  expect(order('per_secteur')).toBe('ACBD')
  expect(order('performance')).toBe('BDAC')
})

it('change de classement au clic, utilise la période de l’application et retient le choix', async () => {
  localStorage.setItem('brvm_period', JSON.stringify({ startDate: '2026-06-01', endDate: '2026-12-28' }))
  vi.mocked(callApi).mockImplementation(async (_e, action) =>
    (action === 'performance_ranking'
      ? [{ company_id: 1, variation_percent: 4 }, { company_id: 2, variation_percent: 25.5 }]
      : [1, 2].map((company_id) => ({ company_id, close_price: 10, variation_percent: 3 - company_id, quote_date: '2026-12-28', quote_updated_at: null, market_cap: null, per: null, sector_per: null, yield_percent: null, valuation_date: null }))) as never,
  )
  const cards = () => screen.getAllByRole('button').map((b) => b.textContent ?? '').filter((t) => /^(SNTS|BBGC)/.test(t))
  show()
  await waitFor(() => expect(cards()[0]).toMatch(/^SNTS/))
  fireEvent.click(screen.getByRole('button', { name: 'Meilleure performance' }))
  await waitFor(() => expect(cards()[0]).toMatch(/^BBGC.*Perf\.\+25,5 %/))
  expect(callApi).toHaveBeenCalledWith('api_quotes.php', 'performance_ranking', { start_date: '2026-06-01', end_date: '2026-12-28' })
  expect(screen.getByText(/du 01\/06\/2026 au 28\/12\/2026/)).toBeTruthy()
  cleanup()
  show()
  expect(screen.getByRole('button', { name: 'Meilleure performance' }).getAttribute('aria-pressed')).toBe('true')
})
