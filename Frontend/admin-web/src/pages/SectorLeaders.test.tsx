import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import { groupBySector, rankCompanies, withoutFundamentals, type LeaderCompany, type LeaderFundamentals } from '../lib/sectorLeaders'
import { bucketUnit, summarize, toBuckets, type LeaderHistoryData } from '../lib/leaderHistory'
import { NO_FILTERS, applyFilters, checkLeader, withScreening } from '../lib/leaderScreening'
import { withAccounts, interimIncome, type AccountsOverview } from '../lib/leaderAccounts'
import { columnsFor } from '../lib/leaderColumns'
import { priceScore, withInsights } from '../lib/leaderInsights'
import type { CompositeScoreRow, LimitStreaks, LiquidityExit, ScreenerRow, ValuationOverview } from '../lib/types'
import { SectorLeaders } from './SectorLeaders'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

const accounts = (score: number | null, over: Partial<LeaderFundamentals> = {}): LeaderFundamentals => ({
  score, roe: 20, income_growth: 5, revenue_growth: 4, net_margin: 10, debt: 0.5, net_debt: 30, autonomy: 40, liquidity: 1.2, per: 12, dividend_yield: 5, period_end: '2025-12-31', outdated: false, ...over,
})
const company = (symbol: string, sector: string, score: number | null, session: number, liquidity = 'Moyenne', fundamentals = accounts(null)): LeaderCompany => ({
  company_id: symbol.charCodeAt(0) * 100 + symbol.charCodeAt(1), symbol, name: `Société ${symbol}`, sector_id: 1, sector, close_price: 1000, volume: 10,
  perf: { session, week: 1, month: 2, quarter: 3, ytd: null }, score, liquidity, fundamentals,
})
const companies = [
  company('SOGC', 'Agriculture', 85.8, -0.06, 'Faible', accounts(40)),
  company('BOAN', 'Banques', 66.9, -0.11, 'Moyenne', accounts(null, { period_end: '2023-12-31', outdated: true })),
  company('PALC', 'Agriculture', 58.4, 0),
  company('NSBC', 'Banques', 51.9, 0.63, 'Moyenne', accounts(90)),
  company('NEUF', 'Banques', null, 4, 'Moyenne', accounts(null, { period_end: null })),
]

const periodResponse = {
  start_session: '2026-07-01', end_session: '2026-09-30', not_listed: ['NEUF'],
  companies: [
    { company_id: companies[0].company_id, performance: -4, start_price: 8000, end_price: 7680, dividends: 0 },
    { company_id: companies[2].company_id, performance: 12.5, start_price: 6000, end_price: 6500, dividends: 250 },
  ],
}

const historyResponse: LeaderHistoryData = {
  dates: ['2026-07-01', '2026-07-02', '2026-07-03', '2026-07-06'], first_available: '2026-07-01',
  sectors: [{ name: 'Agriculture', leaders: [1, 1, 2, 1] }],
  companies: [
    { company_id: 1, symbol: 'SOGC', name: 'SOGB', sector: 'Agriculture', scores: [80, 70, 40, 90] },
    { company_id: 2, symbol: 'PALC', name: 'PALM CI', sector: 'Agriculture', scores: [null, 60, 50, 40] },
  ],
}

const compositeRow = (index: number, composite_score: number, signal_score: number, sector: number): CompositeScoreRow => ({
  company_id: companies[index].company_id, symbol: companies[index].symbol, composite_score, coverage_percent: 90, signal_score,
  signal_label: signal_score > 0 ? 'Achat' : signal_score < 0 ? 'Vente' : 'Neutre',
  sub_scores: { fundamental: 60, technical: 50, momentum: 40, liquidity: 70, sector, market: 80 },
} as CompositeScoreRow)
const compositeResponse = [compositeRow(0, 50, 1, 30), compositeRow(1, 72, -1, 65), compositeRow(3, 64, 0, 50)]
const screenerResponse = [
  { company_id: companies[0].company_id, rsi_14: '75.5' },
  { company_id: companies[1].company_id, rsi_14: '45' },
  { company_id: companies[3].company_id, rsi_14: null },
] as ScreenerRow[]

