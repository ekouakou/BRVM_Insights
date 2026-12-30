import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanyMarketFactors } from '../components/CompanyMarketFactors'
import { CompanyNews } from '../components/CompanyNews'
import { CompanySectorFactors } from '../components/CompanySectorFactors'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import type { FactorExposure, MarketFactor } from '../lib/types'
import { MarketFactors } from './MarketFactors'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

const factor = (over: Partial<MarketFactor>): MarketFactor => ({
  code: 'CAOUTCHOUC', name: 'Caoutchouc naturel TSR20', category: 'matiere_premiere', unit: 'USD/kg', frequency: 'mensuel',
  source_name: 'Banque mondiale', description: null, last_value: 2.42, last_date: '2026-11-01', last_synced_at: null,
  change_1m_percent: -5.1, change_3m_percent: 8.04, change_12m_percent: 41.52, change_3m_xof_percent: 13.22, change_12m_xof_percent: 50,
  series: [{ month: '2026-10', value: 2.55, value_xof: 1530 }, { month: '2026-11', value: 2.42, value_xof: 1480 }], decisions: [], news_count: 4,
  ...over,
})
const exposure = (over: Partial<FactorExposure>): FactorExposure => ({
  company_id: 41, symbol: 'SPHC', company_name: 'SAPH', factor_code: 'CAOUTCHOUC', factor_name: 'Caoutchouc naturel TSR20', role: 'revenu',
  direction: 1, rationale: 'Le caoutchouc est vendu au cours mondial.', change_3m_percent: 13.22, change_12m_percent: 50, pressure: 'favorable',
  correlation: null, best_lag: 1, best_correlation: { r: -0.53, n: 23, significant: true }, company_news_count: 2, factor_news_count: 4,
  ...over,
})
const news = [{ id: 1, source: 'sika_finance', title: 'Sonatel réagit à la sanction', url: 'https://exemple.test/a', published_at: '2026-12-28 10:41:12', symbols: ['SNTS'], factors: [] }]

const RESPONSES: Record<string, unknown> = {
  'api_market_factors.php:overview': {
    factors: [
      factor({}),
      factor({ code: 'BCEAO_TAUX_MIN', name: 'Taux directeur BCEAO', category: 'taux', unit: '%', frequency: 'decision', last_value: 3, last_date: '2026-03-16', series: [], decisions: [{ date: '2026-03-16', value: 3 }] }),
      factor({ code: 'USD_XOF', name: 'Dollar américain', category: 'change', unit: 'FCFA', frequency: 'quotidien', last_value: 613.33, last_date: '2026-12-24', change_3m_percent: 6.8, news_count: 0 }),
    ],
    exposures: [
      exposure({ company_id: 11, symbol: 'CABC', factor_code: 'CUIVRE', factor_name: 'Cuivre', role: 'cout', direction: -1, change_3m_percent: -1, pressure: 'neutre', best_lag: 1, best_correlation: { r: 0.44, n: 23, significant: false } }),
      exposure({}),
      exposure({ company_id: 37, symbol: 'SLBC', factor_code: 'SUCRE', factor_name: 'Sucre', role: 'cout', direction: -1, change_3m_percent: 7.55, pressure: 'defavorable', best_lag: null, best_correlation: null }),
    ],
  },
  'api_market_factors.php:news': news,
  'api_market_factors.php:history': {
    factor: { code: 'CAOUTCHOUC', name: 'Caoutchouc naturel TSR20', category: 'matiere_premiere', unit: 'USD/kg', frequency: 'mensuel', source_name: 'Banque mondiale' },
    decisions: [], news_by_month: [{ month: '2026-12', count: 3 }], stats_unit: 'FCFA/kg',
    series: [
      { month: '2026-10', value: 2.55, value_xof: 1493, stock: 7000, factor_index: 100, stock_index: 100 },
      { month: '2026-11', value: 2.42, value_xof: 1435, stock: 7764, factor_index: 96.1, stock_index: 110.9 },
    ],
    stats: {
      months: 24, first_month: '2024-12', last_month: '2026-11', last: 1435, mean: 1138, min: { value: 917, month: '2025-06' }, max: { value: 1493, month: '2026-10' },
      percentile: 96, change_percent: 15.2, volatility_percent: 19.7, best_month: { month: '2026-10', percent: 8.7 }, worst_month: { month: '2025-04', percent: -16.8 },
      max_drawdown: { percent: -27.6, peak_month: '2025-02', trough_month: '2025-06' },
    },
    company: { company_id: 41, symbol: 'SPHC', name: 'SAPH', stats: null, best_lag: 1, lags: { 0: { r: -0.34, n: 22, significant: false }, 1: { r: -0.53, n: 23, significant: true }, 2: null, 3: null } },
  },
  'api_market_factors.php:company': { exposures: [exposure({})], news },
  'api_market_factors.php:refresh': { dollar: { ok: true, count: 60, message: '60 cours du dollar à jour' }, taux_bceao: { ok: false, count: 0, message: 'BCEAO injoignable' } },
  'api_companies.php:list': [{ company_id: 39, symbol: 'SNTS', name: 'Sonatel' }, { company_id: 41, symbol: 'SPHC', name: 'SAPH' }],
}

