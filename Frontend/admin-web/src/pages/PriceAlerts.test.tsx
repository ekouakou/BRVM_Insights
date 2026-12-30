import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { changeAfter, groupByCompany, type PriceAlertEvent, type PriceAlertsOverview } from '../lib/priceAlerts'
import { createQueryClient } from '../lib/queryClient'
import { PriceAlerts } from './PriceAlerts'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

const event = (id: number, symbol: string, over: Partial<PriceAlertEvent> = {}): PriceAlertEvent => ({
  id, company_id: symbol.charCodeAt(0), symbol, name: `Société ${symbol}`, rule_key: 'decline_streak', session_date: '2026-12-30', direction: 'baisse',
  message: `message ${id}`, close_price: 1000, still_valid: true, detected_at: '2026-12-30 10:00:00', notified_at: null, ...over,
})
const overview: PriceAlertsOverview = {
  session_date: '2026-12-30', checked_at: '2026-12-30 11:25:00',
  rules: [
    { key: 'decline_streak', label: 'Baisses successives', description: 'd', direction: 'baisse', enabled: true, threshold: 3, default_threshold: 3, unit: 'séances', min: 2, max: 20 },
    { key: 'year_high', label: 'Plus haut sur un an', description: 'd', direction: 'hausse', enabled: true, threshold: null, default_threshold: null, unit: null, min: null, max: null },
  ],
  events: [
    event(1, 'SCRC'),
    event(2, 'SCRC', { rule_key: 'year_high', direction: 'hausse', still_valid: false }),
    event(3, 'ORAC', { rule_key: 'year_high', direction: 'hausse' }),
  ],
}

const marketHistory = {
  rules: overview.rules, dates: ['2026-12-29', '2026-12-30'],
  sessions: [{ date: '2026-12-29', hausse: 1, baisse: 0, neutre: 0 }, { date: '2026-12-30', hausse: 1, baisse: 4, neutre: 2 }],
  companies: [{ company_id: 83, symbol: 'SCRC', name: 'Sucrivoire', hausse: 1, baisse: 4, neutre: 2 }],
}
const companyHistory = {
  rules: overview.rules, dates: marketHistory.dates,
  quotes: [{ date: '2026-12-29', close: 1000 }, { date: '2026-12-30', close: 950 }],
  events: [event(9, 'SCRC')],
}

beforeEach(() => {
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation(async (_endpoint, action, payload?: Record<string, unknown>) =>
    action === 'overview' ? overview : action === 'history' ? (payload?.company_id ? companyHistory : marketHistory) : action === 'check' ? { new_events: 2, triggered: [], triggered_count: 0, checked_count: 1 } : [])
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter><PriceAlerts /></MemoryRouter>
    </QueryClientProvider>,
  )
})
afterEach(cleanup)

it('regroupe par société, la plus récemment alertée en premier', () => {
  const groups = groupByCompany([event(1, 'A', { session_date: '2026-12-28' }), event(2, 'A', { session_date: '2026-12-29' }), event(3, 'B')])
  expect(groups.map((g) => [g.symbol, g.events.map((e) => e.id)])).toEqual([['B', [3]], ['A', [2, 1]]])
})

it('affiche les alertes de chaque société et signale celles qui ne sont plus vraies', async () => {
  const list = await screen.findByRole('list', { name: 'Alertes SCRC' })
  expect(within(list).getByText('message 1').className).not.toContain('line-through')
  expect(within(list).getByText('message 2').className).toContain('line-through')
  expect(within(list).getByText(/n’est plus vraie/)).toBeTruthy()
  expect(screen.getByRole('list', { name: 'Alertes ORAC' })).toBeTruthy()
})

it('enregistre un seuil modifié, sans toucher aux autres règles', async () => {
  fireEvent.click(screen.getByText('Réglages'))
  fireEvent.change(await screen.findByLabelText('Seuil : Baisses successives'), { target: { value: '4' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(callApi).toHaveBeenCalledWith('api_price_alerts.php', 'save_rule', { rule_key: 'decline_streak', enabled: 1, threshold: 4 }))
  fireEvent.click(screen.getByLabelText('Plus haut sur un an'))
  await waitFor(() => expect(callApi).toHaveBeenCalledWith('api_price_alerts.php', 'save_rule', { rule_key: 'year_high', enabled: 0, threshold: null }))
})

it('lance le calcul à la demande et en donne le résultat', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Calculer maintenant' }))
  expect(await screen.findByText(/2 nouvelle\(s\) alerte\(s\) automatique\(s\), 0 seuil\(s\) atteint\(s\) sur 1/)).toBeTruthy()
})

it('mesure la suite d’une alerte, seulement si la séance a eu lieu', () => {
  const quotes = [100, 90, 99].map((close, i) => ({ date: `2026-12-0${i + 1}`, close }))
  expect(changeAfter(quotes, '2026-12-01', 2)).toBeCloseTo(-1)
  expect(changeAfter(quotes, '2026-12-02', 2)).toBeNull()
  expect(changeAfter(quotes, '2025-01-01', 0)).toBeNull()
})

it('ouvre l’historique d’une société depuis ses alertes, puis revient à toute la cote', async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Historique et graphique de SCRC' }))
  expect(await screen.findByRole('img', { name: /Cours de clôture.*1 séance avec alerte/ })).toBeTruthy()
  expect(callApi).toHaveBeenCalledWith('api_price_alerts.php', 'history', { sessions: 120, company_id: 83, rule_key: '' })
  expect(screen.getByText('message 9')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Toute la cote/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'SCRC' }))
  expect(await screen.findByText('message 9')).toBeTruthy()
})
