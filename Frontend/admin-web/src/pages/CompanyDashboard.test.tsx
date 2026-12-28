import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import { RESPONSES } from '../test/dashboardFixtures'
import { CompanyDashboard } from './CompanyDashboard'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

/** Appels faits quel que soit l'onglet : liste, dates et bandeau résumé. */
const ALWAYS = [
  'api_companies.php:list',
  'api_dividends.php:ranking',
  'api_order_book.php:ranking',
  'api_quotes.php:recent_trading_dates',
  'api_quotes.php:risk_adjusted',
  'api_signals.php:get',
]

/** Requêtes de la page propres à chaque onglet (les sous-composants autonomes ne sont pas listés). */
const BY_TAB: Record<string, string[]> = {
  cours: ['api_quotes.php:compare', 'api_quotes.php:ohlc', 'api_signals.php:crossovers', 'api_signals.php:divergence', 'api_technical_indicators.php:get_indicators'],
  operations: ['api_bulletin_corporate_actions.php:list'],
  rapports: ['api_company_documents.php:list', 'api_report_analysis.php:stats', 'api_reports.php:list'],
  combinee: ['api_bulletins.php:list', 'api_reports.php:list'],
  backtest: ['api_backtest.php:run'],
  risque: ['api_quotes.php:relative_strength', 'api_quotes.php:total_variation', 'api_risk_metrics.php:compute'],
  classement: [
    'api_data_quality.php:missing_days', 'api_data_quality.php:price_jumps', 'api_data_quality.php:reconciliation',
    'api_quotes.php:liquidity_history', 'api_quotes.php:market_breadth', 'api_quotes.php:sector_performance', 'api_screener.php:screen',
  ],
  globale: [
    'api_backtest.php:run', 'api_bulletin_corporate_actions.php:list', 'api_chart_analysis.php:list_by_company', 'api_company_documents.php:list',
    'api_data_quality.php:missing_days', 'api_data_quality.php:price_jumps', 'api_data_quality.php:reconciliation', 'api_fundamentals.php:list',
    'api_quotes.php:liquidity_history', 'api_quotes.php:market_breadth', 'api_quotes.php:ohlc', 'api_quotes.php:relative_strength', 'api_quotes.php:sector_performance',
    'api_quotes.php:total_variation', 'api_reports.php:list', 'api_risk_metrics.php:compute', 'api_screener.php:screen', 'api_signals.php:crossovers',
    'api_technical_indicators.php:get_indicators',
  ],
  etude: [], chat: [], fondamentaux: [], 'etats-financiers': [], flux: [], carnet: [], evenements: [], annonces: [],
  facteurs: ['api_market_factors.php:company', 'api_market_factors.php:news', 'api_market_factors.php:sector'],
}
const PAGE_CALLS = new Set([...ALWAYS, ...Object.values(BY_TAB).flat()])

let failing: Set<string>

function calls() {
  return [...new Set(vi.mocked(callApi).mock.calls.map(([endpoint, action]) => `${endpoint}:${action}`))]
}

function renderAt(url: string) {
  const router = createMemoryRouter([{ path: '/company', element: <CompanyDashboard /> }], { initialEntries: [url] })
  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router, ...view }
}

const activeTab = () => screen.getByRole('tab', { selected: true }).textContent
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)))

beforeEach(() => {
  localStorage.clear()
  failing = new Set()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  // Absent de jsdom, utilisé par l'assistant IA.
  Element.prototype.scrollTo = () => {}
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation((endpoint, action) => {
    const key = `${endpoint}:${action}`
    if (failing.has(key)) return Promise.reject(new Error(`Panne ${key}`))
    // Sous-composants autonomes : ils restent en chargement.
    return key in RESPONSES ? Promise.resolve(RESPONSES[key] as never) : new Promise(() => {})
  })
})
afterEach(cleanup)

describe('requêtes par onglet', () => {
  it.each(Object.keys(BY_TAB))('%s ne charge que ses propres données', async (tab) => {
    renderAt(`/company?symbol=ABJC&tab=${tab}`)
    await screen.findByRole('tablist')
    await settle()
    const expected = [...ALWAYS, ...BY_TAB[tab]]
    expect(calls()).toEqual(expect.arrayContaining(expected))
    // Les onglets vides délèguent à des composants autonomes, qui peuvent appeler les mêmes actions.
    if (BY_TAB[tab].length > 0) {
      expect(calls().filter((c) => PAGE_CALLS.has(c)).sort()).toEqual([...new Set(expected)].sort())
    }
  })
})