beforeEach(() => {
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation(async (endpoint, action) => RESPONSES[`${endpoint}:${action}`] as never)
})
afterEach(cleanup)

const show = (ui: ReactNode, url = '/market-factors') =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

/** L'écran a deux tableaux (taux et change, puis matières premières) : la ligne du caoutchouc, où qu'elle soit. */
const rubberRow = async () => (await screen.findAllByRole('row')).find((r) => r.textContent?.includes('Caoutchouc naturel TSR20'))!

it('facteurs : taux, dollar et matières premières avec les sociétés exposées', async () => {
  show(<MarketFactors />)
  const row = await rubberRow()
  expect(row.textContent).toContain('Caoutchouc naturel TSR20')
  expect(row.textContent).toContain('+13.2%')
  expect(row.textContent).toContain('SPHC')
  // Le taux et le dollar sont à la fois dans les tuiles du haut et dans leur tableau.
  expect(screen.getAllByText('3 %').length).toBeGreaterThan(0)
  expect(screen.getAllByText(/depuis le 16\/03\/2026/).length).toBeGreaterThan(0)
  expect(screen.getAllByText('+6.8%').length).toBeGreaterThan(0)
})

it('sociétés exposées : les pressions défavorables en premier, lien observé affiché sans le surinterpréter', async () => {
  show(<MarketFactors />, '/market-factors?tab=societes')
  const rows = within(await screen.findByRole('table')).getAllByRole('row')
  expect(rows[1].textContent).toContain('SLBC')
  expect(rows[1].textContent).toContain('Vent contraire')
  expect(rows[1].textContent).toContain('Historique trop court')
  expect(rows[2].textContent).toContain('SPHC')
  expect(rows[2].textContent).toContain('Contraire au sens attendu')
  expect(rows[3].textContent).toContain('Aucun lien net (23 mois)')
})

it('actualité : liens vers l’éditeur et société rattachée', async () => {
  show(<MarketFactors />, '/market-factors?tab=actualite')
  const link = await screen.findByRole('link', { name: 'Sonatel réagit à la sanction' })
  expect(link.getAttribute('href')).toBe('https://exemple.test/a')
  expect(link.getAttribute('rel')).toContain('noopener')
  expect(screen.getByText('SNTS')).toBeTruthy()
  expect(screen.getByText('28/12/2026 10:41')).toBeTruthy()
})

it('chaque donnée mène à son actualité : lien filtré avec le nombre d’articles, texte seul s’il n’y en a pas', async () => {
  show(<MarketFactors />)
  const row = await rubberRow()
  expect(within(row).getByRole('link', { name: 'Actualité (4)' }).getAttribute('href')).toBe('/market-factors?tab=actualite&factor=CAOUTCHOUC')
  expect(screen.getByRole('link', { name: 'Actualité des taux BCEAO (4)' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: /Actualité du dollar/ })).toBeNull()
  expect(screen.getByText('Actualité du dollar (0)')).toBeTruthy()
})