const position = (percentile: number) => ({ percentile, median: 1, min: 1, max: 1, sessions: 200 })
const identity = (index: number) => ({ company_id: companies[index].company_id, symbol: companies[index].symbol, name: companies[index].name, sector: companies[index].sector })
const exchanges = { liquidity: 'Moyenne', median_turnover: 100, avg_turnover: 100, zero_volume_days: 0, sessions: 30 }
const valuationResponse = {
  first_date: '2025-01-02', last_date: '2026-12-24',
  rows: [
    { ...identity(0), per: 14, per_history: position(90), per_vs_sector_percent: 40, yield_percent: 125, yield_history: position(99) },
    { ...identity(1), per: 8, per_history: position(10), per_vs_sector_percent: -20, yield_percent: 6, yield_history: position(75) },
    { ...identity(3), per: null, per_history: null, per_vs_sector_percent: null, yield_percent: 5, yield_history: position(80) },
  ],
} as ValuationOverview
const limitResponse = {
  last_session: '2026-12-30', sessions: 21, summary: { up: { count: 0, average_next_percent: null, positive_next_percent: null }, down: { count: 0, average_next_percent: null, positive_next_percent: null } },
  streaks: [
    { ...identity(0), direction: 'up', sessions: 2, active: true, cumulative_percent: 15.56, volume_ratio: 0.2, start_date: '2026-12-29', end_date: '2026-12-30' },
    { ...identity(1), direction: 'down', sessions: 1, active: false, start_date: '2026-12-10', end_date: '2026-12-10' },
    { ...identity(1), direction: 'up', sessions: 1, active: false, start_date: '2026-12-10', end_date: '2026-12-10' },
  ],
} as unknown as LimitStreaks
const exitResponse = {
  amount: 1_000_000, participation_percent: 20,
  rows: [{ ...identity(0), ...exchanges, days_to_exit: 11 }, { ...identity(1), ...exchanges, days_to_exit: 1 }, { ...identity(3), ...exchanges, days_to_exit: null }],
} as LiquidityExit

const accountLine = (label: string, values: Record<string, number>, section = 'resultat') => ({
  id: 1, label, section, value_kind: 'montant', sort_order: 1,
  values: Object.entries(values).map(([period_end_date, value]) => ({ period_end_date, value, source: 'rapport', source_report_id: 9 })),
})
const accountsResponse = {
  companies: [{
    company_id: companies[3].company_id, norm: '', annual: '2025-12-31', interim: '2026-06-30', annual_report_id: 9, interim_report_id: null,
    periods: ['2024-12-31', '2025-06-30', '2025-12-31', '2026-06-30'],
    lines: [
      accountLine("Chiffre d'affaires", { '2024-12-31': 1_000e6, '2025-12-31': 1_200e6 }),
      accountLine('Résultat Net', { '2024-12-31': 100e6, '2025-12-31': 80e6, '2025-06-30': 40e6, '2026-06-30': 50e6 }),
      accountLine('Capitaux propres', { '2025-12-31': 400e6 }, 'bilan'), accountLine('Total bilan', { '2025-12-31': 4_000e6 }, 'bilan'),
    ],
  }],
  reports: [{ id: 9, title: 'NSIA : Etats financiers 2025', report_type: 'etats_financiers', publish_date: '2026-04-30' }],
} as AccountsOverview