it('backtesting : suit le filtre de dates de la page, réglages complets conservés en changeant d’entreprise', async () => {
  const runs = () => vi.mocked(callApi).mock.calls.filter((c) => c[0] === 'api_backtest.php').map((c) => c[2] as Record<string, unknown>)
  const defaultPeriod = RESPONSES['api_quotes.php:recent_trading_dates'] as { start_date: string; end_date: string }
  renderAt('/company?symbol=ABJC&tab=backtest')
  expect(await screen.findByText('Dividendes reçus')).toBeTruthy()
  const first = runs().at(-1)!
  expect(first).toMatchObject({
    company_id: 1, capital: 1_000_000, fee_percent: 1.2, participation_percent: 20,
    start_date: defaultPeriod.start_date, end_date: defaultPeriod.end_date,
  })

  const fee = screen.getByLabelText('Frais par ordre (%)')
  fireEvent.change(fee, { target: { value: '0.8' } })
  fireEvent.blur(fee)
  fireEvent.click(screen.getByRole('button', { name: '2 ans' }))
  fireEvent.click(screen.getByRole('button', { name: /^SNTS/ }))
  await waitFor(() => expect(runs().at(-1)).toMatchObject({ company_id: 2, fee_percent: 0.8 }))
  expect((Date.parse(String(runs().at(-1)!.end_date)) - Date.parse(String(runs().at(-1)!.start_date))) / 86_400_000).toBe(730)
})

describe('URL', () => {
  it('onglet et entreprise vont dans l’URL et suivent le bouton Précédent', async () => {
    const { router } = renderAt('/company?symbol=ABJC&tab=risque')
    await screen.findByRole('tablist')
    expect(activeTab()).toBe('Performance & risque')

    fireEvent.click(screen.getByRole('tab', { name: 'Classement & secteur' }))
    expect(router.state.location.search).toBe('?symbol=ABJC&tab=classement')

    // Changer d'entreprise conserve l'onglet.
    fireEvent.click(screen.getByRole('button', { name: /^SNTS/ }))
    expect(router.state.location.search).toBe('?symbol=SNTS&tab=classement')
    expect(localStorage.getItem('brvm_dashboard_last_company')).toBe('SNTS')

    await act(() => router.navigate(-1))
    expect(router.state.location.search).toBe('?symbol=ABJC&tab=classement')
    await act(() => router.navigate(-1))
    expect(activeTab()).toBe('Performance & risque')
  })

  it('onglet invalide ou absent : onglet Cours ; symbole absent : dernière entreprise consultée', async () => {
    localStorage.setItem('brvm_dashboard_last_company', 'SNTS')
    const { router } = renderAt('/company?tab=inconnu')
    await screen.findByRole('tablist')
    expect(activeTab()).toBe('Cours')
    await waitFor(() => expect(router.state.location.search).toBe('?symbol=SNTS'))
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('symbole inconnu : première entreprise par ordre alphabétique', async () => {
    const { router } = renderAt('/company?symbol=XXXX')
    await waitFor(() => expect(router.state.location.search).toBe('?symbol=ABJC'))
  })

  it('les rapports cochés survivent au changement d’onglet, pas au changement d’entreprise', async () => {
    const { router } = renderAt('/company?symbol=ABJC&tab=rapports')
    fireEvent.click(await screen.findByRole('checkbox', { name: /Rapport 2025/ }))
    fireEvent.click(screen.getByRole('tab', { name: 'Analyse IA globale' }))
    expect(screen.getByText(/^1 rapport\(s\) et 0 document/)).toBeTruthy()
    await act(() => router.navigate('/company?symbol=SNTS&tab=globale'))
    expect(screen.getByText(/^Aucun rapport ni document coché/)).toBeTruthy()
  })
})

describe('erreurs visibles', () => {
  it.each([
    ['cours', 'api_technical_indicators.php:get_indicators'],
    ['risque', 'api_risk_metrics.php:compute'],
    ['globale', 'api_fundamentals.php:list'],
    ['cours', 'api_signals.php:get'],
    ['cours', 'api_quotes.php:risk_adjusted'],
    ['cours', 'api_companies.php:list'],
  ])('onglet %s : échec de %s signalé, puis corrigé par Réessayer', async (tab, key) => {
    failing.add(key)
    renderAt(`/company?symbol=ABJC&tab=${tab}`)
    const message = await screen.findByText(`Panne ${key}`)
    failing.clear()
    fireEvent.click(message.parentElement!.querySelector('button')!)
    await waitFor(() => expect(screen.queryByText(`Panne ${key}`)).toBeNull())
  })
})
