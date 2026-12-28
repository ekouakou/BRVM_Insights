/** Réponses d'API fictives (forme réelle, valeurs inventées) pour tester la fiche entreprise sans serveur. */

const START = '2026-11-02'
const END = '2026-11-04'
const DAYS = [START, '2026-11-03', END]

export const COMPANIES = [
  { company_id: 2, symbol: 'SNTS', name: 'Sonatel', sector_id: 1, sector_name: 'Télécoms', description: null, products_services: null },
  { company_id: 1, symbol: 'ABJC', name: 'Servair', sector_id: 2, sector_name: 'Consommation', description: null, products_services: null },
]

const RISK_ADJUSTED = [
  { company_id: 1, symbol: 'ABJC', name: 'Servair', net_return_percent: 5, total_volatility_percent: 3, risk_adjusted_ratio: 1.6 },
  { company_id: 2, symbol: 'SNTS', name: 'Sonatel', net_return_percent: -2, total_volatility_percent: 8, risk_adjusted_ratio: -0.25 },
]

const liquidityRow = {
  symbol: 'ABJC', name: 'Servair', coverage_percent: 90, last_book_date: END, last_session_date: END,
}

const DOCUMENT = {
  id: 7, title: 'Présentation investisseurs', original_filename: 'p.pdf', file_size: 10, uploaded_at: '2026-10-01',
  text_extracted: true, extraction_method: 'pdf', extraction_error: null, markdown_status: 'success',
}

const globalAnalysis = (id: number) => ({
  id, chart_type: 'company_dashboard', parameters: {}, provider: 'test', model: 'm', status: 'success', error_message: null, rating: 4,
  notes: null, period: 'nov.', summary: `Résumé ${id}`, methodology_explained: null, key_observations: ['obs'], notable_points: ['point'],
  suggested_charts: [], suggested_table: null, disclaimer: '', cached: false, created_at: '2026-11-05',
})

