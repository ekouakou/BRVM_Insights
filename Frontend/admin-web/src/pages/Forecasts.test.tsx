import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { fanSeries, shownTrend, type ForecastBacktest, type ForecastCompany, type ForecastDetail, type ForecastHorizon, type ForecastOverview } from '../lib/forecasts'
import { createQueryClient } from '../lib/queryClient'
import { Forecasts } from './Forecasts'

vi.mock('../lib/apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/apiClient')>()), callApi: vi.fn() }))
// Le graphique mesure son conteneur, sans taille sous jsdom : on vérifie les chiffres, pas le tracé.
vi.mock('recharts', async (importOriginal) => ({ ...(await importOriginal<typeof import('recharts')>()), ResponsiveContainer: () => null }))

const backtest = (verdict: ForecastBacktest['verdict'], hit: number | null = 62): ForecastBacktest => ({ evaluations: 300, calls: verdict === 'insuffisant' ? 4 : 120, hit_rate: hit, naive_rate: 50, coverage: 59, verdict })
const horizon = (direction: 'hausse' | 'baisse' | 'neutre', verdict: ForecastBacktest['verdict'], over: Partial<ForecastHorizon> = {}): ForecastHorizon => ({
  days: 30,
  forecast: { direction, up_percent: 61, down_percent: 30, low: 950, mid: 1010, high: 1080, low_percent: -5, mid_percent: 1, high_percent: 8, cases: 44, similar: true },
  backtest: backtest(verdict),
  ...over,
})
const company = (company_id: number, symbol: string, month: ForecastHorizon, over: Partial<ForecastCompany> = {}): ForecastCompany => ({
  company_id, symbol, name: `Société ${symbol}`, sector_name: 'Banques', close: 1000, close_date: '2026-12-30', sessions: 800, history_start: '2021-12-29',
  features: { key: 'dessus|monte|milieu', trend: 4.2, momentum: 6.1, rsi: 58 }, idle_percent: 0, illiquid: false,
  horizons: { '1s': horizon('neutre', 'faible'), '1m': month, '3m': horizon('hausse', 'moyenne') }, missing: null, ...over,
})
const method = { horizons: { '1s': 7, '1m': 30, '3m': 91 }, call_share_percent: 55, range_coverage_percent: 60, min_cases: 25, min_calls: 20, illiquid_percent: 25 }
const overview: ForecastOverview = {
  session_date: '2026-12-30', method,
  companies: [
    company(1, 'AAA', horizon('hausse', 'utile')),
    company(2, 'BBB', horizon('hausse', 'faible'), { illiquid: true }),
    company(3, 'CCC', horizon('neutre', 'moyenne', { forecast: null }), { close: null, missing: 'Historique de cours trop court pour prévoir', horizons: {} }),
  ],
}
const detail: ForecastDetail = {
  method,
  company: company(1, 'AAA', horizon('hausse', 'utile', {
    past: [{ date: '2026-10-01', end_date: '2026-10-30', close: 900, direction: 'hausse', low: 870, high: 960, actual: 980, actual_percent: 8.89, hit: true, inside: false }],
  })),
  closes: [{ date: '2026-12-29', close: 990 }, { date: '2026-12-30', close: 1000 }],
}

beforeEach(() => {
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation((endpoint, action) => {
    if (endpoint === 'api_forecasts.php') return Promise.resolve((action === 'detail' ? detail : overview) as never)
    return Promise.reject(new Error('Panne'))
  })
})
afterEach(cleanup)
const show = () => render(<QueryClientProvider client={createQueryClient()}><MemoryRouter><Forecasts /></MemoryRouter></QueryClientProvider>)
const rowOf = async (symbol: string) => (await screen.findByRole('button', { name: symbol })).closest('tr')!

it('un sens n’est affiché que si la méthode a fait ses preuves', () => {
  expect(shownTrend(horizon('hausse', 'utile'))).toEqual({ direction: 'hausse', reliable: true, text: 'Hausse' })
  expect(shownTrend(horizon('hausse', 'faible'))).toEqual({ direction: 'neutre', reliable: false, text: 'Pas de sens fiable' })
  expect(shownTrend(horizon('hausse', 'insuffisant')).text).toBe('Pas de sens fiable')
  expect(shownTrend(horizon('neutre', 'utile')).text).toBe('Pas de sens net')
  expect(shownTrend(undefined).text).toBe('—')
})

it('le graphique prolonge le cours par un point par horizon', () => {
  const points = fanSeries(detail)
  expect(points).toHaveLength(5)
  expect(points[1]).toMatchObject({ close: 1000, mid: 1000, range: [1000, 1000] })
  expect(points[3]).toMatchObject({ mid: 1010, range: [950, 1080] })
  expect(points[3].time - points[1].time).toBe(30 * 86_400_000)
})

it('tableau : fourchette, sens fiable seulement, fiabilité mesurée, société sans historique', async () => {
  show()
  const reliable = await rowOf('AAA')
  expect(reliable.textContent).toMatch(/950 à 1\s080/)
  expect(reliable.textContent).toContain('Hausse')
  expect(reliable.textContent).toMatch(/Utile · 62\s%/)
  const weak = await rowOf('BBB')
  expect(weak.textContent).toContain('Pas de sens fiable')
  expect(weak.textContent).toContain('peu échangée')
  expect((await rowOf('CCC')).textContent).toContain('Historique de cours trop court')
  expect(screen.getByRole('status').textContent).toContain('sens du cours fiable pour 1')

  fireEvent.click(screen.getByLabelText('Seulement les sens fiables'))
  expect(screen.queryByRole('button', { name: 'BBB' })).toBeNull()
  expect(screen.getByRole('button', { name: 'AAA' })).toBeTruthy()
})

it('changer d’horizon change la lecture', async () => {
  show()
  await rowOf('AAA')
  fireEvent.click(within(screen.getByRole('group', { name: 'Choisir un horizon' })).getByRole('button', { name: '1 semaine' }))
  expect((await rowOf('AAA')).textContent).toContain('Pas de sens net')
})

it('fiche : prévision, repères, et prévisions passées face au réel', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'AAA' }))
  const forecast = await screen.findByRole('region', { name: 'Prévision' })
  expect(forecast.textContent).toMatch(/950 à 1\s080/)
  expect(forecast.textContent).toMatch(/61\s% de hausses/)
  expect(forecast.textContent).toMatch(/Sens juste 62\s% du temps sur 120 annonces/)
  expect(screen.getByRole('region', { name: 'Repères' }).textContent).toContain('au-dessus de sa moyenne des 50 dernières séances')
  const past = screen.getByRole('region', { name: 'Prévisions passées' })
  expect(past.textContent).toContain('01/10/2026')
  expect(past.textContent).toContain('✓ Juste')
  expect(past.textContent).toContain('✗ Dehors')
  expect(vi.mocked(callApi).mock.calls.some((c) => c[1] === 'detail' && (c[2] as { company_id: number }).company_id === 1)).toBe(true)
})