beforeEach(() => {
  localStorage.setItem('brvm_period', JSON.stringify({ startDate: '2026-06-28', endDate: '2026-09-30' }))
  vi.mocked(callApi).mockImplementation(async (endpoint, action) => endpoint === 'api_composite_score.php' ? compositeResponse : endpoint === 'api_screener.php' ? screenerResponse : endpoint === 'api_market_insights.php' ? (action === 'valuation_overview' ? valuationResponse : action === 'limit_streaks' ? limitResponse : exitResponse) : endpoint === 'api_chart_analysis.php' ? [] : action === 'period' ? periodResponse : action === 'history' ? historyResponse : action === 'accounts' ? accountsResponse : ({
    session_date: '2026-12-30', computed_at: 1798627775, companies,
    changes: [{ id: 2, sector: null, symbol: 'SOGC', previous_symbol: 'STAC', score: 85.8, changed_at: 1798627775 }],
  }))
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

const show = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter><SectorLeaders /></MemoryRouter>
    </QueryClientProvider>,
  )

it('classe les secteurs selon leur meilleure société et calcule la médiane', () => {
  const groups = groupBySector(rankCompanies(companies, 'score'), 'score')
  expect(groups.map((g) => [g.name, g.companies[0].symbol])).toEqual([['Agriculture', 'SOGC'], ['Banques', 'BOAN']])
  expect(groups[1].median).toBeCloseTo(59.4)
})

it('ne classe pas une société sans valeur pour le critère choisi', () => {
  expect(rankCompanies(companies, 'score').map((c) => c.symbol)).not.toContain('NEUF')
  expect(rankCompanies(companies, 'session')[0].symbol).toBe('NEUF')
  expect(rankCompanies(companies, 'ytd')).toEqual([])
})

it('désigne la meilleure société, et la remplace quand on exige une liquidité moyenne', async () => {
  show()
  const hero = await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  expect(within(hero).getByText('SOGC')).toBeTruthy()
  expect(within(hero).getByText(/Titre peu échangé/)).toBeTruthy()
  fireEvent.keyDown(screen.getByLabelText(/^Liquidité/), { key: 'ArrowDown' })
  fireEvent.click(screen.getByText('Au moins moyenne'))
  expect(within(hero).getByText('BOAN')).toBeTruthy()
})

it('change de leader avec la durée et liste les changements de tête', async () => {
  show()
  const hero = await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  fireEvent.click(screen.getByRole('button', { name: 'Séance' }))
  expect(within(hero).getByText('NEUF')).toBeTruthy()
  expect(within(hero).getByText('+4 %')).toBeTruthy()
  expect(screen.getByText('Toute la cote')).toBeTruthy()
})

it('mesure entre deux dates : autre leader, séances réelles affichées, société non cotée signalée', async () => {
  show()
  const hero = await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  expect(vi.mocked(callApi)).not.toHaveBeenCalledWith('api_sector_leaders.php', 'period', expect.anything())
  fireEvent.click(screen.getByRole('button', { name: 'Entre deux dates' }))
  expect(await screen.findByText(/clôture du 1 juillet 2026 à celle du 30 septembre 2026.*non classé : NEUF/)).toBeTruthy()
  expect(vi.mocked(callApi)).toHaveBeenCalledWith('api_sector_leaders.php', 'period', { start_date: '2026-06-28', end_date: '2026-09-30' })
  const best = screen.getByRole('region', { name: 'Meilleure société de la cote' })
  expect(within(best).getByText('PALC')).toBeTruthy()
  expect(within(best).getByText('+12,5 %')).toBeTruthy()
  expect(hero).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Banques' })).toBeNull()
})

it('dates inversées : aucun classement, et une consigne', async () => {
  localStorage.setItem('brvm_period', JSON.stringify({ startDate: '2026-09-30', endDate: '2026-09-30' }))
  show()
  await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  fireEvent.click(screen.getByRole('button', { name: 'Entre deux dates' }))
  expect(screen.getByText(/date de début antérieure/)).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Meilleure société de la cote' })).toBeNull()
})

it('classe selon les fondamentaux, puis selon la moyenne des deux notes', async () => {
  show()
  await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  fireEvent.click(screen.getByRole('button', { name: 'Fondamentaux' }))
  const hero = screen.getByRole('region', { name: 'Meilleure société de la cote' })
  expect(within(hero).getByText('NSBC')).toBeTruthy()
  expect(within(hero).getByText('90 / 100')).toBeTruthy()
  expect(screen.getAllByRole('columnheader', { name: 'ROE' })[0]).toBeTruthy()
  expect(screen.getByText(/Non classées : BOAN \(comptes de 2023\), NEUF \(comptes annuels non analysés\), PALC \(comptes incomplets\)/)).toBeTruthy()
  // NSBC (51,9 + 90) / 2 = 71 ; SOGC (85,8 + 40) / 2 = 62,9.
  expect(rankCompanies(companies, 'combined').map((c) => c.symbol)).toEqual(['NSBC', 'SOGC'])
  expect(withoutFundamentals(companies)).toHaveLength(3)
})

it('colonne Bénéfice : dit « retrouvé » ou « encore en perte » après une année de perte', () => {
  const text = (over: Partial<LeaderFundamentals>) =>
    columnsFor('fundamentals').find((c) => c.label === 'Bénéfice')!.value(company('NEIC', 'Distribution', 50, 0, 'Moyenne', accounts(74, over)))
  expect(text({ income_growth: null, after_loss: 'profit' })).toBe('retrouvé')
  expect(text({ income_growth: null, after_loss: 'loss' })).toBe('encore en perte')
  expect(text({ income_growth: null })).toBe('—')
  expect(text({ after_loss: null })).toContain('5')
})

it('colonne PER : dit « perte » pour une société déficitaire, un tiret si le PER est seulement inconnu', () => {
  const text = (over: Partial<LeaderFundamentals>) =>
    columnsFor('fundamentals').find((c) => c.label === 'PER')!.value(company('STAC', 'Industrie', 50, 0, 'Moyenne', accounts(30, over)))
  expect(text({ per: null, loss: true })).toBe('perte')
  expect(text({ per: null, loss: false })).toBe('—')
})

it('gain exceptionnel : alerte au-delà du quart du résultat net, bénéfice ou perte, et marque dans le tableau', async () => {
  const read = (net: number, gain: number) => {
    const found = accountsResponse.companies[0]
    const lines = [accountLine('Résultat net', { '2025-12-31': net }), accountLine('Résultat hors activités ordinaires', { '2025-12-31': gain })]
    return withAccounts([companies[3]], { ...accountsResponse, companies: [{ ...found, lines } as typeof found] })[0]
  }
  expect(checkLeader(read(200e6, 112e6)).warnings).toContain('bénéfice 2025 en partie exceptionnel (gain avant impôt égal à 56 % du bénéfice net)')
  expect(checkLeader(read(-100e6, 500e6)).warnings).toContain('perte 2025 réduite par un gain exceptionnel')
  for (const gain of [40e6, -150e6]) expect(read(200e6, gain).accounts!.exceptional).toBeNull()

  accountsResponse.companies[0].lines.push(accountLine('Résultat hors activités ordinaires', { '2025-12-31': 60e6 }) as (typeof accountsResponse.companies)[0]['lines'][0])
  try {
    show()
    await screen.findByRole('region', { name: 'Meilleure société de la cote' })
    expect(screen.queryByText('! exceptionnel')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Fondamentaux' }))
    expect(await within(screen.getByRole('region', { name: 'Banques' })).findByText('! exceptionnel')).toBeTruthy()
  } finally {
    accountsResponse.companies[0].lines.pop()
  }
})

it('historique : compte les séances en tête, la plus longue série et la note moyenne', () => {
  const [sector] = summarize(historyResponse)
  expect(sector.spells).toEqual([{ company_id: 1, from: 0, to: 1 }, { company_id: 2, from: 2, to: 2 }, { company_id: 1, from: 3, to: 3 }])
  expect(sector.companies.map((c) => [c.symbol, c.led, c.share, c.longest, c.average])).toEqual([['SOGC', 3, 75, 2, 70], ['PALC', 1, 25, 1, 50]])
  expect(sector.current?.symbol).toBe('SOGC')
})

it('historique : séances en tête regroupées par semaine ou par mois', () => {
  const [{ spells }] = summarize(historyResponse)
  const read = (unit: 'week' | 'month') => toBuckets(historyResponse.dates, spells, unit).map((b) => [b.start, b.end, b.sessions, [...b.led]])
  // Le 6 juillet 2026 est un lundi : nouvelle semaine, même mois.
  expect(read('week')).toEqual([['2026-07-01', '2026-07-03', 3, [[1, 2], [2, 1]]], ['2026-07-06', '2026-07-06', 1, [[1, 1]]]])
  expect(read('month')).toEqual([['2026-07-01', '2026-07-06', 4, [[1, 3], [2, 1]]]])
  expect([bucketUnit(Array(22).fill('')), bucketUnit(Array(130).fill(''))]).toEqual(['week', 'month'])
})

it('onglet Historique : demande la période choisie et affiche une carte par secteur', async () => {
  show()
  fireEvent.click(screen.getByRole('tab', { name: 'Historique' }))
  const card = await screen.findByRole('region', { name: 'Agriculture' })
  expect(vi.mocked(callApi)).toHaveBeenCalledWith('api_sector_leaders.php', 'history', { start_date: '2026-06-28', end_date: '2026-09-30' })
  expect(within(card).getByText(/2 changements de leader · en tête à la fin : SOGC/)).toBeTruthy()
  expect(screen.getByText(/4 séances, du 1 juillet 2026 au 6 juillet 2026.*commence le 1 juillet 2026/)).toBeTruthy()
})

it('filtres du Screener : signal, RSI, liquidité et secteur se cumulent', () => {
  const screened = withScreening(companies, screenerResponse, compositeResponse)
  const kept = (filters: Partial<typeof NO_FILTERS>) => applyFilters(screened, { ...NO_FILTERS, ...filters }).map((c) => c.symbol)
  expect(kept({})).toHaveLength(5)
  expect(kept({ signal: 'buy' })).toEqual(['SOGC'])
  expect(kept({ signal: 'not_sell' })).toEqual(['SOGC', 'NSBC'])
  expect(kept({ rsi: 'high' })).toEqual(['SOGC'])
  expect(kept({ rsi: 'normal' })).toEqual(['BOAN'])
  expect(kept({ liquidity: 'Moyenne' })).not.toContain('SOGC')
  expect(kept({ sector: 'Banques', signal: 'buy' })).toEqual([])
})

it('points à vérifier : rien sans donnée, forces et alertes sinon', () => {
  const [sogc, boan] = withScreening(companies, screenerResponse, compositeResponse)
  expect(checkLeader(sogc)).toEqual({
    strengths: ['signal d’achat', 'cours stable'],
    warnings: ['déjà beaucoup monté (RSI élevé)', 'plus chère que son secteur', 'peu échangée'],
  })
  expect(checkLeader(boan)).toEqual({ strengths: ['moins chère que son secteur', 'cours stable'], warnings: ['signal de vente'] })
  expect(checkLeader(companies[4])).toEqual({ strengths: [], warnings: [] })
})

it('score composite : même période que le Screener, ses dimensions, et analyse IA des leaders', async () => {
  show()
  await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  fireEvent.click(screen.getByRole('button', { name: 'Score composite' }))
  const hero = screen.getByRole('region', { name: 'Meilleure société de la cote' })
  expect(await within(hero).findByText('BOAN')).toBeTruthy()
  expect(vi.mocked(callApi)).toHaveBeenCalledWith('api_composite_score.php', 'compute', { start_date: '2026-06-28', end_date: '2026-09-30' })
  expect(screen.getAllByRole('columnheader', { name: 'Momentum' })).toHaveLength(2)
  expect(screen.getByRole('group', { name: 'Points à vérifier pour BOAN' })).toBeTruthy()
  expect(screen.getByText(/pour les 2 sociétés en tête : SOGC, BOAN/)).toBeTruthy()
})

it('Analyses BRVM : note de prix, dividende exceptionnel ignoré, société sans PER non notée', () => {
  const all = withInsights(withScreening(companies, screenerResponse, compositeResponse), valuationResponse, limitResponse, exitResponse)
  // SOGC : (10 + 30) / 2, le rendement de 125 % est écarté ; BOAN : (90 + 75 + 65) / 3.
  expect(all.map((c) => priceScore(c))).toEqual([20, expect.closeTo(76.67, 1), null, null, null])
  const filter = (exit: '1' | '20') => applyFilters(all, { ...NO_FILTERS, exit }).map((c) => c.symbol)
  expect(filter('1')).toEqual(['BOAN'])
  expect(filter('20')).toEqual(['SOGC', 'BOAN'])
  expect(checkLeader(all[0]).warnings).toEqual([
    'déjà beaucoup monté (RSI élevé)', 'plus chère que son secteur', 'PER élevé pour ce titre', 'rendement gonflé par un dividende exceptionnel',
    'bloquée à sa limite de hausse (+15,6 % en 2 séances, sur très peu d’échanges)', 'environ 11 séances pour revendre',
  ])
  expect(checkLeader(all[1])).toEqual({
    strengths: ['moins chère que son secteur', 'cours stable', 'PER bas pour ce titre', 'revente possible en une séance'],
    warnings: ['signal de vente', '2 séances à la limite de ±7,5 % en un mois'],
  })
  expect(checkLeader(all[3]).warnings).toContain('échanges trop rares pour revendre')
})

it('prix attractif : classement, sociétés non classées et temps de revente recalculé avec le montant', async () => {
  show()
  await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  fireEvent.click(screen.getByRole('button', { name: 'Prix attractif' }))
  const hero = await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  expect(await within(hero).findByText('BOAN')).toBeTruthy()
  expect(await screen.findByText(/faute de PER.*: NEUF, NSBC, PALC/)).toBeTruthy()
  expect(screen.getByText(/À la limite de ±7,5 % à la dernière séance/)).toBeTruthy()
  const amount = screen.getByLabelText(/^Montant que tu veux placer/)
  fireEvent.change(amount, { target: { value: '5000000' } })
  fireEvent.blur(amount)
  expect(vi.mocked(callApi)).toHaveBeenCalledWith('api_market_insights.php', 'liquidity_exit', { amount: 5_000_000, participation_percent: 20 })
})

it('exporte en Markdown depuis les deux onglets', async () => {
  const files: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(this.download) })
  URL.createObjectURL = vi.fn(() => 'blob:test')
  URL.revokeObjectURL = vi.fn()
  show()
  fireEvent.click(screen.getByText('Historique'))
  fireEvent.click(screen.getByRole('button', { name: 'Exporter (Markdown, PDF)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Télécharger en Markdown' }))
  await screen.findByText('Fichier téléchargé.')
  expect(files).toEqual(['leaders_par_secteur_BRVM_2026-06-28_2026-09-30.md'])
})

