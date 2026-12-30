import { afterEach, expect, it, vi } from 'vitest'
import { callApi } from './apiClient'
import { companyDossierToMarkdown } from './companyDossier'
import { companyDossierToPdf } from './companyDossierPdf'
import { NO_FILTERS } from './leaderScreening'
import { buildLeadersDossier, leadersFileName, loadLeadersDossier, type LeadersData, type LeadersSelection } from './leadersDossier'
import type { LeaderCompany } from './sectorLeaders'
import type { ChartAnalysisResult } from './types'

vi.mock('./apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('./apiClient')>()), callApi: vi.fn() }))
afterEach(() => vi.mocked(callApi).mockReset())

const company = (id: number, sector: string, score: number | null, liquidity = 'Moyenne'): LeaderCompany => ({
  company_id: id, symbol: `S${String(id).padStart(3, '0')}`, name: `Société ${id}`, sector_id: 1, sector, close_price: 12345, volume: 10, score, liquidity,
  perf: { session: 1, week: 1, month: 2, quarter: 3, ytd: null },
  fundamentals: { score: null, roe: null, income_growth: null, revenue_growth: null, net_margin: null, debt: null, net_debt: null, autonomy: null, liquidity: null, per: null, dividend_yield: null, period_end: null, outdated: false },
})
// 60 sociétés, 300 séances : plus que toute limite d'affichage raisonnable.
const companies = Array.from({ length: 60 }, (_, i) => company(i + 1, i < 40 ? 'Banques' : 'Énergie', 90 - i, i === 0 ? 'Faible' : 'Moyenne'))
const dates = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
const data: LeadersData = {
  overview: { session_date: '2026-10-27', computed_at: 1793100000, companies, changes: [] },
  history: {
    dates, first_available: '2026-01-01',
    sectors: [{ name: 'Banques', leaders: dates.map((_, i) => (i % 40) + 1) }, { name: 'Énergie', leaders: dates.map(() => 41) }],
    companies: companies.map((c) => ({ company_id: c.company_id, symbol: c.symbol, name: c.name, sector: c.sector!, scores: dates.map(() => 50) })),
  },
}
const selection: LeadersSelection = { criterion: 'score', filters: NO_FILTERS, amount: 1_000_000 }

it('rien n’est coupé : toutes les sociétés, tous les classements, toutes les séances et tous les relais', () => {
  const dossier = buildLeadersDossier(data, '2026-01-01', '2026-10-27', selection)
  const md = companyDossierToMarkdown(dossier)
  expect(dossier.sections.flatMap((s) => s.blocks).some((b) => (b.type === 'table' && b.pdfMaxRows) || ('markdownOnly' in b && b.markdownOnly))).toBe(false)
  for (const label of ['Note de Bourse', 'Fondamentaux', 'Score composite', 'Prix attractif', 'Séance', 'Depuis janvier', 'Entre deux dates']) expect(md).toContain(`### Classement : ${label}\n`)
  const ranking = md.slice(md.indexOf('### Classement : Note de Bourse'), md.indexOf('### Classement : Fondamentaux'))
  for (const c of companies) expect(ranking).toContain(`| ${c.symbol} |`)
  const scores = md.slice(md.indexOf('. Notes de Bourse séance par séance\n\n'))
  // 40 banques en trois tableaux, plus l'énergie en deux : chaque séance y figure à chaque fois.
  for (const date of [dates[0], dates[150], dates[299]]) expect(scores.split(`| ${date} |`).length - 1).toBe(5)
  const reigns = md.slice(md.indexOf('Successions en tête'), md.indexOf('### Énergie', md.indexOf('Successions en tête')))
  expect(reigns.match(/^\| S\d+ \|/gm)).toHaveLength(300)
  // Espaces fines : elles cassent les tableaux une fois collés ailleurs.
  expect(md).toContain('| 12 345 |')
  expect(md).not.toMatch(/[\u202F\u00A0]|undefined|NaN/)
})

it('les filtres sont rappelés mais n’enlèvent rien au reste du document', () => {
  const md = companyDossierToMarkdown(buildLeadersDossier(data, '2026-01-01', '2026-10-27', { ...selection, filters: { ...NO_FILTERS, liquidity: 'Moyenne' } }))
  expect(md).toContain('Filtres : liquidité au moins moyenne. 59 sociétés sur 60 correspondent.')
  expect(md).toContain('| Banques | S002 | Société 2 |')
  expect(md.slice(md.indexOf('### Classement : Note de Bourse'))).toContain('| 1 | 1 | S001 |')
})

it('le PDF contient les barres et se génère', async () => {
  const dossier = buildLeadersDossier(data, '2026-01-01', '2026-10-27', selection)
  const bars = dossier.sections.flatMap((s) => s.blocks).find((b) => b.type === 'bars')
  // Quatre nuances et les autres : les totaux restent ceux du mois.
  expect(bars?.type === 'bars' && [bars.series.length, bars.bars[0].values.reduce((a, b) => a + b, 0)]).toEqual([5, 31])
  expect((await companyDossierToPdf(dossier)).size).toBeGreaterThan(10_000)
}, 30_000)

it('charge toutes les sources, retrouve les analyses enregistrées et n’en lance aucune', async () => {
  vi.mocked(callApi).mockImplementation(async (endpoint, action, params) => {
    if (action === 'overview') return data.overview
    if (endpoint === 'api_sector_leaders.php' && action === 'history') return data.history
    if (endpoint === 'api_chart_analysis.php') {
      return ((params as { parameters: { criterion: string } }).parameters.criterion === 'score'
        ? [{ id: 7, status: 'success', model: 'modele-x', created_at: '2026-10-27 10:00:00', summary: 'Résumé gardé en entier.', rating: 4, notes: null, methodology_explained: null, key_observations: ['Un point'], notable_points: [], suggested_table: null } as unknown as ChartAnalysisResult]
        : [])
    }
    throw new Error('panne')
  })
  const dossier = await loadLeadersDossier('2026-01-01', '2026-10-27', selection)
  const md = companyDossierToMarkdown(dossier)
  expect(md).toContain('Résumé gardé en entier.')
  expect(dossier.warnings).toHaveLength(7)
  expect(md).toContain('Rubrique non chargée. Temps pour revendre : panne')
  expect(md).toContain('Donnée non chargée au moment de l’export')
  expect(vi.mocked(callApi).mock.calls.map((c) => c[1])).not.toContain('analyze')
  // Mêmes paramètres que l'écran, sinon les analyses resteraient introuvables.
  expect(callApi).toHaveBeenCalledWith('api_chart_analysis.php', 'history', {
    chart_type: 'composite_score',
    parameters: { start_date: '2026-01-01', end_date: '2026-10-27', view: 'sector_leaders', criterion: 'score', selected_company_ids: [1, 41] },
  })
})

it('sans classement, l’export échoue au lieu de produire un document vide', async () => {
  vi.mocked(callApi).mockRejectedValue(new Error('serveur injoignable'))
  await expect(loadLeadersDossier('2026-01-01', '2026-10-27', selection)).rejects.toThrow('serveur injoignable')
  expect(leadersFileName('2026-01-01', '2026-10-27', 'md')).toBe('leaders_par_secteur_BRVM_2026-01-01_2026-10-27.md')
})

it('les comptes chargés figurent dans le document, avec leur rapport et leurs points à retenir', () => {
  const value = (period_end_date: string, amount: number) => ({ period_end_date, value: amount, source: 'rapport' as const, source_report_id: 9 })
  const accounts = {
    companies: [{
      company_id: 1, norm: '', annual: '2025-12-31', interim: null, annual_report_id: 9, interim_report_id: null, periods: ['2024-12-31', '2025-12-31'],
      lines: [{ id: 1, label: 'Résultat net', section: 'resultat' as const, value_kind: 'montant' as const, sort_order: 1, values: [value('2024-12-31', 100e6), value('2025-12-31', 150e6)] }],
    }],
    reports: [{ id: 9, title: 'Rapport de test', report_type: 'annuel', publish_date: null }],
  }
  const md = companyDossierToMarkdown(buildLeadersDossier({ ...data, accounts }, '2026-01-01', '2026-10-27', selection))
  expect(md).toContain('Comptes 2025, d’après « Rapport de test »')
  expect(md).toContain('Point fort : Résultat net +50 %, à 150 M FCFA.')
  expect(md).toContain('| Résultat net | 150 M | 100 M | +50 % |')
})
