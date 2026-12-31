import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { adviceReason, adviceTrack, cellClass, testReading, yearRows, type SeasonCompany, type SeasonDetail, type SeasonMonth, type SeasonOverview, type SeasonTest } from '../lib/priceSeasonality'
import { createQueryClient } from '../lib/queryClient'
import { PriceSeasonality } from './PriceSeasonality'

vi.mock('../lib/apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/apiClient')>()), callApi: vi.fn() }))
vi.mock('recharts', async (importOriginal) => ({ ...(await importOriginal<typeof import('recharts')>()), ResponsiveContainer: () => null }))

const months = (labels: Partial<Record<number, SeasonMonth['label']>> = {}): SeasonMonth[] =>
  Array.from({ length: 12 }, (_, i) => ({ month: i + 1, years: 3, up: 2, median: 1.5, mean: 1, best: 4, worst: -2, label: labels[i + 1] ?? 'mixte' }))
const test = (fort: [number, number], faible: [number, number], all: [number, number]): SeasonTest => ({
  fort: { tests: fort[1], up: fort[0] }, faible: { tests: faible[1], down: faible[0] }, all: { tests: all[1], up: all[0] }, window: { years: 36, repeated: 14, difference: -1.97 },
})
const profile = { drift: 1.2, seasonal: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), i === 1 ? 4 : -0.4])), path: {}, buy: 1, sell: 8, gain: 11.1 }
const company = (id: number, symbol: string, over: Partial<SeasonCompany> = {}): SeasonCompany => ({
  company_id: id, symbol, name: `Société ${symbol}`, sector_name: 'Banques', history_start: '2021-12-29', years_covered: 4, months: months({ 2: 'fort', 9: 'faible' }),
  strong: [2, 6], weak: [9], profile, window_test: null, window_test_excess: { years: 1, repeated: 0, difference: -2 }, dividend_months: [7], test: null, test_excess: null, missing: null,
  advice: { year: 2027, month: 1, action: 'acheter', label: 'fort', up: 3, years: 3, median: 4.2 }, ...over,
})
const overview: SeasonOverview = {
  session_date: '2026-12-30',
  rules: { min_years: 3, agreement_percent: 67, min_months_in_year: 10, min_years_in_profile: 2 },
  market: { returns: {}, months: months({ 2: 'fort', 1: 'faible', 8: 'insuffisant' }), profile },
  test: test([91, 148], [63, 112], [935, 1809]),
  test_excess: test([49, 117], [91, 165], [781, 1809]),
  target: { year: 2027, month: 1 },
  advice_test: {
    acheter: { tests: 148, right: 91, percent: 61.5, mean: 3.4 },
    vendre: { tests: 112, right: 63, percent: 56.3, mean: 0.69 },
    tous: { tests: 1809, right: 935, percent: 51.7, mean: 2.52 },
  },
  companies: [
    company(1, 'AAA'),
    company(2, 'BBB', { missing: 'Moins de 3 années de cours : pas de saison à lire', strong: [], weak: [], profile: null, advice: { year: 2027, month: 1, action: 'attendre', label: 'insuffisant', up: 1, years: 2, median: 1 } }),
    company(3, 'CCC', { advice: { year: 2027, month: 1, action: 'vendre', label: 'faible', up: 0, years: 3, median: -3.1 } }),
  ],
}
const detail: SeasonDetail = {
  session_date: overview.session_date,
  target: overview.target,
  advice_test: overview.advice_test,
  rules: overview.rules,
  market: overview.market,
  company: {
    ...company(1, 'AAA'),
    returns: { '2025-12': 2.5, '2026-01': -3, '2026-02': 12.4 },
    extremes: [{ year: 2026, low: 900, low_date: '2026-01-30', high: 1250, high_date: '2026-10-26', rise_percent: 38.9, low_first: true, change_percent: 20.1 }],
  },
}

beforeEach(() => {
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation((_endpoint, action) => Promise.resolve((action === 'detail' ? detail : overview) as never))
})
afterEach(cleanup)
const show = () => render(<QueryClientProvider client={createQueryClient()}><MemoryRouter><PriceSeasonality /></MemoryRouter></QueryClientProvider>)

