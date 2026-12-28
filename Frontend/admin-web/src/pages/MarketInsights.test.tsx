import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PortfolioPerformanceCard } from '../components/PortfolioPerformanceCard'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import { Backtest } from './Backtest'
import { MarketInsights } from './MarketInsights'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

const position = { percentile: 10, median: 9, min: 6, max: 12, sessions: 200 }
const RESPONSES: Record<string, unknown> = {
  'api_market_insights.php:valuation_overview': {
    first_date: '2025-01-02', last_date: '2026-12-24',
    rows: [
      { company_id: 1, symbol: 'ABJC', name: 'Servair', sector: 'Conso', per: 7, per_history: null, per_vs_sector_percent: null, sector_per: null, yield_percent: null, yield_history: null, sector_yield: null },
      { company_id: 2, symbol: 'SNTS', name: 'Sonatel', sector: 'Télécoms', per: 11.5, per_history: position, per_vs_sector_percent: -12, sector_per: 13, yield_percent: 4.35, yield_history: position, sector_yield: 4 },
    ],
  },
  'api_market_insights.php:valuation_history': { symbol: 'SNTS', sector: 'Télécoms', series: [{ date: '2026-12-24', per: 11.5, yield_percent: 4.35, sector_per: 13, sector_yield_percent: 4 }] },
  'api_market_insights.php:limit_streaks': {
    last_session: '2026-12-24', sessions: 250, summary: { up: { count: 3, average_next_percent: 1.2, positive_next_percent: 66.7 }, down: { count: 0, average_next_percent: null, positive_next_percent: null } },
    streaks: [{ company_id: 1, symbol: 'ABJC', name: 'Servair', direction: 'up', sessions: 2, start_date: '2026-12-23', end_date: '2026-12-24', active: true, cumulative_percent: 15.4, average_volume: 100, volume_ratio: 2, next_session_percent: null }],
  },
  'api_market_insights.php:liquidity_exit': {
    amount: 1000000, participation_percent: 20,
    rows: [{ company_id: 1, symbol: 'ABJC', name: 'Servair', median_turnover: 0, avg_turnover: 5000, zero_volume_days: 20, sessions: 30, liquidity: 'Illiquide', days_to_exit: null }],
  },
  'api_backtest.php:market': {
    companies: 1, beats_buy_hold: 0, median_strategy_percent: -3, median_buy_hold_percent: 8, start_date: '', end_date: '', execution: {},
    rows: [{ company_id: 1, symbol: 'ABJC', name: 'Servair', trades: 4, strategy_return_percent: -3, buy_hold_return_percent: 8, excess_percent: -11, fees_percent: 9 }],
  },
  'api_portfolio.php:performance': {
    positions: [{ company_id: 1, symbol: 'ABJC', name: 'Servair', quantity: 10, purchase_date: '2026-01-05', purchase_price: 1000, close_price: 1100, invested: 10120, net_value: 10868, dividends: 500, fees: 252, tax: 0, net_gain: 1248, net_return_percent: 12.33, price_return_percent: 10, break_even_price: 974, index_return_percent: 7 }],
    totals: { invested: 10120, net_value: 10868, dividends: 500, fees: 252, tax: 0, net_gain: 1248, net_return_percent: 12.33 },
    benchmark: { portfolio_return_percent: 12.33, index_return_percent: 7, invested: 10120 },
    assumptions: { fee_percent: 1.2, capital_gain_tax_percent: 0 },
  },
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation(async (endpoint, action) => RESPONSES[`${endpoint}:${action}`] as never)
})
afterEach(cleanup)

const show = (ui: ReactNode, url = '/') =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
const lastCall = (action: string) => vi.mocked(callApi).mock.calls.filter((c) => c[1] === action).at(-1)

it('valorisation : trie par PER le plus bas face au passé, sans données en dernier', async () => {
  show(<MarketInsights />)
  const rows = within(await screen.findByRole('table')).getAllByRole('row')
  expect(rows[1].textContent).toContain('SNTS')
  expect(rows[1].textContent).toContain('-12%')
  expect(rows[2].textContent).toContain('ABJC')
  await waitFor(() => expect(lastCall('valuation_history')?.[2]).toEqual({ company_id: 2 }))
})

it("l'onglet demandé dans l'adresse est ouvert", async () => {
  show(<MarketInsights />, '/market-insights?tab=limites')
  expect(await screen.findByText('▲ Hausse')).toBeTruthy()
  expect(screen.getByText('2026-12-23 → 2026-12-24')).toBeTruthy()
})

it('liquidité : un titre sans échange médian est signalé, le montant part à la sortie du champ', async () => {
  show(<MarketInsights />, '/market-insights?tab=liquidite')
  expect(await screen.findByText('Échanges trop rares')).toBeTruthy()
  const input = screen.getByLabelText('Montant à revendre (FCFA)')
  fireEvent.change(input, { target: { value: '5000000' } })
  expect(lastCall('liquidity_exit')?.[2]).toMatchObject({ amount: 1000000 })
  fireEvent.blur(input)
  await waitFor(() => expect(lastCall('liquidity_exit')?.[2]).toMatchObject({ amount: 5000000 }))
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.blur(input)
  expect((input as HTMLInputElement).value).toBe('5000000')
})

it('backtest marché : règle appliquée à toute la cote', async () => {
  show(<Backtest />)
  expect(await screen.findByText('0 / 1')).toBeTruthy()
  expect(screen.getByText('-11.00%')).toBeTruthy()
})

it("portefeuille : gain net et comparaison avec l'indice", async () => {
  show(<PortfolioPerformanceCard />)
  expect(await screen.findByText('Performance nette')).toBeTruthy()
  expect(screen.getAllByText('+12.33%').length).toBeGreaterThan(0)
  expect(screen.getAllByText('+7.00%').length).toBeGreaterThan(0)
})