it('comptes : mêmes ratios et points à retenir que Fondamentaux, rapport d’origine, période publiée depuis', async () => {
  const [bank] = withAccounts([companies[3]], accountsResponse)
  expect(bank.accounts!.annual.rows.find((r) => r.label === 'Autonomie financière (%)')?.current).toBe(10)
  expect(interimIncome(bank)).toEqual({ label: 'fin juin 2026', loss: false, growth: 25 })
  expect(withAccounts(companies, undefined)).toBe(companies)

  show()
  await screen.findByRole('region', { name: 'Meilleure société de la cote' })
  fireEvent.click(screen.getByRole('button', { name: 'Fondamentaux' }))
  const card = screen.getByRole('region', { name: 'Banques' })
  expect(await within(card).findByText('+25 % (juin 2026)')).toBeTruthy()
  expect(within(card).getByRole('list', { name: 'À retenir des comptes 2025 de NSBC' }).textContent).toMatch(/ne financent que 10 % du bilan/)
  fireEvent.click(within(card).getByRole('button', { name: 'Voir les comptes 2025 de NSBC' }))
  expect(screen.getByRole('region', { name: 'Exercice 2025' }).textContent).toMatch(/Marge nette \(%\)6,67 %10 %−3,3 pt/)
  expect(screen.getByRole('region', { name: 'Depuis : fin juin 2026' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Voir ou corriger dans Fondamentaux' }).getAttribute('href')).toBe('/company?symbol=NSBC&tab=fondamentaux&vue=comparaison')
  fireEvent.click(screen.getByRole('button', { name: 'Lire le rapport : Etats financiers 2025' }))
  expect(vi.mocked(callApi)).toHaveBeenCalledWith('api_reports.php', 'get', { id: 9 })
})