it('historique : une ligne par année, de la plus récente, avec la variation composée de l’année', () => {
  const rows = yearRows({ '2025-12': 10, '2026-01': 10, '2026-02': -10 })
  expect(rows.map((r) => r.year)).toEqual([2026, 2025])
  expect(rows[0].months.slice(0, 3)).toEqual([10, -10, undefined])
  expect(rows[0].total).toBeCloseTo(-1)
  expect(cellClass(12)).toContain('emerald-300')
  expect(cellClass(-1)).toContain('red-50')
  expect(cellClass(undefined)).toBe('text-ink-3')
})

it('les tests en clair : léger avantage du marché, rien de propre aux sociétés', () => {
  const reading = testReading(overview.test, overview.test_excess)
  expect(Math.round(reading.strong!)).toBe(61)
  expect(Math.round(reading.base!)).toBe(52)
  expect(reading.market).toBe(true)
  expect(reading.own).toBe(false)
})

it('écran : verdict des tests, saison du marché, tableau des sociétés', async () => {
  show()
  const own = await screen.findByRole('region', { name: 'Saison propre à chaque société' })
  expect(own.textContent).toContain('ne s’est pas répétée')
  expect(own.textContent).toContain('répétée 14 fois sur 36')
  expect(screen.getByRole('region', { name: 'Saison du marché' }).textContent).toMatch(/61\s%/)
  expect(within(screen.getByLabelText('Mois du marché')).getAllByText('Fort')).toHaveLength(1)
  const row = screen.getByRole('button', { name: 'AAA' }).closest('tr')!
  expect(row.textContent).toContain('févr., juin')
  expect(row.textContent).toContain('sept.')
  expect(row.textContent).toContain('fin janv.')
  expect(row.textContent).toContain('fin août')
  expect(row.textContent).toContain('juil.')
  expect(screen.getByRole('button', { name: 'BBB' }).closest('tr')!.textContent).toContain('Moins de 3 années de cours')
})

it('fiche : historique mois par mois, lecture des mois, année type, extrêmes', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'AAA' }))
  const history = await screen.findByRole('region', { name: 'Historique mois par mois' })
  expect(history.textContent).toMatch(/\+12,4\s%/)
  expect(history.textContent).toContain('D')
  const lecture = screen.getByRole('region', { name: 'Lecture de chaque mois' })
  expect(lecture.textContent).toContain('Juillet(dividende)')
  expect(lecture.textContent).toContain('2 ans sur 3')
  expect(screen.getByRole('region', { name: 'Année type' }).textContent).toContain('le plus bas fin janvier')
  expect(screen.getByRole('region', { name: 'Année type' }).textContent).toContain('répétée 0 année sur 1')
  expect(screen.getByRole('region', { name: 'Plus bas et plus haut de chaque année' }).textContent).toContain('le 30/01/2026')
})

it('conseil : la raison et ce qu’il a valu dans le passé', () => {
  expect(adviceReason(overview.companies[0].advice, 'AAA')).toContain('Janvier a monté 3 années sur 3 pour AAA')
  expect(adviceReason(overview.companies[1].advice, 'BBB')).toContain('trop peu pour conseiller')
  expect(adviceTrack('acheter', overview.advice_test)).toMatch(/hausse 62\s%.*148 cas.*52\s%/)
  expect(adviceTrack('vendre', overview.advice_test)).toMatch(/baisse 56\s%.*48\s%/)
  expect(adviceTrack('attendre', overview.advice_test)).toBeNull()
})

it('écran : que faire le mois prochain, et filtre par conseil', async () => {
  show()
  const buy = await screen.findByRole('region', { name: 'À acheter' })
  expect(buy.textContent).toContain('AAA')
  expect(buy.textContent).not.toContain('CCC')
  expect(screen.getByRole('region', { name: 'À vendre' }).textContent).toContain('CCC')
  fireEvent.click(within(screen.getByRole('group', { name: 'Filtrer par conseil' })).getByRole('button', { name: 'Vendre' }))
  expect(screen.queryByRole('button', { name: 'AAA' })).toBeNull()
  expect(screen.getByRole('button', { name: 'CCC' })).toBeTruthy()
})

it('fiche : le conseil du mois en tête', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'AAA' }))
  const box = await screen.findByRole('region', { name: 'Conseil du mois' })
  expect(box.textContent).toContain('Pour janvier 2027')
  expect(box.textContent).toContain('Acheter')
  expect(box.textContent).toMatch(/hausse 62\s%/)
})