it('sociétés exposées : un lien vers la presse de la société et un vers celle du facteur', async () => {
  show(<MarketFactors />, '/market-factors?tab=societes')
  const row = within(await screen.findByRole('table')).getAllByRole('row')[2]
  expect(within(row).getByRole('link', { name: 'SPHC (2)' }).getAttribute('href')).toBe('/market-factors?tab=actualite&company=SPHC')
  expect(within(row).getByRole('link', { name: 'Caoutchouc naturel TSR20 (4)' }).getAttribute('href')).toBe('/market-factors?tab=actualite&factor=CAOUTCHOUC')
})

it('actualité : les filtres de l’adresse sont transmis au serveur', async () => {
  show(<MarketFactors />, '/market-factors?tab=actualite&company=SNTS&factor=CACAO')
  await screen.findByRole('link', { name: 'Sonatel réagit à la sanction' })
  expect(vi.mocked(callApi).mock.calls.filter((c) => c[1] === 'news').at(-1)?.[2]).toEqual({ company_id: 39, factor_code: 'CACAO', limit: 100 })
})

it('historique : statistiques de la période, société exposée comparée par défaut, corrélation par délai', async () => {
  show(<MarketFactors />, '/market-factors?tab=historique')
  expect(await screen.findByText('96 %')).toBeTruthy()
  expect(screen.getByText('+15.2%')).toBeTruthy()
  expect(screen.getByText('-27.6%')).toBeTruthy()
  expect(screen.getByText(/Plus forte baisse — 02\/2025 à 06\/2025/)).toBeTruthy()
  expect(vi.mocked(callApi).mock.calls.filter((c) => c[1] === 'history').at(-1)?.[2]).toEqual({ factor_code: 'CAOUTCHOUC', company_id: 41, months: 24 })
  const rows = within(screen.getByRole('table')).getAllByRole('row')
  expect(rows[1].textContent).toContain('Pas de lien net')
  expect(rows[2].textContent).toContain('Le cours évolue à l’inverse — lien le plus fort')
  expect(rows[3].textContent).toContain('Historique trop court')
  expect(screen.getByRole('link', { name: 'Lire les articles (3)' })).toBeTruthy()
})

// Seule une société exposée au facteur peut être demandée : SPHC l'est au caoutchouc.
it('historique : facteur et période demandés dans l’adresse', async () => {
  show(<MarketFactors />, '/market-factors?tab=historique&factor=CAOUTCHOUC&months=0&company=SPHC')
  await screen.findByText('96 %')
  expect(vi.mocked(callApi).mock.calls.filter((c) => c[1] === 'history').at(-1)?.[2]).toEqual({ factor_code: 'CAOUTCHOUC', company_id: 41, months: 0 })
})

it('actualiser : le résultat de chaque source est affiché, échec compris', async () => {
  show(<MarketFactors />)
  fireEvent.click(await screen.findByRole('button', { name: 'Actualiser les sources' }))
  expect(await screen.findByText(/BCEAO injoignable/)).toBeTruthy()
  expect(screen.getByText(/60 cours du dollar à jour/)).toBeTruthy()
  await waitFor(() => expect(vi.mocked(callApi).mock.calls.filter((c) => c[1] === 'overview').length).toBe(2))
})

it('fiche entreprise : facteur et pression de la société', async () => {
  show(<CompanyMarketFactors companyId={41} />)
  expect(await screen.findByText('▲ Vent porteur')).toBeTruthy()
  expect(screen.getByText(/\+13.2% en 3 mois/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Actualité (4)' }).getAttribute('href')).toBe('/market-factors?tab=actualite&factor=CAOUTCHOUC')
  expect(vi.mocked(callApi).mock.calls[0][2]).toEqual({ company_id: 41 })
})

it('fiche entreprise : actualités et communiqués de la société, séparés, avec « Voir plus »', async () => {
  const articles = Array.from({ length: 12 }, (_, i) => ({ ...news[0], id: 100 + i, title: `Article ${i + 1}`, published_at: `2026-12-${String(28 - i).padStart(2, '0')} 16:04:00` }))
  RESPONSES['api_market_factors.php:news'] = [
    ...articles,
    { ...news[0], id: 200, source: 'sika_communique', title: 'SONATEL : Communique de Presse', url: 'https://exemple.test/docs/c.pdf', published_at: '2026-12-08 00:00:00' },
  ]
  show(<CompanyNews companyId={39} />)
  expect(await screen.findByText('Actualités (12)')).toBeTruthy()
  expect(screen.getByText('Communiqués (1)')).toBeTruthy()
  expect(screen.getByText('28/12/2026 16:04')).toBeTruthy()
  // Un communiqué n'a qu'une date : pas d'heure inventée.
  expect(screen.getByText('08/12/2026')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'SONATEL : Communique de Presse' }).getAttribute('href')).toBe('https://exemple.test/docs/c.pdf')
  expect(screen.getByRole('link', { name: 'Article 10' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Article 11' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Voir plus (2 restants)' }))
  expect(screen.getByRole('link', { name: 'Article 12' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Voir plus/ })).toBeNull()
  expect(vi.mocked(callApi).mock.calls[0].slice(0, 3)).toEqual(['api_market_factors.php', 'news', { company_id: 39, limit: 1000 }])
})

