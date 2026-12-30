import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callApi, uploadFile } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import { RESPONSES } from '../test/dashboardFixtures'
import { CompanyDashboard } from './CompanyDashboard'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
  uploadFile: vi.fn(() => Promise.resolve({ id: 1, status: 'success' })),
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
  etude: [], chat: [], fondamentaux: [], flux: [], carnet: [], evenements: [], annonces: [],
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

  it('anciens onglets « États financiers » et « Comptes comparés » : vues de Fondamentaux', async () => {
    const { router } = renderAt('/company?symbol=ABJC&tab=comptes-compares')
    const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent)
    await screen.findByRole('group', { name: 'Vue des comptes' })
    expect(activeTab()).toMatch(/Fondamentaux$/)
    expect(router.state.location.search).toBe('?symbol=ABJC&tab=fondamentaux&vue=comparaison')
    await waitFor(() => expect(calls()).toContain('api_account_lines.php:history'))
    await waitFor(() => expect(pressed()).toContainEqual(expect.stringMatching(/^Comparaison N \/ N-1/)))

    await act(() => router.navigate('/company?tab=etats-financiers'))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=fondamentaux&symbol=ABJC&vue=etats'))

    fireEvent.click(screen.getByRole('button', { name: /^Synthèse et ratios/ }))
    expect(router.state.location.search).toBe('?tab=fondamentaux&symbol=ABJC')

    // La vue ne suit pas dans un autre onglet.
    fireEvent.click(screen.getByRole('button', { name: /^États détaillés/ }))
    fireEvent.click(screen.getByRole('tab', { name: 'Performance & risque' }))
    expect(router.state.location.search).toBe('?tab=risque&symbol=ABJC')
  })

  it('synthèse : les trimestres parus depuis l’exercice sont visibles dès l’ouverture, sans analyse', async () => {
    const original = vi.mocked(callApi).getMockImplementation()!
    const values = { '2025-09-30': 100e6, '2025-12-31': 160e6, '2026-03-31': 50e6, '2026-09-30': 120e6 }
    vi.mocked(callApi).mockImplementation((endpoint, action, ...rest) =>
      endpoint === 'api_account_lines.php'
        ? Promise.resolve({
            lines: [{ id: 4, label: 'Résultat net', section: 'resultat', value_kind: 'montant', sort_order: 0, values: Object.entries(values).map(([period_end_date, value]) => ({ period_end_date, value, source: 'rapport', source_report_id: 7 })) }],
            periods: Object.keys(values), reports: [{ id: 7, title: 'ABJC : Rapport T3 2026', report_type: 'trimestriel', publish_date: '2026-10-28' }],
          } as never)
        : original(endpoint, action, ...rest),
    )
    renderAt('/company?symbol=ABJC&tab=fondamentaux')
    const table = within((await screen.findByText('Publié depuis l’exercice 2025')).closest('div')!.parentElement!)
    expect(table.getByText('Fin mars 2026')).toBeTruthy()
    expect(table.getByText('Fin septembre 2026')).toBeTruthy()
    expect(table.getByText('+20 %')).toBeTruthy()
    fireEvent.click(table.getAllByRole('button', { name: 'Rapport T3 2026' })[0])
    await waitFor(() => expect(vi.mocked(callApi).mock.calls).toContainEqual(['api_reports.php', 'get', { id: 7 }]))
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))

    // Dans la comparaison, les mêmes périodes suivent les années du tableau, chacune avec son évolution.
    fireEvent.click(screen.getByRole('button', { name: /^Comparaison N/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'À fin décembre · 2025' }))
    const annual = screen.getByRole('table', { name: 'Tableau à fin décembre' })
    expect(within(annual).getAllByRole('columnheader').slice(0, 5).map((h) => h.textContent)).toEqual(['Ligne', '2025', 'Évolution 2025', 'Fin mars 2026', 'Fin septembre 2026'])
    const cells = within(within(annual).getByRole('rowheader', { name: 'Résultat net' }).closest('tr')!).getAllByRole('cell').map((c) => c.textContent)
    expect(cells.slice(0, 4)).toEqual(['160', '—', '50', '120+20 %'])
    // Les autres périodes se comparent toujours entre elles, sans ces colonnes.
    fireEvent.click(screen.getByRole('button', { name: 'À fin septembre · 2025 à 2026' }))
    expect(within(screen.getByRole('table', { name: 'Tableau à fin septembre' })).queryByText('Fin mars 2026')).toBeNull()
  })

  it('comparaison : une ligne reprise des Fondamentaux se modifie depuis le tableau et le graphique', async () => {
    const line = (id: number, label: string, source: string) => ({
      id, label, section: 'resultat', value_kind: 'montant', sort_order: 0,
      values: [2024, 2025].map((y) => ({ period_end_date: `${y}-12-31`, value: y * 1e6, source, source_report_id: 1 })),
    })
    const original = vi.mocked(callApi).getMockImplementation()!
    vi.mocked(callApi).mockImplementation((endpoint, action, ...rest) =>
      endpoint === 'api_account_lines.php'
        ? Promise.resolve({ lines: [line(4, 'Dépôts', 'manuel'), line(-1, 'Résultat net', 'fondamentaux')], periods: ['2024-12-31', '2025-12-31'], reports: [{ id: 1, title: 'ABJC : Etats financiers - Exercice 2025', report_type: 'etats_financiers', publish_date: '2026-04-17' }] } as never)
        : endpoint === 'api_reports.php' && action === 'get'
          ? Promise.resolve({
              id: 1, title: 'Exercice 2025', report_type: 'annuel', publish_date: null, file_url: '', text_extracted: true, markdown_status: null,
              extracted_text: 'LIGNE            2024      2025\nVentes          1 000     1 200\nRésultat          100       120',
            } as never)
          : original(endpoint, action, ...rest),
    )
    renderAt('/company?symbol=ABJC&tab=fondamentaux&vue=comparaison')
    let saved = (await screen.findByRole('rowheader', { name: 'Dépôts' })).closest('tr')!
    let borrowed = screen.getByRole('rowheader', { name: /^Résultat net\s*repris$/ }).closest('tr')!
    // Le rapport de chaque année est nommé sous l'année et s'ouvre d'un clic.
    const reportRow = within(screen.getByRole('rowheader', { name: /^Rapport d’où viennent/ }).closest('tr')!)
    expect(reportRow.getAllByText('publié le 17/04/2026')).toHaveLength(2)
    expect(reportRow.getByText('donne 2024 en rappel (N-1)')).toBeTruthy()
    fireEvent.click(reportRow.getAllByRole('button', { name: 'Etats financiers - Exercice 2025' })[0])
    await waitFor(() => expect(vi.mocked(callApi).mock.calls).toContainEqual(['api_reports.php', 'get', { id: 1 }]))
    // Mise en forme sans IA : aperçu, puis enregistrement du markdown.
    fireEvent.click(await screen.findByRole('button', { name: 'Formater sans IA' }))
    expect(screen.getByRole('cell', { name: '1 200' })).toBeTruthy()
    expect(vi.mocked(uploadFile)).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(vi.mocked(uploadFile)).toHaveBeenCalledWith('api_reports.php', 'upload_markdown', expect.any(File), { id: 1 }))
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))

    // La ligne importante est mise en évidence ; le filtre ne garde qu'elle.
    expect(borrowed.className).toContain('font-semibold')
    expect(saved.className).not.toContain('font-semibold')
    expect(screen.getByText('À retenir — à fin décembre 2025')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lignes importantes · 1' }))
    expect(screen.queryByRole('rowheader', { name: 'Dépôts' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Toutes les lignes · 2' }))
    saved = screen.getByRole('rowheader', { name: 'Dépôts' }).closest('tr')!
    borrowed = screen.getByRole('rowheader', { name: /^Résultat net\s*repris$/ }).closest('tr')!

    // Deux cases, plus « renommer » et « supprimer » pour la seule ligne enregistrée.
    expect(saved.querySelectorAll('button')).toHaveLength(4)
    expect(borrowed.querySelectorAll('button')).toHaveLength(2)
    const saves = () => vi.mocked(callApi).mock.calls.filter((c) => c[1] === 'value_save').map((c) => c[2])

    fireEvent.click(borrowed.querySelectorAll('button')[1])
    const cell = screen.getByRole('textbox', { name: 'Résultat net, 2025-12-31' })
    fireEvent.change(cell, { target: { value: '2 100,5' } })
    fireEvent.keyDown(cell, { key: 'Enter' })
    await waitFor(() => expect(saves()).toEqual([{ company_id: 1, label: 'Résultat net', period_end_date: '2025-12-31', value: 2_100_500_000 }]))

    // Graphique : seule l'année changée est envoyée, une case reprise vidée ne l'est pas.
    fireEvent.click(screen.getByRole('button', { name: 'Modifier les valeurs : Dépôts' }))
    fireEvent.change(screen.getByRole('textbox', { name: '2024' }), { target: { value: '' } })
    fireEvent.change(screen.getByRole('textbox', { name: '2025' }), { target: { value: '3000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Modifier Dépôts' })).toBeNull())
    expect(saves().slice(1)).toEqual([
      { line_id: 4, period_end_date: '2025-12-31', value: 3_000_000_000 },
      { line_id: 4, period_end_date: '2024-12-31', value: null },
    ])

    // Une année plus ancienne s'ajoute depuis le graphique.
    fireEvent.click(screen.getByRole('button', { name: 'Modifier les valeurs : Résultat net' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Ajouter l’année 2023' }))
    fireEvent.change(screen.getByRole('textbox', { name: '2023' }), { target: { value: '1500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saves().at(-1)).toEqual({ company_id: 1, label: 'Résultat net', period_end_date: '2023-12-31', value: 1_500_000_000 }))

    // Une nouvelle ligne, avec les années affichées.
    fireEvent.click(screen.getByRole('button', { name: '+ Ajouter une ligne' }))
    const form = within(screen.getByRole('form', { name: 'Nouvelle ligne' }))
    fireEvent.change(form.getByLabelText('Nom de la ligne'), { target: { value: 'Coût du risque' } })
    fireEvent.change(form.getByLabelText('2025'), { target: { value: '-700' } })
    fireEvent.click(form.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Nouvelle ligne' })).toBeNull())
    expect(vi.mocked(callApi).mock.calls.find((c) => c[1] === 'save_table')?.[2]).toEqual({
      company_id: 1, unit_multiplier: 1_000_000, periods: ['2025-12-31'], source_report_id: null,
      rows: [{ label: 'Coût du risque', section: 'resultat', value_kind: 'montant', values: [-700] }],
    })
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