export const RESPONSES: Record<string, unknown> = {
  'api_companies.php:list': COMPANIES,
  'api_quotes.php:recent_trading_dates': { dates: DAYS, start_date: START, end_date: END },
  'api_signals.php:get': {
    company_id: 1, symbol: 'ABJC', name: 'Servair', sector: null, close_price: 1500, variation_percent: 1.25, score: 1, label: 'Achat',
    indicators_used: 2, details: { rsi: { signal: 1, reason: 'RSI bas' }, macd: { signal: -1, reason: 'MACD négatif' } }, liquidity: 'Faible',
    confidence_penalized_by_liquidity: true, atr_14: 12,
  },
  'api_dividends.php:ranking': {
    rows: [{ company_id: 1, symbol: 'ABJC', yield_percent: 6.2, last_amount: 93, last_date: '2026-07-01' }, { company_id: 2, symbol: 'SNTS', yield_percent: null }],
  },
  'api_order_book.php:ranking': {
    rows: [
      { ...liquidityRow, company_id: 1, liquidity_score: 50, last_ask_qty: 300, last_session_volume: 120 },
      { ...liquidityRow, company_id: 2, symbol: 'SNTS', name: 'Sonatel', liquidity_score: 90, last_ask_qty: null, last_session_volume: 9000 },
    ],
  },
  'api_quotes.php:risk_adjusted': RISK_ADJUSTED,
  'api_quotes.php:ohlc': DAYS.map((date, i) => ({ date, open: 100 + i, high: 110 + i, low: 90 + i, close: 105 + i, volume: 50 * i, turnover: 1000 })),
  'api_technical_indicators.php:get_indicators': DAYS.map((trading_date, i) => ({
    trading_date, sma_10: '101', sma_20: null, sma_50: null, vwap: '102', adx_14: '20', stoch_k: '30', stoch_d: '31', roc_12: null, obv: '500', rsi_14: String(40 + i),
  })),
  'api_signals.php:crossovers': [{ date: DAYS[1], pair: '10/20', type: 'golden', fast_value: 1, slow_value: 1 }],
  'api_signals.php:divergence': [{ date: DAYS[1], type: 'bearish' }],
  'api_quotes.php:compare': [
    { company_id: 1, symbol: 'ABJC', name: 'Servair', data: [
      { date: `${START} 09:30:00`, price: '100', volume: '10', variation: '0.5' },
      { date: `${START} 09:40:00`, price: '101', volume: '25', variation: '1.5' },
      { date: `${END} 09:30:00`, price: '99', volume: '5', variation: null },
    ] },
  ],
  'api_fundamentals.php:list': [{ company_id: 1, symbol: 'ABJC', pe_ratio: 9 }],
  'api_bulletin_corporate_actions.php:list': {
    actions: [{ id: 3, event_date: '2026-07-01', action_type: 'dividende', amount: 93, currency: 'FCFA', description: 'Dividende 2025' }], count: 1, pending_bulletins: [], pending_count: 0,
  },
  'api_reports.php:list': [
    { id: 11, report_type: 'Annuel', title: 'Rapport 2025', publish_date: '2026-04-30', file_url: '', text_extracted: true, markdown_status: 'success', analyses_count: 2, analyzed_models: ['m'] },
  ],
  'api_report_analysis.php:stats': {
    company_id: 1, documents_included: false, total_reports: 4, analyzed_reports: 2, pending_reports: 2, total_documents: 1, analyzed_documents: 0, pending_documents: 1,
    verdict_distribution: [{ verdict: 'sous-coté', count: 2 }], risk_category_distribution: [{ category: 'Marché', count: 3 }],
    financial_trend: [1, 2].map((i) => ({ source_type: 'report', source_id: i, source_title: `R${i}`, publish_date: `202${i}-04-30`, revenue: i * 1e9, net_income: -i * 1e8, verdict: null })),
  },
  'api_company_documents.php:list': [{ ...DOCUMENT, company_id: 1, analyses_count: 1, analyzed_models: ['m'] }],
  'api_company_documents.php:get': {
    ...DOCUMENT, company: { id: 1, symbol: 'ABJC', name: 'Servair' }, extracted_text: 'texte brut', char_count: 1200, formatted_markdown: '# Titre\n\n| a |\n|---|\n| 1 |', markdown_error: null,
  },
  'api_company_document_analysis.php:get': {
    id: 1, provider: 'test', model: 'm', status: 'success', error_message: null, disclaimer: 'Avertissement', cached: true,
    analysis: { executive_summary: 'Synthèse', valuation_assessment: { verdict: 'surcoté' }, risks: [{ category: 'Marché', description: 'Risque' }], swot: { strengths: ['F'], weaknesses: ['f'] } },
  },
  'api_chart_analysis.php:list_by_company': [globalAnalysis(1), globalAnalysis(2)],
  'api_backtest.php:run': {
    total_trades: 3, win_rate_percent: 66, strategy_return_percent: 4, buy_hold_return_percent: 2, fees_percent: 2.4, dividends_percent: 1, delayed_sessions: 0, open_position: null,
    insufficient_history: true, trading_days: 3, rule: 'signal_score', equity_curve: [], trades: [],
  },
  'api_quotes.php:relative_strength': [{ company_id: 1, data: DAYS.map((date, i) => ({ date, relative_strength: i })) }],
  'api_quotes.php:total_variation': [{ company_id: 1, data: DAYS.map((date, i) => ({ date, total_variation_percent: i })) }],
  'api_risk_metrics.php:compute': [{ company_id: 1, insufficient_history: false, cagr_percent: 3, annualized_volatility_percent: 12, sharpe_ratio: 1, sortino_ratio: 1, max_drawdown_percent: -5, calmar_ratio: 1, var_percent: -2, cvar_percent: -3, beta: 0.4 }],
  'api_screener.php:screen': [{ company_id: 1, symbol: 'ABJC', rsi_14: 55, score: 1, label: 'Achat', liquidity: 'Faible', volume: 120, period_performance_percent: 5, sector_rank: 1, sector_size: 4 }],
  'api_quotes.php:liquidity_history': [{ company_id: 1, data: DAYS.map((date) => ({ date, avg_volume: 200, liquidity: 'Moyenne' })) }],
  'api_quotes.php:sector_performance': [{ sector_id: 2, sector_name: 'Consommation', data: DAYS.map((date) => ({ date, index_value: 100, companies_count: 4 })) }],
  'api_quotes.php:market_breadth': DAYS.map((date) => ({ date, gainers: 10, losers: 5, unchanged: 30 })),
  'api_data_quality.php:reconciliation': [{ symbol: 'ABJC' }],
  'api_data_quality.php:price_jumps': [{ symbol: 'SNTS' }],
  'api_data_quality.php:missing_days': [{ company_id: 1, expected_days: 20, missing_days: 2 }],
}
