import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanyDossierExport } from '../components/company/CompanyDossierExport'
import { callApi } from './apiClient'
import { buildCompanyDossier, companyDossierToMarkdown, dossierFileName, num } from './companyDossier'
import { flowByDay, pickDocuments, rankAmong, tidyText } from './companyDossierExtras'
import { companyDossierToPdf } from './companyDossierPdf'
import { triggerBlobDownload, triggerDownload } from './download'

vi.mock('./apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('./apiClient')>()), callApi: vi.fn() }))
vi.mock('./download', () => ({ triggerDownload: vi.fn(), triggerBlobDownload: vi.fn() }))

const company = { company_id: 41, symbol: 'SPHC', name: "SAPH COTE D'IVOIRE", sector_name: 'Agriculture', description: 'Producteur de caoutchouc naturel.' }
const ohlc = [
  { date: '2026-01-02', open: 7700, high: 7800, low: 7650, close: 7750, volume: 1200, turnover: 9300000, variation_percent: 0.65 },
  { date: '2026-01-05', open: 7750, high: 7750, low: 7400, close: 7400, volume: 0, turnover: 0, variation_percent: -4.52 },
  { date: '2026-02-02', open: 7400, high: 8100, low: 7400, close: 8000, volume: 3000, turnover: 24000000, variation_percent: 8.11 },
]
const data = {
  ohlc,
  signal: { company_id: 41, symbol: 'SPHC', name: 'SAPH', sector: null, close_price: 8000, variation_percent: 8.11, score: 1, label: 'Achat', indicators_used: 2, details: { rsi: { value: 28.4, signal: 1, reason: 'RSI en zone de survente' }, trend: { signal: -1, reason: 'Cours | sous sa moyenne' } } },
  risk: [{ company_id: 41, symbol: 'SPHC', name: 'SAPH', trading_days: 3, daily_returns_count: 2, insufficient_history: true, net_return_percent: 3.23, cagr_percent: null, annualized_volatility_percent: 41.3, sharpe_ratio: null, sortino_ratio: null, max_drawdown_percent: -4.52, max_drawdown_peak_date: '2026-01-02', max_drawdown_trough_date: '2026-01-05', calmar_ratio: null, var_percent: null, cvar_percent: null, skewness: null, excess_kurtosis: null, beta: null, beta_common_days: 0, benchmark_return_percent: 5, total_return_percent: 3.23, dividends_percent: 0, benchmark_total_return_percent: null }],
  volumes: [{ company_id: 41, symbol: 'SPHC', name: 'SAPH', sector: null, shares_outstanding: 25558005, total_volume: 4200, total_turnover: 33300000, trading_days: 3, turnover_percent: 0.02, shares_remaining_estimate: null, fully_rotated: false }],
  factors: {
    exposures: [{ company_id: 41, symbol: 'SPHC', company_name: 'SAPH', factor_code: 'CAOUTCHOUC', factor_name: 'Caoutchouc naturel TSR20', role: 'revenu' as const, direction: 1 as const, rationale: 'Vendu au cours mondial.', change_3m_percent: 13.22, change_12m_percent: 50, pressure: 'favorable' as const, correlation: null, best_lag: 1, best_correlation: { r: -0.53, n: 23, significant: true }, company_news_count: 2, factor_news_count: 4 }],
    news: [{ id: 1, source: 'sika_finance', title: 'SAPH CI bondit de 7 %', url: 'https://exemple.test/a', published_at: '2026-12-21 00:00:00', symbols: ['SPHC'], factors: [] }],
  },
}

beforeEach(() => {
  vi.mocked(callApi).mockReset()
  vi.mocked(triggerDownload).mockReset()
  vi.mocked(triggerBlobDownload).mockReset()
})
afterEach(cleanup)

it('nombres : format français avec des espaces ordinaires, tiret si absent', () => {
  expect(num(1234567.891)).toBe('1 234 567,89')
  expect(num('7750', 0)).toBe('7 750')
  expect(num(null)).toBe('—')
  expect(num('')).toBe('—')
})

it('le dossier réunit les rubriques disponibles et dit ce qui manque', () => {
  const dossier = buildCompanyDossier(company, '2026-01-01', '2026-02-28', data, ['Fondamentaux : erreur 500'])
  const titles = dossier.sections.map((s) => s.title)
  expect(titles).toEqual([
    'Identité et activité', 'Synthèse de la période', 'Place dans le marché — Screener et classements', 'Cours et volumes', 'Analyse technique', 'Performance et risque',
    'Facteurs externes (matières premières, dollar)', 'Actualité, événements et annonces', 'Annexe — cotations séance par séance', 'Consigne d’analyse (prompt)', 'Limites de ce dossier',
  ])
  expect(dossier.closes).toHaveLength(3)
  expect(dossierFileName(dossier, 'pdf')).toBe('dossier_SPHC_2026-01-01_2026-02-28.pdf')
})

it('Markdown : sommaire, tableaux valides et chiffres de la période', () => {
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', data, ['Fondamentaux : erreur 500']))
  expect(md.startsWith("# SPHC — SAPH COTE D'IVOIRE\n")).toBe(true)
  expect(md).toContain('## Sommaire')
  expect(md).toContain('## 4. Cours et volumes')
  expect(md).toContain('| Dernier cours de clôture | 8 000 FCFA (2026-02-02) |')
  expect(md).toContain('| Capitalisation boursière estimée | 204 464 040 000 FCFA |')
  expect(md).toContain('| Séances sans échange | 1 |')
  // Résumé mensuel : janvier ouvre à 7 700 et clôt à 7 400.
  expect(md).toContain('| 2026-01 | 7 700 | 7 400 | -3,9 % | 7 800 | 7 400 | 1 200 | 2 |')
  // Une barre verticale dans une cellule casserait le tableau.
  expect(md).toContain('| Tendance (moyenne mobile) | — | Vente | Cours \\| sous sa moyenne |')
  expect(md).toContain('| Caoutchouc naturel TSR20 | Prix de vente | +13,2 % | +50 % | Vent porteur | Corrélation -0,53 avec 1 mois de décalage | Vendu au cours mondial. |')
  expect(md).toContain('https://exemple.test/a')
  expect(md).toContain('Historique trop court sur la période')
  expect(md).toContain('- Indisponible au moment de l’export — Fondamentaux : erreur 500')
  // Chaque ligne de tableau a autant de colonnes que son en-tête.
  const lines = md.split('\n')
  lines.forEach((line, i) => {
    if (/^\|---/.test(line)) {
      const columns = line.split('|').length
      for (let j = i + 1; j < lines.length && lines[j].startsWith('|'); j++) expect(lines[j].replace(/\\\|/g, '').split('|').length).toBe(columns)
    }
  })
})

it('PDF : un document est produit, sur plusieurs pages si besoin', async () => {
  const blob = await companyDossierToPdf(buildCompanyDossier(company, '2026-01-01', '2026-02-28', data))
  expect(blob.type).toBe('application/pdf')
  expect(blob.size).toBeGreaterThan(3000)
})

it('boutons : le Markdown est téléchargé, les rubriques en échec sont signalées', async () => {
  vi.mocked(callApi).mockImplementation(async (endpoint, action) => {
    if (endpoint === 'api_quotes.php' && action === 'ohlc') return ohlc as never
    if (endpoint === 'api_fundamentals.php') throw new Error('erreur 500')
    return null as never
  })
  render(<CompanyDossierExport company={company} startDate="2026-01-01" endDate="2026-02-28" />)
  fireEvent.click(screen.getByRole('button', { name: 'Dossier complet (Markdown)' }))
  expect(await screen.findByText(/2 rubrique\(s\) n'ont pas pu être chargées/)).toBeTruthy()
  const [filename, content, mime] = vi.mocked(triggerDownload).mock.calls[0]
  expect(filename).toBe('dossier_SPHC_2026-01-01_2026-02-28.md')
  expect(mime).toContain('text/markdown')
  expect(content).toContain('Fondamentaux : erreur 500')
  expect(vi.mocked(callApi).mock.calls.find((c) => c[1] === 'ohlc')?.[2]).toEqual({ company_id: 41, start_date: '2026-01-01', end_date: '2026-02-28' })
})

it('boutons : le PDF est téléchargé ; période invalide, rien n’est lancé', async () => {
  vi.mocked(callApi).mockImplementation(async (endpoint, action) => (endpoint === 'api_quotes.php' && action === 'ohlc' ? ohlc : null) as never)
  const { rerender } = render(<CompanyDossierExport company={company} startDate="2026-01-01" endDate="2026-02-28" />)
  fireEvent.click(screen.getByRole('button', { name: 'Dossier complet (PDF)' }))
  expect(await screen.findByText('Dossier de SPHC téléchargé.', {}, { timeout: 10000 })).toBeTruthy()
  expect(vi.mocked(triggerBlobDownload).mock.calls[0][0]).toBe('dossier_SPHC_2026-01-01_2026-02-28.pdf')
  rerender(<CompanyDossierExport company={company} startDate="2026-03-01" endDate="2026-02-28" />)
  expect((screen.getByRole('button', { name: 'Dossier complet (PDF)' }) as HTMLButtonElement).disabled).toBe(true)
}, 15000)

// ---------------------------------------------------------------------------
// Suite du dossier : autres écrans de l'application
// ---------------------------------------------------------------------------

const interval = (start: string, volume: number, side: 'achat' | 'vente' | null, closing = 0) => ({
  trading_date: start.slice(0, 10), interval_start: start, interval_end: start.replace(':00:', ':10:'), price_start: 7700, price_end: 7750,
  executed_volume: volume, executed_value: volume * 7750, price_direction: 1, pressure_side: side, is_closing_auction: closing, live: 0,
})
const extras = {
  performanceRanking: [
    { company_id: 41, symbol: 'SPHC', name: 'SAPH', sector: null, first_close_price: 7750, last_close_price: 8000, variation_percent: 3.23, total_return_percent: 3.23, trading_days: 3 },
    { company_id: 1, symbol: 'AAA', name: 'A', sector: null, first_close_price: 1, last_close_price: 2, variation_percent: 10, total_return_percent: 10, trading_days: 3 },
    { company_id: 2, symbol: 'BBB', name: 'B', sector: null, first_close_price: 1, last_close_price: 1, variation_percent: -5, total_return_percent: -5, trading_days: 3 },
    { company_id: 3, symbol: 'CCC', name: 'C', sector: null, first_close_price: null, last_close_price: null, variation_percent: null, total_return_percent: null, trading_days: 0 },
  ],
  volatilityRanking: { rows: [
    { company_id: 41, trading_days: 3, low_confidence: true, daily_volatility_percent: 2, annualized_volatility_percent: 30, avg_amplitude_percent: 1, max_drawdown_percent: -4, max_drawdown_peak_date: null, max_drawdown_trough_date: null, net_return_percent: 3 },
    { company_id: 1, trading_days: 3, low_confidence: true, daily_volatility_percent: 1, annualized_volatility_percent: 20, avg_amplitude_percent: 1, max_drawdown_percent: -9, max_drawdown_peak_date: null, max_drawdown_trough_date: null, net_return_percent: 3 },
  ] },
  backtestSignal: {
    company_id: 41, symbol: 'SPHC', name: 'SAPH', rule: 'signal_score' as const, rule_params: {}, start_date: '2026-01-01', end_date: '2026-02-28', trading_days: 3, insufficient_history: true, min_trading_days_for_reliability: 60,
    equity_curve: [], trades: [{ entry_date: '2026-01-02', entry_price: 7750, exit_date: '2026-02-02', exit_price: 8000, return_percent: 0.8 }], total_trades: 1, winning_trades: 1, win_rate_percent: 100, avg_trade_return_percent: 0.8,
    strategy_return_percent: 0.8, buy_hold_return_percent: 3.23, execution: { capital: 1000000, fee_percent: 1.2, participation_percent: 20 }, fees_percent: 2.4, dividends_percent: 0, delayed_sessions: 0, open_position: null,
  },
  executionFlow: { note: '', intervals: [interval('2026-01-02 10:00:00', 100, 'achat'), interval('2026-01-02 11:00:00', 0, null), interval('2026-01-02 15:00:00', 300, 'vente', 1), interval('2026-01-05 10:00:00', 50, 'vente')] },
  statements: {
    list: { groups: [
      { type: 'syscohada_resultat', label: 'Compte de résultat', statements: [
        { statement_type: 'syscohada_resultat', statement_label: 'Compte de résultat', period_end_date: '2025-12-31', period_type: 'annuel', currency: 'FCFA', unit_multiplier: 1, is_active: true, source_note: 'Rapport annuel 2025', values: { ventes_marchandises: 1500000, poste_libre: 12 }, subtotals: { chiffre_affaires: 1500000 }, subtotal_labels: { chiffre_affaires: "CHIFFRE D'AFFAIRES" } },
        { statement_type: 'syscohada_resultat', statement_label: 'Compte de résultat', period_end_date: '2024-12-31', period_type: 'annuel', currency: 'FCFA', unit_multiplier: 1, is_active: true, source_note: null, values: { ventes_marchandises: 1200000 }, subtotals: { chiffre_affaires: 1200000 }, subtotal_labels: { chiffre_affaires: "CHIFFRE D'AFFAIRES" } },
        { statement_type: 'syscohada_resultat', statement_label: 'Compte de résultat', period_end_date: '2023-12-31', period_type: 'annuel', currency: 'FCFA', unit_multiplier: 1, is_active: false, source_note: null, values: { ventes_marchandises: 999 }, subtotals: {}, subtotal_labels: {} },
      ] },
      { type: 'bancaire_bilan', label: 'Bilan bancaire', statements: [] },
    ] },
    schemas: [{ key: 'syscohada_resultat', label: 'Compte de résultat', groups: [{ key: 'commercial', label: 'Activité commerciale', lines: [{ key: 'ventes_marchandises', label: 'Ventes de marchandises' }, { key: 'jamais_saisi', label: 'Jamais saisi' }] }], subtotals: [{ key: 'chiffre_affaires', label: "CHIFFRE D'AFFAIRES" }] }],
  },
  chat: [
    { id: 2, company_id: 41, role: 'assistant' as const, content: 'Le caoutchouc pèse sur les marges.', provider: 'anthropic' as const, model: 'claude', sources: [{ title: 'Source A', url: 'https://exemple.test/s' }], created_at: '2026-02-01 10:01:00' },
    { id: 1, company_id: 41, role: 'user' as const, content: 'Quels sont les risques ?', provider: null, model: null, sources: [], created_at: '2026-02-01 10:00:00' },
  ],
  reportTexts: [{ id: 9, company: { id: 41, symbol: 'SPHC', name: 'SAPH' }, report_type: 'annuel', title: 'Rapport annuel 2025', publish_date: '2026-02-10', file_url: 'https://exemple.test/r.pdf', file_size: 1, text_extracted: true, extraction_method: 'text', extraction_error: null, extracted_text: '   Chiffre      d’affaires\n\n\n\n        en hausse   ', char_count: 30, formatted_markdown: null, markdown_status: null, markdown_error: null }],
}

it('rang parmi le marché : seules les valeurs connues comptent, dans le sens demandé', () => {
  expect(rankAmong(extras.performanceRanking, 41, (r) => r.variation_percent)).toEqual({ value: 3.23, rank: 2, size: 3, median: 3.23 })
  expect(rankAmong(extras.volatilityRanking.rows, 41, (r) => r.annualized_volatility_percent, 'low')?.rank).toBe(2)
  expect(rankAmong(extras.performanceRanking, 3, (r) => r.variation_percent)).toBeNull()
  expect(rankAmong(undefined, 41, () => 1)).toBeNull()
})

it('flux d’exécution : une ligne par séance, la plus récente d’abord', () => {
  expect(flowByDay(extras.executionFlow.intervals)).toEqual([
    ['2026-01-05', '1', '1', '50', '387 500', '7 700', '7 750', '0', '50', '0 %'],
    ['2026-01-02', '3', '2', '400', '3 100 000', '7 700', '7 750', '100', '300', '75 %'],
  ])
})

it('textes intégraux : tous, ceux de la période d’abord puis du plus récent au plus ancien', () => {
  const docs = ['2026-03-01', '2026-02-10', '2025-12-01', '2025-06-01', '2025-01-01'].map((publish_date, id) => ({ id, publish_date }))
  expect(pickDocuments(docs, '2026-01-01', '2026-02-28').map((d) => d.publish_date)).toEqual(['2026-02-10', '2026-03-01', '2025-12-01', '2025-06-01', '2025-01-01'])
  expect(tidyText('   Chiffre      d’affaires\n\n\n\n        en hausse   ')).toBe('Chiffre d’affaires\n\nen hausse')
})

it('dossier complet : classements, backtest, carnet, états financiers, conversation et textes', () => {
  const reports = [{ id: 9, report_type: 'annuel', title: 'Rapport annuel 2025', publish_date: '2026-02-10', file_url: 'https://exemple.test/r.pdf', file_size: 1, text_extracted: true, extraction_method: 'text', extraction_error: null, markdown_status: null, analyses_count: 0, analyzed_models: [] }, { id: 8, report_type: 'annuel', title: 'Rapport scanné', publish_date: '2025-02-10', file_url: 'https://exemple.test/s.pdf', file_size: 1, text_extracted: false, extraction_method: null, extraction_error: null, markdown_status: null, analyses_count: 0, analyzed_models: [] }]
  const dossier = buildCompanyDossier(company, '2026-01-01', '2026-02-28', { ...data, reports }, [], extras as never)
  const titles = dossier.sections.map((s) => s.title)
  expect(titles).toContain('Place dans le marché — Screener et classements')
  expect(titles).toContain('Backtest — ce que deux règles simples auraient donné')
  expect(titles).toContain('Carnet d’ordres et flux d’exécution — détail')
  expect(titles).toContain('États financiers saisis ligne à ligne')
  expect(titles).toContain('Conversation avec l’assistant IA')
  expect(titles).toContain('Annexe — texte intégral des rapports, annonces et documents')
  expect(titles).not.toContain('Score composite')

  const md = companyDossierToMarkdown(dossier)
  expect(md).toContain('| Performance du cours sur la période | +3,23 % | 2e sur 3 | +3,23 % | Le plus haut d’abord |')
  expect(md).toContain('| Volatilité annualisée | 30 % | 2e sur 2 | 25 % | Le plus calme d’abord |')
  expect(md).toContain('| 2026-01-02 | 7 750 | 2026-02-02 | 8 000 | +0,8 % |')
  expect(md).toContain('Attention : seulement 3 séances sur la période (60 au minimum')
  // États financiers : une colonne par période active, les postes jamais saisis et les états désactivés sont écartés.
  expect(md).toContain('| Poste | 2025-12-31 (Annuel) | 2024-12-31 (Annuel) |')
  expect(md).toContain('| Ventes de marchandises | 1 500 000 | 1 200 000 |')
  expect(md).toContain('| poste libre | 12 | — |')
  expect(md).toContain("| = CHIFFRE D'AFFAIRES | 1 500 000 | 1 200 000 |")
  expect(md).not.toContain('Jamais saisi')
  expect(md).not.toContain('2023-12-31')
  // Conversation : dans l'ordre chronologique.
  expect(md.indexOf('Quels sont les risques ?')).toBeLessThan(md.indexOf('Le caoutchouc pèse sur les marges.'))
  expect(md).toContain('| Source A | https://exemple.test/s |')
  // Texte intégral nettoyé, et limite annoncée pour le rapport sans texte.
  expect(md).toContain('Chiffre d’affaires\n\nen hausse')
  expect(md).toContain('Texte des rapports : 1 repris en entier sur 2 (1 n’ont pas de texte lisible')
})

it('aucun plafond : le PDF reprend toutes les lignes de détail et tous les textes, comme le Markdown', async () => {
  const many = Array.from({ length: 200 }, (_, i) => interval(`2026-01-02 10:${String(i % 60).padStart(2, '0')}:00`, 10 + i, 'achat'))
  const reportTexts = Array.from({ length: 12 }, (_, i) => ({ ...extras.reportTexts[0], id: 100 + i, title: `Rapport ${i}`, extracted_text: 'x'.repeat(70000) }))
  const dossier = buildCompanyDossier(company, '2026-01-01', '2026-02-28', data, [], { executionFlow: { note: '', intervals: many }, reportTexts } as never)
  const blocks = dossier.sections.flatMap((s) => s.blocks)
  expect(blocks.some((b) => b.type === 'table' && b.rows.length === 200 && b.pdfMaxRows === undefined)).toBe(true)
  expect(blocks.some((b) => (b.type === 'paragraph' || b.type === 'subtitle') && b.markdownOnly)).toBe(false)
  expect(blocks.filter((b) => b.type === 'paragraph' && b.text.length === 70000)).toHaveLength(12)
  const blob = await companyDossierToPdf(dossier)
  expect(blob.size).toBeGreaterThan(3000)
}, 30000)

it('marché et bulletins : indices comparés à l’action, signaux du marché, facteurs, bulletins, alertes', () => {
  const market = {
    indices: [{ index: { id: 1, code: 'BRVM-C', name: 'BRVM Composite' }, points: [{ date: '2026-02-02', open: null, close: '210', high: null, low: null, variation_percent: null }, { date: '2026-01-02', open: null, close: '200', high: null, low: null, variation_percent: null }] }],
    signals: [{ ...data.signal, sector: 'Agriculture', atr_14: 120, atr_relative_percent: 1.5 }, { ...data.signal, company_id: 2, symbol: 'PALC', sector: 'Agriculture', score: -1, label: 'Vente' }],
    factorsOverview: { factors: [{ code: 'CAOUTCHOUC', name: 'Caoutchouc', category: 'matiere_premiere', unit: 'USD/kg', frequency: 'mensuel', source_name: 'Banque mondiale', description: null, last_value: 1.9, last_date: '2026-01-01', last_synced_at: null, change_1m_percent: 2, change_3m_percent: 13.2, change_12m_percent: 50, change_3m_xof_percent: null, change_12m_xof_percent: 55, series: [], decisions: [], news_count: 0 }], exposures: data.factors.exposures },
    bulletins: [{ id: 5, publish_date: '2026-01-05', title: 'Bulletin du 5 janvier', file_url: 'https://exemple.test/b.pdf', file_size: 1, text_extracted: true, extraction_method: 'text', extraction_error: null, markdown_status: null, analyses_count: 0, analyzed_models: [] }],
    bulletinMetrics: { metrics: [{ publish_date: '2026-01-05', close_price: '7400', per: '9.5', yield_net_percent: '6.2', bulletin_title: 'Bulletin du 5 janvier' }], pending_count: 0 },
    alerts: [{ id: 1, company_id: 41, symbol: 'SPHC', name: 'SAPH', alert_type: 'above', target_price: 8500, target_percent: null, notification_email: null, notification_webhook: null, triggered: 0, triggered_at: null, active: 1, created_at: '2026-01-03 09:00:00' }, { id: 2, company_id: 7, symbol: 'X', name: 'X', alert_type: 'below', target_price: 1, target_percent: null, notification_email: null, notification_webhook: null, triggered: 0, triggered_at: null, active: 1, created_at: '2026-01-03 09:00:00' }],
  }
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', data, [], {}, market as never))
  // L'action fait +3,23 % (7 750 → 8 000), l'indice +5 % : écart de −1,77 point.
  expect(md).toContain('| BRVM Composite | 200 (2026-01-02) | 210 (2026-02-02) | +5 % | 210 | 200 | 2 | -1,77 % |')
  expect(md).toContain('| Achat | 1 | Oui |')
  expect(md).toContain('| PALC | 8 000 | +8,11 % | Vente | -1 | 28,4 | — |')
  expect(md).toContain('| Caoutchouc | Matière première | 1,9 USD/kg | 2026-01-01 | +2 % | +13,2 % | +50 % | +55 % | Banque mondiale | Oui |')
  expect(md).toContain('| 2026-01-05 | 7 400 | 9,5 | 6,2 % |')
  expect(md).toContain('| 2026-01-05 | Bulletin du 5 janvier | Oui | 0 | https://exemple.test/b.pdf |')
  expect(md).toContain('| 2026-01-03 | Cours au-dessus de | 8 500 | Oui | Non |')
  expect(md).not.toContain('Cours en dessous de')
})

it('secteur : facteurs du métier, concurrentes et presse du secteur avec son texte, sans recopier la presse de l’entreprise', () => {
  const base = { source: 'sika_finance', factors: [] as string[], content_status: 'ok', has_content: true, is_partial: false }
  const sectorFactors = {
    company: { company_id: 41, symbol: 'SPHC', name: 'SAPH' },
    sector: { id: 4, name: 'Agriculture' },
    factors: [
      { code: 'CAOUTCHOUC', name: 'Caoutchouc naturel TSR20', category: 'matiere_premiere', unit: 'USD/kg', frequency: 'mensuel', last_value: 2.42, last_date: '2026-11-01', change_3m_percent: 8.04, change_12m_percent: 41.52, change_3m_xof_percent: 13.22, change_12m_xof_percent: 50, change_3m_points: null, role: 'revenu', direction: 1, pressure: 'favorable', rationale: 'Première production des plantations.' },
      { code: 'BCEAO_TAUX_MIN', name: 'Taux directeur BCEAO', category: 'taux', unit: '%', frequency: 'decision', last_value: 3, last_date: '2026-03-16', change_3m_percent: null, change_12m_percent: null, change_3m_xof_percent: null, change_12m_xof_percent: null, change_3m_points: 0, role: 'cout', direction: -1, pressure: 'neutre', rationale: 'Coût du crédit.' },
    ],
    peers: [{ company_id: 41, symbol: 'SPHC', name: 'SAPH' }, { company_id: 42, symbol: 'SOGC', name: 'SOGB' }],
    exposures: [
      { company_id: 41, symbol: 'SPHC', factor_name: 'Caoutchouc naturel TSR20', role: 'revenu', change_3m_percent: 13.22, change_12m_percent: 50, pressure: 'favorable', best_correlation: null, rationale: 'x' },
      { company_id: 42, symbol: 'SOGC', factor_name: 'Huile de palme', role: 'revenu', change_3m_percent: 0.54, change_12m_percent: -2, pressure: 'neutre', best_correlation: { r: 0.41, n: 30, significant: true }, rationale: 'Deuxième activité.' },
    ],
    news: [
      { ...base, id: 1, title: 'SAPH CI bondit de 7 %', url: 'https://exemple.test/a', published_at: '2026-02-01 10:00:00', symbols: ['SPHC'], content: 'Texte sur SAPH.' },
      { ...base, id: 2, title: 'SOGB publie ses comptes', url: 'https://exemple.test/b', published_at: '2026-01-20 10:00:00', symbols: ['SOGC'], is_manual: true, content_updated_at: '2026-01-22 09:00:00', content: 'Texte sur SOGB.\n\nSuite.' },
      { ...base, id: 3, title: 'Le caoutchouc repart', url: 'https://exemple.test/c', published_at: '2026-01-10 10:00:00', symbols: [], factors: ['CAOUTCHOUC'], content_status: 'echec', has_content: false, content: null },
    ],
  }
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', data, [], {}, { sectorFactors } as never))
  expect(md).toMatch(/## \d+\. Facteurs de marché du secteur — Agriculture/)
  expect(md).toContain('Sociétés cotées du secteur : SPHC, SOGC.')
  expect(md).toContain('| Caoutchouc naturel TSR20 | Prix de vente | 2,42 USD/kg | 2026-11-01 | +13,2 % | +50 % | Vent porteur | Première production des plantations. |')
  expect(md).toContain('| Taux directeur BCEAO | Coût | 3 % | 2026-03-16 | Inchangé | — | Stable | Coût du crédit. |')
  expect(md).toContain('| SOGC | Huile de palme | Prix de vente |')
  expect(md).not.toContain('| SPHC | Caoutchouc naturel TSR20 | Prix de vente |')
  expect(md).toContain('| 2026-01-20 | SOGB publie ses comptes | Sika Finance | SOGC | — | Texte complet, corrigé à la main | https://exemple.test/b |')
  expect(md).toContain('Texte complet (rubrique presse)')
  expect(md).toContain('### 2026-01-20 — SOGB publie ses comptes\n\nTexte saisi ou corrigé à la main dans l’application le 2026-01-22.\n\nTexte sur SOGB.\n\nSuite.')
  expect(md).not.toContain('Texte sur SAPH.')
  expect(md).toContain('Presse du secteur : 1 article(s) sur 2 sans copie du texte.')
})

it('presse : le texte gardé en copie est repris, les articles sans copie et les extraits sont signalés', () => {
  const article = { source: 'sika_finance', symbols: ['SPHC'], factors: [] }
  const press = [
    { ...article, id: 1, title: 'SAPH CI bondit de 7 %', url: 'https://exemple.test/a', published_at: '2026-02-01 10:00:00', content_status: 'ok', has_content: true, is_partial: false, content: 'Premier paragraphe.\n\nSecond paragraphe.' },
    { ...article, id: 2, source: 'financial_afrik', title: 'Le caoutchouc repart', url: 'https://exemple.test/b', published_at: '2026-01-15 10:00:00', content_status: 'ok', has_content: true, is_partial: true, content: 'Début de l’article…' },
    { ...article, id: 3, title: 'Article retiré du site', url: 'https://exemple.test/c', published_at: '2026-01-10 10:00:00', content_status: 'echec', has_content: false, content: null },
  ]
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', data, [], {}, { press } as never))
  expect(md).toContain('| 2026-02-01 | SAPH CI bondit de 7 % | Sika Finance | Texte complet | https://exemple.test/a |')
  expect(md).toContain('| 2026-01-15 | Le caoutchouc repart | Financial Afrik | Extrait (article réservé aux abonnés) | https://exemple.test/b |')
  expect(md).toContain('| 2026-01-10 | Article retiré du site | Sika Finance | Non récupéré | https://exemple.test/c |')
  expect(md).toContain('### 2026-02-01 — SAPH CI bondit de 7 %\n\nPremier paragraphe.\n\nSecond paragraphe.')
  expect(md).not.toContain('### 2026-01-10 — Article retiré du site')
  expect(md).toContain('1 article(s) sur 3 sans copie du texte')
  expect(md).toContain('1 article(s) réservé(s) aux abonnés')
})

// Cas réel (SDSC, exercice 2025) : rapport sans nombre de titres, analysé deux fois dont une en milliers.
const fundamentalRow = {
  company_id: 41, symbol: 'SPHC', name: 'SAPH', source_report_id: 2758, source_analysis_id: 304, source_report_type: 'etats_financiers', source_report_title: 'Etats financiers 2025',
  source_publish_date: '2026-08-03', market_context_date: '2026-01-05', market_price: 7400,
  revenue: 92004268000, operating_income: -2271029000, ebitda: 4264164000, net_income: 784970000, net_income_prior_year: 21068973000, net_income_growth_percent: -96.27,
  total_equity: 72872106000, total_debt: 8230970000, cash_position: 76781848000, net_debt: -68550878000, interest_expense: 784932000,
  interest_coverage_ratio: 5.4325, interest_coverage_ebit: -2.89, interest_coverage_ebitda: 5.43, operating_cash_flow: 83198367000, capex: 27727744000, free_cash_flow: 55470623000, receivable_days: 464.31,
  shares_outstanding: null, company_shares_outstanding: 54435300, eps: null, book_value_per_share: null, market_cap: null, enterprise_value: null, pe_ratio: null, price_to_book: null, price_to_sales: null,
  ev_to_ebitda: null, fcf_yield_percent: null, sector_median_pe_ratio: null, valuation_verdict: null, revenue_cagr: null, net_income_cagr: null, dividend_cagr: null,
}

it('fondamentaux : chiffres par action recalculés et marqués, couverture des intérêts sur les deux bases, points à vérifier', () => {
  const inThousands = { ...fundamentalRow, source_analysis_id: 273, revenue: 92004268, net_income: 784970 }
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', { ...data, fundamentals: [fundamentalRow, inThousands] } as never))
  const section = md.slice(md.search(/## \d+\. Fondamentaux/), md.search(/## \d+\. Facteurs externes/))

  expect(section).toContain('| Nombre de titres | 54 435 300 * |')
  expect(section).toContain('| Bénéfice par action | 14,42 FCFA * |')
  expect(section).toContain('| PER au cours retenu (7 400 FCFA) | 513,17 * |')
  expect(section).toContain('| PER au dernier cours de clôture (8 000 FCFA, 2026-02-02) | 554,78 * |')
  expect(section).toContain('avec le nombre de titres de la fiche société (54 435 300)')
  expect(section).toContain('| Couverture des intérêts par le résultat d’exploitation | -2,89 |')
  expect(section).toContain('| Couverture des intérêts par l’EBITDA | 5,43 |')
  expect(section).not.toContain('base non précisée')
  expect(section).toContain('| Dette nette (hors trésorerie passive) |')
  expect(section).toContain('dépasse largement l’EBITDA')
  expect(section).toContain('Délai clients de 464 jours')
  expect(section).toContain('1 analyse(s) plus ancienne(s)')
  // L'analyse en milliers, remplacée, ne revient pas dans l'historique.
  expect(section).not.toContain('Historique par rapport publié')
})

it('comptes comparés : toutes les lignes, valeurs exactes, une table par fin de période', () => {
  const value = (period_end_date: string, v: number, source = 'rapport') => ({ period_end_date, value: v, source, source_report_id: source === 'rapport' ? 9 : null })
  const accounts = {
    periods: ['2025-09-30', '2025-12-31', '2026-09-30'],
    lines: [
      { id: 1, label: 'Total Bilan', section: 'bilan', value_kind: 'montant', sort_order: 2, values: [value('2025-09-30', 2026276000000), value('2025-12-31', 2054491000000), value('2026-09-30', 2094557000000)] },
      { id: 2, label: 'Résultat Net', section: 'resultat', value_kind: 'montant', sort_order: 1, values: [value('2025-09-30', 44437000000, 'manuel'), value('2026-09-30', 38954000000)] },
      { id: 3, label: 'Rendement des capitaux propres', section: 'ratios', value_kind: 'pourcentage', sort_order: 3, values: [value('2025-09-30', 29.7), value('2026-09-30', 24.9)] },
    ],
  }
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', { ...data, accounts }))
  const section = md.slice(md.search(/## \d+\. Comptes comparés N \/ N-1/))
  expect(section).toContain('### À fin septembre (2025, 2026)')
  expect(section).toContain('| Rubrique | Ligne | Unité | 2025 | 2026 | Évolution | Origine |')
  expect(section).toContain('| Compte de résultat | Résultat Net | M FCFA | 44 437 | 38 954 | −12,3 % | saisie et rapport |')
  expect(section).toContain('| Bilan | Total Bilan | M FCFA | 2 026 276 | 2 094 557 | +3,4 % | rapport |')
  expect(section).toContain('| Ratios | Rendement des capitaux propres | % | 29,7 | 24,9 | −4,8 pt | rapport |')
  expect(section).toContain('### À fin décembre (2025)')
  expect(section).toContain('| Bilan | Total Bilan | M FCFA | 2 054 491 | — | rapport |')
  // Sans aucune ligne, la rubrique disparaît et le dossier le dit.
  const empty = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', { ...data, accounts: { lines: [], periods: [] } }))
  expect(empty).not.toMatch(/## \d+\. Comptes comparés/)
  expect(empty).toContain('Comptes comparés N / N-1 : aucune ligne comptable enregistrée')
})

it('le prompt d’analyse est dans le dossier, avant les limites, et prévoit le cas où l’assistant ne peut pas créer de fichiers', () => {
  const md = companyDossierToMarkdown(buildCompanyDossier(company, '2026-01-01', '2026-02-28', data))
  expect(md).toMatch(/## \d+\. Consigne d’analyse \(prompt\)\n[^]*## \d+\. Limites de ce dossier/)
  expect(md).toContain("- Entreprise / code : SAPH COTE D'IVOIRE / SPHC")
  expect(md).toContain('3. Recalcule toi-même')
  expect(md).toContain('Si tu ne peux pas créer de fichiers')
  expect(md).toContain('Résumé et conseil')
  expect(md).toContain('ne prends pas l\'un pour l\'autre')
})

it('chaque rubrique citée par le prompt existe dans le code du dossier', async () => {
  const { PROMPT_SECTIONS } = await import('./companyPrompt')
  const sources = Object.values(import.meta.glob('./companyDossier*.ts', { query: '?raw', import: 'default', eager: true })).join('\n')
  const prompt = (await import('./companyPrompt')).companyPrompt('A', 'B', 'c', 'd')
  for (const title of PROMPT_SECTIONS) {
    expect(prompt, title).toContain(`« ${title} »`)
    expect(sources, title).toContain(`'${title}'`)
  }
})

it('le bouton copie le prompt de l’entreprise', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(<CompanyDossierExport company={company as never} startDate="2026-01-01" endDate="2026-02-28" />)
  fireEvent.click(screen.getByRole('button', { name: "Copier le prompt d'analyse" }))
  expect(await screen.findByText(/Prompt copié/)).toBeTruthy()
  expect(writeText.mock.calls[0][0]).toContain('SPHC')
})