it('fiche entreprise : facteurs du secteur, sociétés du même métier et presse du secteur', async () => {
  const sectorFactor = { role: 'cout', direction: -1, rationale: 'Les engrais sont un poste de coût.', change_3m_points: null, pressure: 'defavorable' }
  RESPONSES['api_market_factors.php:sector'] = {
    company: { company_id: 41, symbol: 'SPHC', name: 'SAPH' },
    sector: { id: 4, name: 'Agriculture' },
    factors: [
      { ...factor({}), ...sectorFactor, role: 'revenu', direction: 1, rationale: 'Première production des plantations.', pressure: 'favorable' },
      { ...factor({ code: 'BCEAO_TAUX_MIN', name: 'Taux directeur BCEAO', category: 'taux', unit: '%', frequency: 'decision', last_value: 3, last_date: '2026-03-16', series: [], news_count: 0 }), ...sectorFactor, change_3m_points: 0, pressure: 'neutre' },
    ],
    peers: [{ company_id: 41, symbol: 'SPHC', name: 'SAPH' }, { company_id: 42, symbol: 'SOGC', name: 'SOGB' }],
    exposures: [exposure({}), exposure({ company_id: 42, symbol: 'SOGC', company_name: 'SOGB', factor_code: 'HUILE_PALME', factor_name: 'Huile de palme', pressure: 'neutre' })],
    news: [{ ...news[0], id: 9, title: 'Le caoutchouc repart', symbols: [], factors: ['CAOUTCHOUC'] }],
  }
  show(<CompanySectorFactors companyId={41} />)
  expect(await screen.findByText('Ce qui pèse sur le secteur Agriculture')).toBeTruthy()
  const rubber = screen.getByRole('button', { name: 'Caoutchouc naturel TSR20' }).closest('tr') as HTMLElement
  expect(within(rubber).getByText('▲ Vent porteur')).toBeTruthy()
  expect(within(rubber).getByText(/\+13.2% en 3 mois, \+50.0% en 12 mois \(en FCFA\)/)).toBeTruthy()
  const rate = screen.getByText('Taux directeur BCEAO').closest('tr') as HTMLElement
  expect(within(rate).getByText('Inchangé depuis 3 mois')).toBeTruthy()
  expect(within(rate).getByText(/depuis le 16\/03\/2026/)).toBeTruthy()
  // La société elle-même n'est pas listée parmi ses concurrentes.
  const peers = screen.getByText('Autres sociétés cotées du secteur Agriculture').closest('section, div') as HTMLElement
  expect(screen.getAllByRole('link', { name: 'SOGC' })[0].getAttribute('href')).toBe('/company?symbol=SOGC&tab=facteurs')
  expect(screen.queryByRole('link', { name: 'SPHC' })).toBeNull()
  expect(peers).toBeTruthy()
  expect(screen.getByText('Huile de palme')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Le caoutchouc repart' })).toBeTruthy()
  expect(vi.mocked(callApi).mock.calls[0].slice(0, 3)).toEqual(['api_market_factors.php', 'sector', { company_id: 41 }])
})

it('fiche entreprise : société sans secteur, dit clairement', async () => {
  RESPONSES['api_market_factors.php:sector'] = { company: { company_id: 5, symbol: 'XXXX', name: 'Sans secteur' }, sector: null, factors: [], peers: [], exposures: [], news: [] }
  show(<CompanySectorFactors companyId={5} />)
  expect(await screen.findByText(/rangée dans aucun secteur/)).toBeTruthy()
})

it('actualité : la copie enregistrée d’un article se lit dans l’application, extrait signalé', async () => {
  RESPONSES['api_market_factors.php:news'] = [
    { ...news[0], content_status: 'ok', has_content: true, is_partial: true },
    { ...news[0], id: 2, title: 'Article sans copie', content_status: 'echec', has_content: false },
  ]
  RESPONSES['api_market_factors.php:article'] = { ...news[0], has_content: true, is_partial: true, content_stored_at: '2026-12-28 14:51:51', content: 'Sonatel a reçu notification de la décision.\n\nElle prend acte.' }
  show(<MarketFactors />, '/market-factors?tab=actualite')
  fireEvent.click(await screen.findByRole('button', { name: 'Lire l’extrait enregistré' }))
  expect(await screen.findByText('Elle prend acte.')).toBeTruthy()
  expect(screen.getByText(/seul l'extrait public a pu être enregistré/)).toBeTruthy()
  expect(screen.getByText(/copie enregistrée le 2026-12-28/)).toBeTruthy()
  expect(vi.mocked(callApi).mock.calls.find((c) => c[1] === 'article')?.[2]).toEqual({ id: 1 })
  expect(screen.getByRole('button', { name: 'Texte non récupéré — le saisir' })).toBeTruthy()
})

it('actualité : le texte d’un article se corrige à la main et se relève à nouveau, avec confirmation s’il a été corrigé', async () => {
  const stored = { ...news[0], content_status: 'ok', has_content: true, is_partial: true, content: 'Extrait public.' }
  RESPONSES['api_market_factors.php:news'] = [stored]
  RESPONSES['api_market_factors.php:article'] = stored
  RESPONSES['api_market_factors.php:article_update'] = { ...stored, is_partial: false, is_manual: true, content_updated_at: '2026-12-28 15:10:00', symbols: ['SNTS', 'ORAC'], content: 'Texte complet collé.' }
  show(<MarketFactors />, '/market-factors?tab=actualite')
  fireEvent.click(await screen.findByRole('button', { name: 'Lire l’extrait enregistré' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier le texte' }))
  fireEvent.change(screen.getByLabelText(/Texte de l'article/), { target: { value: 'Texte complet collé.' } })
  fireEvent.click(screen.getByLabelText(/n'est qu'un extrait/))
  fireEvent.change(screen.getByLabelText(/Sociétés rattachées/), { target: { value: 'snts, orac' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le texte' }))
  expect(await screen.findByText('Texte enregistré.')).toBeTruthy()
  expect(vi.mocked(callApi).mock.calls.find((c) => c[1] === 'article_update')?.[2]).toEqual({ id: 1, content: 'Texte complet collé.', is_partial: false, symbols: ['SNTS', 'ORAC'] })
  expect(screen.getByText('Texte complet collé.')).toBeTruthy()
  expect(screen.getByText(/corrigée à la main le 2026-12-28/)).toBeTruthy()

  // Nouveau relevé d'un texte corrigé : rien n'est écrasé sans confirmation.
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  RESPONSES['api_market_factors.php:article_refetch'] = { result: { ok: false, message: 'confirmer', needs_confirmation: true }, article: stored }
  fireEvent.click(screen.getByRole('button', { name: 'Relever à nouveau sur le site' }))
  await waitFor(() => expect(confirm).toHaveBeenCalled())
  expect(vi.mocked(callApi).mock.calls.filter((c) => c[1] === 'article_refetch').map((c) => c[2])).toEqual([{ id: 1, overwrite_manual: false }])
  expect(screen.getByText('Texte complet collé.')).toBeTruthy()

  // Page retirée du site : le message le dit, la copie reste.
  RESPONSES['api_market_factors.php:article_refetch'] = { result: { ok: false, message: 'La page est injoignable ou a été supprimée. La copie déjà enregistrée est conservée.' }, article: RESPONSES['api_market_factors.php:article_update'] }
  fireEvent.click(screen.getByRole('button', { name: 'Relever à nouveau sur le site' }))
  expect(await screen.findByText(/La copie déjà enregistrée est conservée/)).toBeTruthy()
  expect(screen.getByText('Texte complet collé.')).toBeTruthy()
  confirm.mockRestore()
})
