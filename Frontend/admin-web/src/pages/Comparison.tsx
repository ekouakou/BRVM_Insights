import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { callApi } from '../lib/apiClient'
import { useCompanies } from '../lib/useCompanies'
import { todayIso } from '../lib/format'
import { usePeriod } from '../lib/usePeriod'
import { compareNullable, type SortDir } from '../lib/sort'
import { downloadCsv } from '../lib/csv'
import type {
  CompanyPriceSeries,
  CompanyWithReports,
  ComparisonResult,
  ShareTurnover,
  CorrelationResult,
  RelativeStrengthSeries,
  RiskAdjustedResult,
  RiskMetricsRow,
  TotalVariationSeries,
} from '../lib/types'
import { Button, Card, ErrorState, InfoPanel, Input, LoadingState, Select, SortableTh, StarRating, StatTile, Tabs } from '../components/ui'
import { IconButton, TrashIcon } from '../components/icons'
import { groupCompaniesBySector, useCompanyColors, usePersistedSelection } from '../lib/companyGroups'
import { SelectedCompanyColors } from '../components/CompanyColorPicker'
import { CompanyCarouselGroup } from '../components/CompanyCarousel'
import { LiquidityComparisonPanel } from '../components/LiquidityComparison'
import { DividendComparisonPanel } from '../components/DividendComparison'
import { ChartAiAnalysis } from '../components/ChartAiAnalysis'
import { AnalysisHistoryList } from '../components/AnalysisHistoryList'
import { VolatilityCharts } from '../components/VolatilityCharts'
import { AI_MODELS, type AiProvider } from '../lib/aiModels'

type Group = 'comparaison' | 'statistiques'
type ComparisonSubTab = 'price' | 'volume' | 'turnover' | 'liquidite' | 'dividendes' | 'reports'
type StatsSubTab = 'total_variation' | 'correlation' | 'risk_adjusted' | 'relative_strength' | 'risk_metrics_advanced' | 'volatilite'
type DisplayMode = 'total' | 'split' | 'both'

type RiskAdjustedSortKey = 'symbol' | 'net_return_percent' | 'total_volatility_percent' | 'risk_adjusted_ratio'
type RiskMetricsSortKey =
  | 'symbol'
  | 'net_return_percent'
  | 'total_return_percent'
  | 'cagr_percent'
  | 'annualized_volatility_percent'
  | 'sharpe_ratio'
  | 'sortino_ratio'
  | 'max_drawdown_percent'
  | 'calmar_ratio'
  | 'var_percent'
  | 'cvar_percent'
  | 'skewness'
  | 'excess_kurtosis'
  | 'beta'

/** Moyenne des corrélations hors diagonale (symboles ∈ `subset` si fourni) — un résumé chiffré de la diversification d'une sélection, plutôt que de devoir balayer toute la matrice à l'œil. */
function averageCorrelation(data: CorrelationResult, subset?: string[]): number | null {
  const symbols = subset && subset.length > 0 ? data.symbols.filter((s) => subset.includes(s)) : data.symbols
  let sum = 0
  let count = 0
  for (let i = 0; i < symbols.length; i++) {
    for (let j = i + 1; j < symbols.length; j++) {
      const v = data.matrix[symbols[i]]?.[symbols[j]]
      if (v !== null && v !== undefined) {
        sum += v
        count++
      }
    }
  }
  return count > 0 ? sum / count : null
}

/**
 * Rendu du résultat d'une comparaison — extrait en composant pour
 * l'instancier deux fois côte à côte en mode "Comparer 2 fournisseurs".
 */
function ComparisonResultView({
  result,
  onRate,
  onDelete,
}: {
  result: ComparisonResult
  onRate?: (id: number, rating: number) => void
  onDelete?: (id: number) => void
}) {
  if (!result.analysis) return null

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span>
            {result.companies.map((c) => c.symbol).join(', ')} · {result.start_date} → {result.end_date} · {result.provider}/{result.model}
            {result.cached && ' · depuis le cache'}
          </span>
          <span className="flex items-center gap-2">
            {onRate && <StarRating value={result.rating} onChange={(rating) => onRate(result.id, rating)} />}
            {onDelete && (
              <IconButton
                title="Supprimer cette comparaison"
                tone="danger"
                onClick={() => {
                  if (window.confirm('Supprimer définitivement cette comparaison ? Cette action est irréversible.')) {
                    onDelete(result.id)
                  }
                }}
              >
                <TrashIcon />
              </IconButton>
            )}
          </span>
        </div>
        <p className="text-sm leading-relaxed text-gray-800 dark:text-gray-200">{result.analysis.comparative_summary}</p>
      </Card>

      {result.analysis.cross_company_ranking && (
        <Card title="Classement comparatif">
          <p className="text-sm text-gray-800 dark:text-gray-200">{result.analysis.cross_company_ranking}</p>
        </Card>
      )}

      {result.analysis.trend_analysis && result.analysis.trend_analysis.length > 0 && (
        <Card title="Tendance par entreprise">
          <div className="flex flex-col gap-4">
            {result.analysis.trend_analysis.map((t) => (
              <div key={t.company_symbol}>
                <div className="text-sm font-semibold">{t.company_symbol} — {t.company_name}</div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  CA: {t.revenue_trend_percent ?? '—'}% · Résultat net: {t.net_income_trend_percent ?? '—'}%
                </div>
                <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{t.narrative}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {result.analysis.price_correlation_note && (
          <Card title="Corrélation cours / fondamentaux">
            <p className="text-sm text-gray-800 dark:text-gray-200">{result.analysis.price_correlation_note}</p>
          </Card>
        )}
        {result.analysis.risks_evolution && (
          <Card title="Évolution des risques">
            <p className="text-sm text-gray-800 dark:text-gray-200">{result.analysis.risks_evolution}</p>
          </Card>
        )}
      </div>

      {result.analysis.decision_support_notes && result.analysis.decision_support_notes.length > 0 && (
        <Card title="Points d’appui à la décision">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {result.analysis.decision_support_notes.map((d) => (
              <div key={d.company_symbol} className="rounded-md border border-gray-200 p-3 dark:border-gray-800">
                <div className="mb-1 text-sm font-semibold">{d.company_symbol}</div>
                <div className="mb-1 text-sm"><span className="font-medium text-emerald-600 dark:text-emerald-400">Bull:</span> {d.bull_case}</div>
                <div className="mb-1 text-sm"><span className="font-medium text-red-600 dark:text-red-400">Bear:</span> {d.bear_case}</div>
                <ul className="mt-1 list-disc pl-4 text-xs text-gray-600 dark:text-gray-400">
                  {d.key_watch_points.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {result.chart_data?.price_series.map((serie) => (
        serie.data.length >= 2 && (
          <Card key={serie.company_id} title={`Cours — ${serie.symbol}`}>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={serie.data}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={70} />
                <Tooltip />
                <Line type="monotone" dataKey="close" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        )
      ))}

      {result.chart_data?.financials_series.map((serie) => (
        serie.data.length > 0 && (
          <Card key={serie.company_id} title={`Chiffres clés dans le temps — ${serie.symbol}`}>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={serie.data}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="publish_date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={80} />
                <Tooltip />
                <Bar dataKey="revenue" fill="var(--chart-1)" name="Chiffre d'affaires" />
                <Bar dataKey="net_income" fill="var(--chart-soft)" name="Résultat net" />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        )
      ))}

      <p className="text-xs italic text-gray-400">{result.disclaimer}</p>
    </div>
  )
}

export function Comparison() {
  // Sélection d'entreprises unique, partagée par tout ce qui est
  // "comparaison entre entreprises" (groupe Comparaison : rapports IA, cours,
  // volumes, rotation du flottant, liquidité, dividendes — groupe
  // Statistiques : variation totale, corrélation, performance ajustée au
  // risque, force relative, métriques de risque, volatilité), plus la page
  // Cotations (qui reste dédiée à une entreprise à la fois).
  const queryClient = useQueryClient()
  const [group, setGroup] = useState<Group>('comparaison')
  const [comparisonTab, setComparisonTab] = useState<ComparisonSubTab>('price')
  const [statsTab, setStatsTab] = useState<StatsSubTab>('total_variation')
  const [selected, setSelected] = usePersistedSelection('brvm_comparison_selection')
  const { colorFor, setColor, overrides: colorOverrides } = useCompanyColors()
  const { startDate, setStartDate, endDate, setEndDate } = usePeriod()

  const companiesQuery = useCompanies()
  const companies = companiesQuery.data ?? []
  const { sectors, unclassified } = useMemo(() => groupCompaniesBySector(companiesQuery.data ?? []), [companiesQuery.data])

  function toggle(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  // --- Groupe « Comparaison » -------------------------------------------
  const [historyOverride, setHistoryOverride] = useState<ComparisonResult | null>(null)
  const [compareMode, setCompareMode] = useState(false)
  const [compareLeftId, setCompareLeftId] = useState<number | null>(null)
  const [compareRightId, setCompareRightId] = useState<number | null>(null)

  const [reportType, setReportType] = useState('')
  const [provider, setProvider] = useState<AiProvider>('gemini')
  const [model, setModel] = useState('')
  const modelListId = useId()

  const [priceGranularity, setPriceGranularity] = useState<'daily' | 'intraday'>('daily')
  const [showPercent, setShowPercent] = useState(true)

  // Nombre de rapports au texte extrait par entreprise — la comparaison IA
  // (class/ReportComparisonService.php) exige text_extracted=1 sur les
  // rapports pris en compte. Une entreprise sans rapport traité reste
  // sélectionnable (utile pour les cours/volumes/rotation), mais est exclue
  // de l'appel à l'analyse IA elle-même — voir aiReadySelected plus bas.
  const reportsReadinessQuery = useQuery({
    queryKey: ['companies-with-reports'],
    queryFn: () => callApi<CompanyWithReports[]>('api_reports.php', 'list_companies'),
  })
  const readyCompanyIds = new Set(
    (reportsReadinessQuery.data ?? []).filter((c) => (c.reports_with_text ?? 0) > 0).map((c) => c.company_id)
  )
  const aiReadySelected = selected.filter((id) => readyCompanyIds.has(id))
  const notReadySelected = selected.filter((id) => !readyCompanyIds.has(id))

  const compareMutation = useMutation({
    mutationFn: (forceRefresh: boolean) =>
      callApi<ComparisonResult>('api_report_comparison.php', 'compare', {
        company_ids: aiReadySelected,
        start_date: startDate,
        end_date: endDate,
        report_type: reportType || undefined,
        provider,
        model: model || undefined,
        force_refresh: forceRefresh,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['report-comparison-history', aiReadySelected, startDate, endDate, reportType] })
    },
  })

  const historyQuery = useQuery({
    queryKey: ['report-comparison-history', aiReadySelected, startDate, endDate, reportType],
    queryFn: () =>
      callApi<ComparisonResult[]>('api_report_comparison.php', 'history', {
        company_ids: aiReadySelected,
        start_date: startDate,
        end_date: endDate,
        report_type: reportType || undefined,
      }),
    enabled: aiReadySelected.length > 0,
  })

  const rateMutation = useMutation({
    mutationFn: ({ id, rating }: { id: number; rating: number }) =>
      callApi<ComparisonResult>('api_report_comparison.php', 'rate', { id, rating }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['report-comparison-history', aiReadySelected, startDate, endDate, reportType] })
      setHistoryOverride((prev) => (prev && prev.id === updated.id ? updated : prev))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi<null>('api_report_comparison.php', 'delete', { id }),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['report-comparison-history', aiReadySelected, startDate, endDate, reportType] })
      setHistoryOverride((prev) => (prev && prev.id === id ? null : prev))
      if (compareMutation.data?.id === id) compareMutation.reset()
      if (compareLeftId === id) setCompareLeftId(null)
      if (compareRightId === id) setCompareRightId(null)
    },
  })

  // Cours comparés (clôtures quotidiennes ou relevés intrajournaliers) —
  // repris de l'ancienne section "Comparaison" de la page Cotations.
  const priceIsLive = priceGranularity === 'intraday' && endDate >= todayIso()
  const priceQuery = useQuery({
    queryKey: ['compare-price', selected, priceGranularity, startDate, endDate],
    queryFn: () =>
      callApi<CompanyPriceSeries[]>('api_quotes.php', 'compare', {
        company_ids: selected,
        ...(priceGranularity === 'intraday' ? { granularity: 'intraday' } : {}),
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'comparaison' && comparisonTab === 'price' && selected.length > 0 && startDate <= endDate,
    refetchInterval: priceIsLive ? 60_000 : false,
  })

  // Volumes intrajournaliers des entreprises sélectionnées sur une plage de
  // dates — même action que la comparaison de cours (api_quotes.php,
  // `compare` en granularity=intraday), mais on lit ici le champ `volume`
  // plutôt que `price`.
  const volumeIsLive = endDate >= todayIso()
  const intradayVolumeQuery = useQuery({
    queryKey: ['compare-intraday-volume', selected, startDate, endDate],
    queryFn: () =>
      callApi<CompanyPriceSeries[]>('api_quotes.php', 'compare', {
        company_ids: selected,
        granularity: 'intraday',
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'comparaison' && comparisonTab === 'volume' && selected.length > 0 && startDate <= endDate,
    refetchInterval: volumeIsLive ? 60_000 : false,
  })

  // Taux de rotation du flottant (actions en circulation vs volume total
  // échangé) sur la période de la page.
  const turnoverQuery = useQuery({
    queryKey: ['share-turnover', selected, startDate, endDate],
    queryFn: () =>
      callApi<ShareTurnover[]>('api_quotes.php', 'share_turnover', {
        company_ids: selected,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'comparaison' && comparisonTab === 'turnover' && selected.length > 0,
  })

  const result = historyOverride ?? compareMutation.data
  const history = historyQuery.data ?? []
  const compareLeft = history.find((h) => h.id === compareLeftId) ?? null
  const compareRight = history.find((h) => h.id === compareRightId) ?? null

  const priceSeries = priceQuery.data ?? []
  // Un seul jour affiché : uniquement l'heure (HH:MM) sur l'axe X ; sur
  // plusieurs jours, la date reste dans la clé pour ne pas fusionner des
  // heures identiques de jours différents (même principe pour les deux
  // graphes intrajournaliers de cette page).
  const priceSingleDay = priceGranularity === 'intraday' && startDate === endDate
  const priceChartData = useMemo(() => {
    const byKey = new Map<string, Record<string, number | string>>()
    for (const serie of priceQuery.data ?? []) {
      const basePrice = serie.data.length > 0 ? Number(serie.data[0].price) : 0
      for (const point of serie.data) {
        const key =
          priceGranularity !== 'intraday' ? point.date : priceSingleDay ? point.date.slice(11, 16) : point.date.slice(0, 16)
        const row = byKey.get(key) ?? { date: key }
        const price = Number(point.price)
        row[serie.symbol] = showPercent ? (basePrice ? (price / basePrice - 1) * 100 : 0) : price
        byKey.set(key, row)
      }
    }
    return Array.from(byKey.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  }, [priceQuery.data, showPercent, priceGranularity, priceSingleDay])

  const volumeSeries = intradayVolumeQuery.data ?? []
  const volumeSingleDay = startDate === endDate
  const volumeChartData = useMemo(() => {
    const byKey = new Map<string, Record<string, number | string>>()
    for (const serie of intradayVolumeQuery.data ?? []) {
      for (const point of serie.data) {
        const key = volumeSingleDay ? point.date.slice(11, 16) : point.date.slice(0, 16)
        const row = byKey.get(key) ?? { time: key }
        row[serie.symbol] = Number(point.volume)
        byKey.set(key, row)
      }
    }
    return Array.from(byKey.values()).sort((a, b) => String(a.time).localeCompare(String(b.time)))
  }, [intradayVolumeQuery.data, volumeSingleDay])

  // --- Groupe « Statistiques » -------------------------------------------
  const [displayMode, setDisplayMode] = useState<DisplayMode>('total')

  // Sous-sélection propre à chaque tableau, indépendante de `selected` (qui
  // pilote aussi les autres graphes de cette page) — permet d'analyser un
  // sous-ensemble des entreprises déjà comparées sans changer la sélection
  // globale. Toujours un sous-ensemble de `selected` en pratique (ces
  // tableaux n'affichent que les entreprises cochées ci-dessus).
  const [correlationSelected, setCorrelationSelected] = useState<string[]>([])
  const [riskAdjustedSelected, setRiskAdjustedSelected] = useState<number[]>([])
  const [riskMetricsSelected, setRiskMetricsSelected] = useState<number[]>([])
  const [riskAdjustedSort, setRiskAdjustedSort] = useState<{ key: RiskAdjustedSortKey; dir: SortDir } | null>(null)
  const [riskMetricsSort, setRiskMetricsSort] = useState<{ key: RiskMetricsSortKey; dir: SortDir } | null>(null)

  const totalVariationQuery = useQuery({
    queryKey: ['total-variation', selected, startDate, endDate],
    queryFn: () =>
      callApi<TotalVariationSeries[]>('api_quotes.php', 'total_variation', {
        company_ids: selected,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'statistiques' && selected.length > 0 && startDate <= endDate,
  })

  const correlationQuery = useQuery({
    queryKey: ['correlation', selected, startDate, endDate],
    queryFn: () =>
      callApi<CorrelationResult>('api_quotes.php', 'correlation', {
        company_ids: selected,
        end_date: endDate,
        days: 90,
      }),
    enabled: group === 'statistiques' && selected.length >= 2 && startDate <= endDate,
  })

  const riskAdjustedQuery = useQuery({
    queryKey: ['risk-adjusted', selected, startDate, endDate],
    queryFn: () =>
      callApi<RiskAdjustedResult[]>('api_quotes.php', 'risk_adjusted', {
        company_ids: selected,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'statistiques' && selected.length > 0 && startDate <= endDate,
  })

  const relativeStrengthQuery = useQuery({
    queryKey: ['relative-strength', selected, startDate, endDate],
    queryFn: () =>
      callApi<RelativeStrengthSeries[]>('api_quotes.php', 'relative_strength', {
        company_ids: selected,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'statistiques' && selected.length > 0 && startDate <= endDate,
  })

  // Sharpe/Sortino réels, Max Drawdown, Calmar, VaR/CVaR, skewness/
  // kurtosis, bêta — voir TODO_ANALYSES.md, points 17-22. Distinct de
  // `risk_adjusted` ci-dessus (ratio simplifié déjà existant).
  const riskMetricsQuery = useQuery({
    queryKey: ['risk-metrics-advanced', selected, startDate, endDate],
    queryFn: () =>
      callApi<RiskMetricsRow[]>('api_risk_metrics.php', 'compute', {
        company_ids: selected,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: group === 'statistiques' && selected.length > 0 && startDate <= endDate,
  })

  const series = totalVariationQuery.data ?? []

  function toggleCorrelationRow(symbol: string) {
    setCorrelationSelected((prev) => (prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [...prev, symbol]))
  }
  function toggleRiskAdjustedRow(id: number) {
    setRiskAdjustedSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }
  function toggleRiskMetricsRow(id: number) {
    setRiskMetricsSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function toggleRiskAdjustedSort(key: RiskAdjustedSortKey) {
    setRiskAdjustedSort((prev) => (prev?.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))
  }
  function toggleRiskMetricsSort(key: RiskMetricsSortKey) {
    setRiskMetricsSort((prev) => (prev?.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))
  }

  const sortedRiskAdjusted = useMemo(() => {
    const data = riskAdjustedQuery.data ?? []
    if (!riskAdjustedSort) return data
    const { key, dir } = riskAdjustedSort
    const valueOf = (r: RiskAdjustedResult): number | string | null =>
      key === 'symbol' ? r.symbol : r[key]
    return [...data].sort((a, b) => compareNullable(valueOf(a), valueOf(b), dir))
  }, [riskAdjustedQuery.data, riskAdjustedSort])

  const sortedRiskMetrics = useMemo(() => {
    const data = riskMetricsQuery.data ?? []
    if (!riskMetricsSort) return data
    const { key, dir } = riskMetricsSort
    const valueOf = (r: RiskMetricsRow): number | string | null =>
      key === 'symbol' ? r.symbol : r[key]
    return [...data].sort((a, b) => compareNullable(valueOf(a), valueOf(b), dir))
  }, [riskMetricsQuery.data, riskMetricsSort])

  const bestRiskAdjusted = useMemo(() => {
    const data = riskAdjustedQuery.data ?? []
    return data.reduce<RiskAdjustedResult | null>(
      (best, r) => (r.risk_adjusted_ratio !== null && (best === null || r.risk_adjusted_ratio > best.risk_adjusted_ratio!) ? r : best),
      null,
    )
  }, [riskAdjustedQuery.data])

  const avgCorrelation = useMemo(() => {
    if (!correlationQuery.data) return null
    return averageCorrelation(correlationQuery.data, correlationSelected.length > 0 ? correlationSelected : undefined)
  }, [correlationQuery.data, correlationSelected])

  const bestSharpe = useMemo(() => {
    const data = riskMetricsQuery.data ?? []
    return data.reduce<RiskMetricsRow | null>(
      (best, r) => (r.sharpe_ratio !== null && (best === null || r.sharpe_ratio > best.sharpe_ratio!) ? r : best),
      null,
    )
  }, [riskMetricsQuery.data])

  function exportRiskAdjustedCsv() {
    downloadCsv(
      `brvm_performance_ajustee_risque_${startDate}_${endDate}.csv`,
      ['Symbole', 'Entreprise', 'Rendement net (%)', 'Volatilité totale (%)', 'Ratio rendement/risque'],
      sortedRiskAdjusted.map((r) => [r.symbol, r.name, r.net_return_percent, r.total_volatility_percent, r.risk_adjusted_ratio]),
    )
  }

  function exportRiskMetricsCsv() {
    downloadCsv(
      `brvm_metriques_risque_avancees_${startDate}_${endDate}.csv`,
      [
        'Symbole', 'Entreprise', 'Rdt net (%)', 'Rdt dividendes compris (%)', 'CAGR (%)', 'Vol. annualisée (%)', 'Sharpe', 'Sortino',
        'Max Drawdown (%)', 'Calmar', 'VaR 95% (%)', 'CVaR 95% (%)', 'Skewness', 'Excess kurtosis', 'Bêta',
      ],
      sortedRiskMetrics.map((r) => [
        r.symbol, r.name, r.net_return_percent, r.total_return_percent,
        r.insufficient_history ? null : r.cagr_percent,
        r.insufficient_history ? null : r.annualized_volatility_percent,
        r.insufficient_history ? null : r.sharpe_ratio,
        r.insufficient_history ? null : r.sortino_ratio,
        r.insufficient_history ? null : r.max_drawdown_percent,
        r.insufficient_history ? null : r.calmar_ratio,
        r.insufficient_history ? null : r.var_percent,
        r.insufficient_history ? null : r.cvar_percent,
        r.insufficient_history ? null : r.skewness,
        r.insufficient_history ? null : r.excess_kurtosis,
        r.insufficient_history ? null : r.beta,
      ]),
    )
  }

  // Un point par jour (agrégat quotidien par construction, pas de vue
  // intrajournalière ici) — une colonne par entreprise et par courbe
  // affichée (total / hausses / baisses selon le mode choisi). Les baisses
  // sont stockées en négatif pour que leur aire se dessine sous la ligne
  // zéro (convention hausse en vert au-dessus / baisse en rouge en-dessous).
  const chartData = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string>>()
    for (const serie of totalVariationQuery.data ?? []) {
      for (const point of serie.data) {
        const row = byDate.get(point.date) ?? { date: point.date }
        if (displayMode === 'total' || displayMode === 'both') {
          row[`${serie.symbol} · total`] = Number(point.total_variation_percent)
        }
        if (displayMode === 'split' || displayMode === 'both') {
          row[`${serie.symbol} · hausses`] = Number(point.total_gain_percent)
          row[`${serie.symbol} · baisses`] = -Number(point.total_loss_percent)
        }
        byDate.set(point.date, row)
      }
    }
    return Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  }, [totalVariationQuery.data, displayMode])

  // Couleur par entreprise partout (colorFor, comme pour le reste de
  // l'app) — le vert/rouge universel rendait la comparaison entre
  // entreprises impossible dès qu'on en sélectionnait plusieurs. Simples
  // lignes, sans remplissage : les baisses restent en négatif (sous la
  // ligne zéro) avec un trait en pointillé, les hausses au-dessus en trait
  // continu — direction + style de trait, même couleur = même entreprise.
  const lines = useMemo(() => {
    const result: { key: string; color: string; width: number; dasharray?: string }[] = []
    for (const serie of totalVariationQuery.data ?? []) {
      const color = colorFor(serie.company_id, selected)
      if (displayMode === 'total' || displayMode === 'both') {
        result.push({ key: `${serie.symbol} · total`, color, width: displayMode === 'both' ? 2.5 : 2 })
      }
      if (displayMode === 'split' || displayMode === 'both') {
        result.push({ key: `${serie.symbol} · hausses`, color, width: 1.5 })
        result.push({ key: `${serie.symbol} · baisses`, color, width: 1.5, dasharray: '4 2' })
      }
    }
    return result
  }, [totalVariationQuery.data, displayMode, colorFor, selected])

  const relativeStrengthSeries = relativeStrengthQuery.data ?? []
  const relativeStrengthChartData = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string>>()
    for (const serie of relativeStrengthQuery.data ?? []) {
      for (const point of serie.data) {
        const row = byDate.get(point.date) ?? { date: point.date }
        if (point.relative_strength !== null) {
          row[serie.symbol] = point.relative_strength
        }
        // Même valeur d'indice pour toutes les entreprises à une date donnée
        // (renvoyée en double par série côté backend) — affichée une seule
        // fois ici comme ligne de référence, pour que "vs BRVM-COMPOSITE"
        // (texte de l'onglet) corresponde à une valeur visible sur le
        // graphe et pas seulement à un concept mentionné dans le texte.
        if (point.index_variation_percent !== null) {
          row['BRVM-COMPOSITE'] = point.index_variation_percent
        }
        byDate.set(point.date, row)
      }
    }
    return Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  }, [relativeStrengthQuery.data])

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Comparaison & statistiques</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Rapports (IA), cours, volumes, liquidité, dividendes, rotation du flottant, et mesures statistiques de
          performance/risque — tout au même endroit. Coche des entreprises ci-dessous, regroupées par secteur
          d'activité.
        </p>
      </div>

      <Card>
        <div className="flex flex-col gap-4">
          <div>
            <span className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Entreprises</span>
            <CompanyCarouselGroup
              sectors={sectors}
              unclassified={unclassified}
              selectedIds={selected}
              onToggle={toggle}
              colorFor={colorFor}
              getTitle={group === 'comparaison' ? (c) => (readyCompanyIds.has(c.company_id) ? undefined : "Aucun rapport avec texte extrait — exclue de l'analyse IA (reste disponible pour cours/volumes/rotation)") : undefined}
              renderMarker={group === 'comparaison' ? (c) => (!readyCompanyIds.has(c.company_id) ? <span className="opacity-70">·</span> : null) : undefined}
            />
            {group === 'comparaison' && (
              <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
                · = pas de rapport traité (exclue de l'analyse IA ci-dessous, disponible pour le reste)
              </p>
            )}
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="mt-1.5 text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
              >
                Tout décocher
              </button>
            )}
            <div className="mt-2">
              <SelectedCompanyColors
                companies={companies}
                selectedIds={selected}
                colorFor={colorFor}
                setColor={setColor}
                overrides={colorOverrides}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début</span>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin</span>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
            {startDate > endDate && (
              <p className="pb-2 text-sm text-red-600 dark:text-red-400">La date de début doit précéder la date de fin.</p>
            )}
          </div>
        </div>
      </Card>

      {selected.length === 0 && (
        <p className="text-sm text-gray-400 dark:text-gray-500">Sélectionne une ou plusieurs entreprises ci-dessus pour commencer.</p>
      )}

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Vue</span>
        <div className="w-fit flex gap-1 rounded-md border border-gray-300 p-0.5 dark:border-gray-700">
          {(
            [
              { value: 'comparaison', label: 'Comparaison' },
              { value: 'statistiques', label: 'Statistiques' },
            ] as { value: Group; label: string }[]
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setGroup(opt.value)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                group === opt.value
                  ? 'bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white'
                  : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {group === 'comparaison' && (
        <>
          <Tabs
            tabs={[
              { id: 'price', label: 'Cours' },
              { id: 'volume', label: 'Volumes' },
              { id: 'turnover', label: 'Rotation du flottant' },
              { id: 'liquidite', label: 'Liquidité & carnet' },
              { id: 'dividendes', label: 'Dividendes' },
              { id: 'reports', label: 'Rapports (IA)' },
            ]}
            active={comparisonTab}
            onChange={(id) => setComparisonTab(id as ComparisonSubTab)}
          />

          {comparisonTab === 'price' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Superposer les cours de plusieurs entreprises sur un même
                  graphe pour comparer leurs trajectoires — repérer laquelle a le mieux performé, ou si elles évoluent
                  en phase ou non.
                </p>
                <p>
                  <strong>Mode « Variation en % » (recommandé, activé par défaut).</strong> Chaque courbe est recalée à
                  0% au premier jour de la période affichée : ça permet de comparer des entreprises dont le cours brut
                  est à des échelles totalement différentes (ex : 70 FCFA vs 38 900 FCFA) sur un même graphe lisible.
                  Décoche la case pour voir les cours bruts en FCFA à la place — utile pour connaître le niveau de prix
                  réel, mais rend la comparaison de trajectoires plus difficile entre titres d'échelles différentes.
                </p>
                <p>
                  <strong>Granularité.</strong> « Clôtures quotidiennes » trace un point par jour de bourse ; «
                  Intrajournalier » trace un point par relevé (~toutes les 10 min en séance) pour une même journée ou une
                  plage courte — utile pour observer un mouvement en cours de séance plutôt que sa clôture.
                </p>
              </InfoPanel>

              {selected.length > 0 && (
                <Card title="Cours comparés">
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    En % (recommandé), chaque courbe part de 0 au début de la période : ça permet de comparer des entreprises
                    dont le cours brut est à des échelles très différentes (ex: 70 FCFA vs 38 900 FCFA) sur un même graphe.
                    Décoche « Variation en % » pour voir les cours bruts en FCFA à la place.
                  </p>
                  <div className="mb-3 flex flex-wrap items-end gap-4">
                    <label className="w-40">
                      <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Granularité</span>
                      <Select value={priceGranularity} onChange={(e) => setPriceGranularity(e.target.value as 'daily' | 'intraday')}>
                        <option value="daily">Clôtures quotidiennes</option>
                        <option value="intraday">Intrajournalier</option>
                      </Select>
                    </label>
                    <label className="flex items-center gap-2 pb-2 text-sm text-gray-700 dark:text-gray-300">
                      <input type="checkbox" checked={showPercent} onChange={(e) => setShowPercent(e.target.checked)} />
                      Variation en % (recommandé)
                    </label>
                  </div>

                  {priceQuery.isLoading && <LoadingState label="Chargement des cotations…" />}
                  {priceQuery.error && <ErrorState message={(priceQuery.error as Error).message} />}
                  {priceQuery.data && priceChartData.length === 0 && (
                    <p className="text-sm text-gray-500 dark:text-gray-400">Aucune cotation trouvée pour la sélection sur cette période.</p>
                  )}
                  {priceChartData.length > 0 && (
                    <ResponsiveContainer width="100%" height={320}>
                      <LineChart data={priceChartData}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                        <YAxis
                          domain={['auto', 'auto']}
                          tick={{ fontSize: 11 }}
                          width={60}
                          tickFormatter={(v: number) => (showPercent ? `${v.toFixed(1)}%` : String(v))}
                        />
                        {showPercent && <ReferenceLine y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />}
                        <Tooltip
                          labelFormatter={(label) => (priceGranularity === 'intraday' ? `Heure : ${label}` : `Date : ${label}`)}
                          formatter={(value, name) =>
                            showPercent ? [`${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(2)}%`, name] : [value, name]
                          }
                        />
                        <Legend />
                        {priceSeries.map((serie) => (
                          <Line
                            key={serie.company_id}
                            type="monotone"
                            dataKey={serie.symbol}
                            stroke={colorFor(serie.company_id, selected)}
                            dot={false}
                            strokeWidth={2}
                            connectNulls
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  )}

                  {priceChartData.length > 0 && (
                    <ChartAiAnalysis
                      chartType="quotes_comparison"
                      parameters={{
                        company_ids: [...selected].sort((a, b) => a - b),
                        granularity: priceGranularity,
                        start_date: startDate,
                        end_date: endDate,
                        display_mode: showPercent ? 'percent' : 'raw',
                      }}
                      data={priceSeries}
                    />
                  )}
                </Card>
              )}
            </>
          )}

          {comparisonTab === 'volume' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Comparer l'activité de négociation intrajournalière de
                  plusieurs entreprises sur une même échelle de temps — repérer à quel moment de la séance chacune
                  s'échange le plus, et laquelle est la plus active.
                </p>
                <p>
                  <strong>Comment lire le graphe.</strong> Un point par relevé intrajournalier (~toutes les 10 min
                  pendant la séance) et par entreprise, montrant le volume échangé à ce moment précis — pas un cumul sur
                  la journée. Sur plusieurs jours, chaque journée de marché apparaît côte à côte sur l'axe du temps.
                </p>
                <p>
                  <strong>À retenir.</strong> Un pic isolé peut correspondre à une transaction ponctuelle sur un titre
                  peu liquide (qui déplace fortement la mesure sans refléter une tendance) plutôt qu'à un vrai regain
                  d'intérêt du marché — croise avec l'onglet « Rotation du flottant » ou l'écran Classements pour une
                  vue sur une période plus large.
                </p>
              </InfoPanel>

              {selected.length > 0 && (
                <Card title="Volumes intrajournaliers">
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    Volume échangé relevé toutes les ~10 min pendant la séance — utile pour repérer les moments de la journée
                    où un titre s'échange le plus (ex: ouverture, annonce). Sur plusieurs jours, chaque journée de marché
                    apparaît côte à côte sur l'axe du temps.
                  </p>
                  {intradayVolumeQuery.isLoading && <LoadingState />}
                  {intradayVolumeQuery.error && <ErrorState message={(intradayVolumeQuery.error as Error).message} />}
                  {intradayVolumeQuery.data && volumeChartData.length === 0 && (
                    <p className="text-sm text-gray-500 dark:text-gray-400">Aucun relevé intrajournalier sur cette période.</p>
                  )}
                  {volumeChartData.length > 0 && (
                    <ResponsiveContainer width="100%" height={280}>
                      <LineChart data={volumeChartData}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                        <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={30} />
                        <YAxis tick={{ fontSize: 11 }} width={70} />
                        <Tooltip />
                        <Legend />
                        {volumeSeries.map((serie) => (
                          <Line
                            key={serie.company_id}
                            type="monotone"
                            dataKey={serie.symbol}
                            stroke={colorFor(serie.company_id, selected)}
                            dot={false}
                            strokeWidth={2}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  )}

                  {volumeChartData.length > 0 && (
                    <ChartAiAnalysis
                      chartType="intraday_volume"
                      parameters={{ company_ids: [...selected].sort((a, b) => a - b), start_date: startDate, end_date: endDate }}
                      data={volumeSeries}
                    />
                  )}
                </Card>
              )}
            </>
          )}

          {comparisonTab === 'turnover' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Situer le volume échangé de chaque entreprise par rapport à la
                  taille de son capital — un volume brut de 10 000 actions n'a pas le même sens pour une entreprise qui
                  en a émis 1 million que pour une qui en a émis 500 millions. Cet onglet remet le volume à l'échelle.
                </p>
                <p>
                  <strong>« Actions en circulation » — attention au terme.</strong> C'est le total des actions déjà
                  émises par l'entreprise, détenues par quelqu'un (fondateurs, État, public…) depuis son introduction en
                  bourse. Ce n'est <strong>pas</strong> un stock « en attente de vente » — il n'existe pas de carnet
                  d'ordres public à la BRVM, donc pas de notion réelle de volume « à vendre ».
                </p>
                <p>
                  <strong>Les 4 graphes, dans l'ordre.</strong> (1) Actions en circulation vs volume échangé, sur deux
                  axes séparés pour donner l'ordre de grandeur de chaque entreprise. (2) Taux de rotation (volume ÷
                  actions en circulation, en %) — la mesure directement comparable entre entreprises de tailles
                  différentes ; un taux proche de 0% signifie un flottant peu actif, pas une entreprise en difficulté.
                  (3) Actions non retradées (estimation basse) — l'inverse du taux de rotation en nombre d'actions ;
                  « estimation basse » car un même titre peut être retradé plusieurs fois dans la période, donc le vrai
                  nombre d'actions jamais touchées peut être plus élevé. (4) Flottant réel (donnée BRVM) — part de la
                  capitalisation réellement disponible au marché, hors participations stratégiques verrouillées ; la
                  lecture la plus proche d'« actions réellement disponibles à l'achat ».
                </p>
              </InfoPanel>

              {selected.length > 0 && (
                <Card title="Rotation du flottant">
                  <p className="mb-1 text-sm text-gray-600 dark:text-gray-400">
                    Sur la période {startDate} → {endDate}.
                  </p>
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    « Actions en circulation » = le total des actions émises par l'entreprise, déjà détenues par quelqu'un
                    (fondateurs, État, public…) depuis son introduction en bourse — pas un stock en attente de vente. Trois
                    lectures différentes ci-dessous : le taux de rotation (part retradée sur la période), une estimation des
                    actions non retradées, et le flottant réellement disponible au marché (donnée BRVM, hors participations
                    stratégiques bloquées).
                  </p>
                  {turnoverQuery.isLoading && <LoadingState />}
                  {turnoverQuery.error && <ErrorState message={(turnoverQuery.error as Error).message} />}
                  {turnoverQuery.data && (
                    <div className="flex flex-col gap-6">
                      <div>
                        <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                          Actions en circulation (total émis) vs volume échangé sur la période
                        </div>
                        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
                          Deux axes séparés (gauche/droite) volontairement : les actions en circulation se comptent en
                          dizaines de millions, le volume échangé en milliers — sur un seul axe, la barre volume serait
                          invisible. Ce graphe donne l'ordre de grandeur de chaque entreprise ; pour comparer directement
                          entre entreprises, voir le taux de rotation ci-dessous.
                        </p>
                        <ResponsiveContainer width="100%" height={260}>
                          <BarChart data={turnoverQuery.data}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                            <XAxis dataKey="symbol" tick={{ fontSize: 11 }} />
                            <YAxis yAxisId="left" tick={{ fontSize: 11 }} width={90} />
                            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} width={90} />
                            <Tooltip />
                            <Legend />
                            <Bar yAxisId="left" dataKey="shares_outstanding" name="Actions en circulation (total émis)" fill="var(--chart-muted)" />
                            <Bar yAxisId="right" dataKey="total_volume_traded" name="Volume échangé (période)" fill="var(--chart-1)" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      <div>
                        <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                          Taux de rotation — part du capital ayant changé de main sur la période
                        </div>
                        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
                          = volume échangé ÷ actions en circulation. La métrique directement comparable entre entreprises,
                          quelle que soit leur taille. Un taux proche de 0% ne veut pas dire que l'entreprise va mal — juste
                          que ses actions changent peu de main (flottant réduit, peu d'investisseurs actifs sur ce titre).
                        </p>
                        <ResponsiveContainer width="100%" height={200}>
                          <BarChart data={turnoverQuery.data}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                            <XAxis dataKey="symbol" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} width={60} unit="%" />
                            <Tooltip />
                            <Bar dataKey="turnover_percent" name="Taux de rotation (%)" fill="var(--chart-positive)" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      <div>
                        <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                          Actions non retradées sur la période (estimation basse)
                        </div>
                        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
                          = actions en circulation − volume échangé. Le nombre d'actions restées chez leur détenteur actuel
                          sans trouver d'acheteur sur la période — l'inverse du taux de rotation, en nombre d'actions plutôt
                          qu'en %. Estimation basse seulement : les mêmes titres peuvent être retradés plusieurs fois dans la
                          période, donc le vrai nombre d'actions jamais touchées peut être plus élevé que cette barre.
                        </p>
                        <ResponsiveContainer width="100%" height={200}>
                          <BarChart data={turnoverQuery.data}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                            <XAxis dataKey="symbol" tick={{ fontSize: 11 }} />
                            <YAxis tick={{ fontSize: 11 }} width={90} />
                            <Tooltip />
                            <Bar dataKey="shares_untouched_estimate" name="Actions non retradées (estimation basse)" fill="var(--chart-5)" />
                          </BarChart>
                        </ResponsiveContainer>
                        {turnoverQuery.data.some((t) => t.fully_rotated) && (
                          <p className="mt-1 text-xs italic text-amber-600 dark:text-amber-400">
                            Pour {turnoverQuery.data.filter((t) => t.fully_rotated).map((t) => t.symbol).join(', ')}, le
                            volume échangé dépasse le nombre d'actions en circulation sur cette période — le capital a été
                            retradé au moins une fois en moyenne, la barre est ramenée à 0 (l'estimation ne descend pas en
                            dessous, mais ne veut pas dire "aucune action non retradée").
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                          Flottant réel — part de la capitalisation réellement disponible au marché (donnée BRVM)
                        </div>
                        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
                          = capitalisation flottante ÷ capitalisation globale, publiées par BRVM. Une valeur faible (voire
                          0%) signifie que l'essentiel du capital est verrouillé chez un actionnaire de contrôle (État,
                          groupe fondateur…) et n'est jamais mis en vente sur le marché — indépendamment du nombre total
                          d'actions émises affiché plus haut. La lecture la plus proche de « actions réellement disponibles
                          à l'achat ».
                        </p>
                        {turnoverQuery.data.every((t) => t.floating_percent === null) ? (
                          <p className="text-sm text-gray-500 dark:text-gray-400">
                            Donnée manquante pour la sélection — relance scripts/populate_market_cap.php.
                          </p>
                        ) : (
                          <ResponsiveContainer width="100%" height={200}>
                            <BarChart data={turnoverQuery.data}>
                              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                              <XAxis dataKey="symbol" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 11 }} width={60} unit="%" domain={[0, 100]} />
                              <Tooltip />
                              <Bar dataKey="floating_percent" name="Flottant réel (%)" fill="var(--chart-2)" />
                            </BarChart>
                          </ResponsiveContainer>
                        )}
                      </div>

                      {turnoverQuery.data.some((t) => t.shares_outstanding === null) && (
                        <p className="text-xs italic text-amber-600 dark:text-amber-400">
                          Nombre d'actions en circulation manquant pour certaines entreprises (scripts/populate_market_cap.php
                          n'a pas encore été exécuté pour elles) — métriques non calculables dans ce cas.
                        </p>
                      )}

                      <ChartAiAnalysis
                        chartType="share_turnover"
                        parameters={{ company_ids: [...selected].sort((a, b) => a - b), start_date: startDate, end_date: endDate }}
                        data={turnoverQuery.data}
                      />
                    </div>
                  )}
                </Card>
              )}
            </>
          )}

          {comparisonTab === 'liquidite' && selected.length > 0 && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Comparer la <strong>liquidité réelle</strong> des entreprises
                  sélectionnées — c'est-à-dire la facilité à acheter ou vendre leurs titres sans rester bloqué ni faire
                  bouger le prix. Quatre angles : le <strong>score de liquidité 0-100</strong> (estimé, pondéré sur 6
                  sous-scores : volume échangé, régularité, spread, profondeur du carnet, absorption des ventes,
                  stabilité), le <strong>volume réellement exécuté</strong> par séance (calculé depuis les cumuls
                  intraday de brvm.org), le <strong>spread</strong> de fin de séance et l'<strong>équilibre du
                  carnet</strong> (qui domine la file d'attente, acheteurs ou vendeurs). Un titre au score élevé se
                  revend en heures ; un titre au score faible peut bloquer un vendeur plusieurs séances — détail par
                  entreprise dans l'onglet « Carnet &amp; liquidité » de son tableau de bord.
                </p>
                <p>
                  Les scores sont calculés sur l'historique récent (fenêtres de 45 à 90 jours, indépendantes de la
                  période affichée) ; les trois graphes temporels suivent la période sélectionnée en haut de page. Les
                  couleurs par entreprise sont celles des pipettes ci-dessus.
                </p>
              </InfoPanel>
              <LiquidityComparisonPanel
                companies={companies}
                selectedIds={selected}
                colorFor={colorFor}
                startDate={startDate}
                endDate={endDate}
              />
            </>
          )}

          {comparisonTab === 'dividendes' && selected.length > 0 && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Comparer ce que les entreprises sélectionnées{' '}
                  <strong>reversent à leurs actionnaires</strong>. Le chiffre à regarder n'est pas le montant en francs
                  mais le <strong>rendement</strong> : le dividende rapporté au prix de l'action. Une action à 22 375 F
                  qui verse 1 707 F rapporte 7,6 %, alors qu'une action à 17 450 F qui verse 420 F ne rapporte que
                  2,4 % — seul le rendement est comparable entre titres de prix différents.
                </p>
                <p>
                  Les entreprises sans dividende connu restent affichées et signalées : leur absence de versement dans
                  les bulletins analysés ne prouve pas qu'elles n'en versent jamais. Montants bruts, avant l'IRVM.
                </p>
              </InfoPanel>
              <DividendComparisonPanel companies={companies} selectedIds={selected} colorFor={colorFor} />
            </>
          )}

          {comparisonTab === 'reports' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Générer une analyse comparative rédigée par IA à partir des
                  rapports financiers déjà publiés par les entreprises sélectionnées (annuels, semestriels, trimestriels…) —
                  utile pour une synthèse en langage clair plutôt que de lire chaque rapport un par un.
                </p>
                <p>
                  <strong>Pré-requis.</strong> Seules les entreprises ayant au moins un rapport avec texte déjà extrait sont
                  incluses dans l'analyse IA (repérables au « · » à côté de leur nom dans la liste de sélection en haut de
                  page) — les autres restent utilisables pour les onglets Cours/Volumes/Rotation, mais sont exclues d'ici.
                </p>
                <p>
                  <strong>Contenu du résultat.</strong> Résumé comparatif, classement entre entreprises si pertinent,
                  tendance financière par entreprise (chiffre d'affaires, résultat net), corrélation entre cours de bourse
                  et fondamentaux, évolution des risques identifiés, et points d'appui à la décision (arguments haussiers et
                  baissiers) — le tout généré à partir du texte des rapports, <strong>pas un conseil en investissement</strong>{' '}
                  (voir la mention en bas de résultat).
                </p>
                <p>
                  <strong>Période.</strong> Seuls les rapports publiés entre les deux dates choisies en haut de page sont
                  comparés : pour des rapports annuels, choisis une période de plusieurs années.
                </p>
                <p>
                  <strong>Historique et comparaison A/B.</strong> Chaque analyse déjà générée reste consultable dans
                  l'historique ci-dessous (filtré par sélection d'entreprises + période + type de rapport). Avec 2 analyses
                  ou plus dans l'historique, la case « Comparer 2 analyses côte à côte » permet de visualiser deux résultats
                  en parallèle (ex. avant/après un nouveau rapport publié).
                </p>
              </InfoPanel>

              <Card>
                <div className="flex flex-wrap items-end gap-4">
                  <label className="w-44">
                    <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Type de rapport</span>
                    <Select value={reportType} onChange={(e) => setReportType(e.target.value)}>
                      <option value="">Tous</option>
                      <option value="annuel">Annuel</option>
                      <option value="semestriel">Semestriel</option>
                      <option value="trimestriel">Trimestriel</option>
                      <option value="etats_financiers">États financiers</option>
                      <option value="attestation_cac">Attestation CAC</option>
                    </Select>
                  </label>
                  <label className="w-36">
                    <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Fournisseur</span>
                    <Select value={provider} onChange={(e) => { setProvider(e.target.value as AiProvider); setModel('') }}>
                      <option value="gemini">Gemini</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="grok">Grok</option>
                    </Select>
                  </label>
                  <label className="w-56">
                    <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Modèle (optionnel)</span>
                    <Input list={modelListId} value={model} onChange={(e) => setModel(e.target.value)} placeholder="défaut du fournisseur" />
                    <datalist id={modelListId}>
                      {AI_MODELS[provider].map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </datalist>
                  </label>

                  <Button onClick={() => { setHistoryOverride(null); compareMutation.mutate(false) }} disabled={aiReadySelected.length === 0 || compareMutation.isPending}>
                    {compareMutation.isPending ? 'Comparaison…' : 'Comparer'}
                  </Button>
                  <Button variant="secondary" onClick={() => { setHistoryOverride(null); compareMutation.mutate(true) }} disabled={aiReadySelected.length === 0 || compareMutation.isPending}>
                    Forcer
                  </Button>
                </div>

                {notReadySelected.length > 0 && (
                  <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                    {notReadySelected.length} entreprise(s) sélectionnée(s) sans rapport traité seront exclues de l'analyse IA :{' '}
                    {companies.filter((c) => notReadySelected.includes(c.company_id)).map((c) => c.symbol).join(', ')}
                  </p>
                )}

                <AnalysisHistoryList
                  items={history}
                  selectedId={result?.id ?? null}
                  onSelect={setHistoryOverride}
                  onRate={(id, rating) => rateMutation.mutate({ id, rating })}
                  onDelete={(id) => deleteMutation.mutate(id)}
                  preview={(h) => h.analysis?.comparative_summary}
                  title="Historique des comparaisons"
                />

                {history.length >= 2 && (
                  <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800">
                    <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={compareMode}
                        onChange={(e) => {
                          setCompareMode(e.target.checked)
                          if (e.target.checked && history.length >= 2) {
                            setCompareLeftId((prev) => prev ?? history[0].id)
                            setCompareRightId((prev) => prev ?? history[1].id)
                          }
                        }}
                      />
                      Comparer 2 analyses de l'historique côte à côte
                    </label>

                    {compareMode && (
                      <div className="mt-2 flex flex-wrap gap-4">
                        <label className="min-w-[220px] flex-1">
                          <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Analyse A</span>
                          <Select value={compareLeftId ?? ''} onChange={(e) => setCompareLeftId(e.target.value ? Number(e.target.value) : null)}>
                            {history.map((h) => (
                              <option key={h.id} value={h.id}>{h.provider}/{h.model}</option>
                            ))}
                          </Select>
                        </label>
                        <label className="min-w-[220px] flex-1">
                          <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Analyse B</span>
                          <Select value={compareRightId ?? ''} onChange={(e) => setCompareRightId(e.target.value ? Number(e.target.value) : null)}>
                            {history.map((h) => (
                              <option key={h.id} value={h.id}>{h.provider}/{h.model}</option>
                            ))}
                          </Select>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </Card>

              {compareMutation.isPending && <LoadingState label="Analyse comparative en cours (peut prendre du temps si des rapports n’ont pas encore été analysés individuellement)…" />}
              {compareMutation.isError && <ErrorState message={(compareMutation.error as Error).message} />}

              {compareMode ? (
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                  <div>{compareLeft ? <ComparisonResultView result={compareLeft} onRate={(id, rating) => rateMutation.mutate({ id, rating })} onDelete={(id) => deleteMutation.mutate(id)} /> : <p className="text-sm text-gray-400">Choisis une analyse A.</p>}</div>
                  <div>{compareRight ? <ComparisonResultView result={compareRight} onRate={(id, rating) => rateMutation.mutate({ id, rating })} onDelete={(id) => deleteMutation.mutate(id)} /> : <p className="text-sm text-gray-400">Choisis une analyse B.</p>}</div>
                </div>
              ) : (
                result && <ComparisonResultView result={result} onRate={(id, rating) => rateMutation.mutate({ id, rating })} onDelete={(id) => deleteMutation.mutate(id)} />
              )}
            </>
          )}
        </>
      )}

      {group === 'statistiques' && (
        <>
          <Tabs
            tabs={[
              { id: 'total_variation', label: 'Variation totale' },
              { id: 'correlation', label: 'Corrélation' },
              { id: 'risk_adjusted', label: 'Performance ajustée au risque' },
              { id: 'relative_strength', label: 'Force relative vs indice' },
              { id: 'risk_metrics_advanced', label: 'Métriques de risque avancées' },
              { id: 'volatilite', label: 'Volatilité (graphes)' },
            ]}
            active={statsTab}
            onChange={(id) => setStatsTab(id as StatsSubTab)}
          />

          {statsTab === 'total_variation' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Il mesure combien un titre « bouge » réellement dans une
                  journée — son agitation, indépendamment de là où il termine. Deux entreprises peuvent finir la journée
                  au même prix qu'à l'ouverture : l'une parce qu'il ne s'est rien passé, l'autre parce qu'elle a fait
                  +8% puis -8% en cours de séance. Ce graphe distingue les deux.
                </p>
                <p>
                  <strong>Comment lire le graphe.</strong> Chaque jour, on additionne la valeur absolue des variations
                  entre relevés intrajournaliers successifs (toutes les ~10 min en séance). Un titre qui fait +5% puis
                  -3% puis +6% puis -4% a une variation <em>nette</em> de +4% (là où il termine) mais une variation{' '}
                  <em>totale</em> d'environ 18% (l'agitation cumulée) — c'est cette seconde mesure qui est affichée ici.
                </p>
                <p>
                  <strong>Mode « Hausses/baisses ».</strong> Sépare la part de hausses cumulées (au-dessus de 0, trait
                  continu) et de baisses cumulées (en-dessous de 0, trait pointillé) au lieu de la variation totale
                  seule — utile pour voir si l'agitation d'un titre est plutôt à la hausse ou à la baisse sur la
                  journée.
                </p>
                <p>
                  <strong>À quoi ça sert concrètement.</strong> Sert de mesure de volatilité/risque pour l'onglet
                  « Performance ajustée au risque » ci-après : un rendement identique obtenu avec peu d'agitation est
                  généralement préférable à un rendement obtenu en oscillant fortement.
                </p>
              </InfoPanel>

              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Courbes affichées</span>
                <div className="flex gap-1 rounded-md border border-gray-300 p-0.5 dark:border-gray-700">
                  {(
                    [
                      { value: 'total', label: '1 — Total' },
                      { value: 'split', label: '2 — Hausses/baisses' },
                      { value: 'both', label: '3 — Les trois' },
                    ] as { value: DisplayMode; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDisplayMode(opt.value)}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        displayMode === opt.value
                          ? 'bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white'
                          : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {selected.length === 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400">Coche au moins une entreprise pour afficher le graphe.</p>
              )}

              {selected.length > 0 && totalVariationQuery.isLoading && <LoadingState label="Chargement…" />}
              {selected.length > 0 && totalVariationQuery.error && (
                <ErrorState message={(totalVariationQuery.error as Error).message} />
              )}

              {selected.length > 0 && chartData.length > 0 && (
                <Card title="Variation totale cumulée par jour">
                  {(displayMode === 'split' || displayMode === 'both') && (
                    <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                      Couleur = entreprise (comme partout ailleurs). Hausses : trait continu au-dessus de 0. Baisses :
                      trait en pointillé en-dessous de 0 (valeurs inversées pour l'affichage).
                    </p>
                  )}
                  <ResponsiveContainer width="100%" height={400}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                      <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => `${v}%`} />
                      <ReferenceLine y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />
                      <Tooltip formatter={(value, name) => [`${Number(value).toFixed(2)}%`, name]} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      {lines.map((line) => (
                        <Line
                          key={line.key}
                          type="monotone"
                          dataKey={line.key}
                          stroke={line.color}
                          strokeWidth={line.width}
                          strokeDasharray={line.dasharray}
                          dot={false}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>

                  <ChartAiAnalysis
                    chartType="total_variation"
                    parameters={{ company_ids: [...selected].sort((a, b) => a - b), start_date: startDate, end_date: endDate, display_mode: displayMode }}
                    data={series}
                  />
                </Card>
              )}

              {selected.length > 0 && totalVariationQuery.data && chartData.length === 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400">Aucune donnée pour la sélection sur cette période.</p>
              )}
            </>
          )}

          {statsTab === 'correlation' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Il répond à la question « ces entreprises bougent-elles
                  ensemble, ou indépendamment l'une de l'autre ? » — un outil pour juger la diversification d'un
                  ensemble de titres plutôt que leur performance individuelle.
                </p>
                <p>
                  <strong>Comment lire la matrice.</strong> Chaque case est la corrélation de Pearson entre les
                  variations quotidiennes en % de deux entreprises, calculée sur les 90 derniers jours communs aux
                  entreprises sélectionnées (jours où les deux ont une cotation). L'échelle va de -1 à +1 : proche de{' '}
                  <strong>+1</strong> (vert) = les deux titres montent et descendent presque toujours ensemble ; proche
                  de <strong>-1</strong> (rouge) = ils évoluent en sens quasi opposé ; proche de <strong>0</strong> =
                  aucune relation linéaire détectable entre les deux.
                </p>
                <p>
                  <strong>Pourquoi c'est utile.</strong> Détenir plusieurs titres très corrélés (proche de +1) revient
                  en pratique à porter un seul pari plus gros — ils montent et chutent ensemble. Combiner des titres peu
                  ou négativement corrélés réduit l'agitation d'ensemble d'un portefeuille, même si aucun des titres
                  pris isolément n'est particulièrement stable.
                </p>
                <p>
                  <strong>Corrélation moyenne.</strong> La tuile au-dessus du tableau résume toute la matrice en un seul
                  chiffre (moyenne des cases hors diagonale) — coche des entreprises dans le tableau pour la recalculer
                  sur un sous-ensemble précis plutôt que sur toute la sélection.
                </p>
                <p>
                  <strong>Limite.</strong> Une corrélation passée (90 derniers jours) n'est pas garantie de se maintenir
                  — deux titres d'un même secteur peuvent se découpler après une nouvelle spécifique à l'un d'eux.
                </p>
              </InfoPanel>

              {selected.length < 2 && (
                <p className="text-sm text-gray-500 dark:text-gray-400">Coche au moins 2 entreprises pour calculer une corrélation.</p>
              )}
              {selected.length >= 2 && correlationQuery.isLoading && <LoadingState label="Calcul de la corrélation…" />}
              {selected.length >= 2 && correlationQuery.error && <ErrorState message={(correlationQuery.error as Error).message} />}

              {correlationQuery.data && correlationQuery.data.symbols.length >= 2 && (
                <Card>
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    {correlationQuery.data.common_days} jour(s) commun(s) utilisé(s) pour le calcul.
                    {correlationSelected.length > 0 && ' Moyenne calculée sur les entreprises cochées ci-dessous.'}
                  </p>
                  {avgCorrelation !== null && (
                    <div className="mb-4 max-w-xs">
                      <StatTile
                        label="Corrélation moyenne de la sélection"
                        value={`${avgCorrelation > 0 ? '+' : ''}${avgCorrelation.toFixed(2)}`}
                        tone={avgCorrelation >= 0.6 ? 'negative' : avgCorrelation <= 0.2 ? 'positive' : 'default'}
                        tooltip={
                          avgCorrelation >= 0.6
                            ? "Moyenne des corrélations deux à deux (hors diagonale). Élevée : ces titres bougent largement ensemble — les détenir tous revient à porter un seul pari plus gros plutôt qu'à diversifier."
                            : avgCorrelation <= 0.2
                              ? "Moyenne des corrélations deux à deux (hors diagonale). Faible ou négative : ces titres bougent assez indépendamment les uns des autres — combinés, ils réduisent l'agitation d'ensemble même si aucun n'est stable isolément."
                              : "Moyenne des corrélations deux à deux (hors diagonale) — diversification partielle : ces titres bougent ni vraiment ensemble, ni vraiment indépendamment."
                        }
                      />
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="text-sm">
                      <thead>
                        <tr>
                          <th className="pb-2 pr-3">
                            <input
                              type="checkbox"
                              checked={correlationSelected.length === correlationQuery.data.symbols.length}
                              onChange={() =>
                                setCorrelationSelected(
                                  correlationSelected.length === correlationQuery.data!.symbols.length ? [] : [...correlationQuery.data!.symbols]
                                )
                              }
                            />
                          </th>
                          <th className="pb-2 pr-3"></th>
                          {correlationQuery.data.symbols.map((s) => (
                            <th key={s} className="px-2 pb-2 text-center text-xs font-semibold text-gray-500 dark:text-gray-400">
                              {s}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {correlationQuery.data.symbols.map((rowSymbol) => (
                          <tr key={rowSymbol}>
                            <td className="pr-3">
                              <input
                                type="checkbox"
                                checked={correlationSelected.includes(rowSymbol)}
                                onChange={() => toggleCorrelationRow(rowSymbol)}
                              />
                            </td>
                            <td className="pr-3 text-xs font-semibold text-gray-500 dark:text-gray-400">{rowSymbol}</td>
                            {correlationQuery.data!.symbols.map((colSymbol) => {
                              const value = correlationQuery.data!.matrix[rowSymbol]?.[colSymbol] ?? null
                              const bg =
                                value === null
                                  ? 'transparent'
                                  : value >= 0
                                    ? `rgba(27, 175, 122, ${Math.abs(value) * 0.7})`
                                    : `rgba(227, 73, 72, ${Math.abs(value) * 0.7})`
                              return (
                                <td key={colSymbol} className="p-2 text-center text-xs tabular-nums" style={{ backgroundColor: bg }}>
                                  {value !== null ? value.toFixed(2) : '—'}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    {correlationSelected.length > 0
                      ? `${correlationSelected.length} entreprise(s) cochée(s) — l'analyse IA portera sur ce sous-ensemble.`
                      : "Coche des entreprises ci-dessus pour restreindre l'analyse IA à un sous-ensemble (par défaut : tout le tableau)."}
                  </p>
                  <ChartAiAnalysis
                    chartType="correlation"
                    parameters={{
                      company_ids: [...selected].sort((a, b) => a - b),
                      end_date: endDate,
                      days: 90,
                      selected_symbols: correlationSelected.length > 0 ? [...correlationSelected].sort() : [...correlationQuery.data.symbols].sort(),
                    }}
                    data={
                      correlationSelected.length === 0
                        ? correlationQuery.data
                        : {
                            ...correlationQuery.data,
                            symbols: correlationQuery.data.symbols.filter((s) => correlationSelected.includes(s)),
                          }
                    }
                  />
                </Card>
              )}
            </>
          )}

          {statsTab === 'risk_adjusted' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Il répond à la question « pour le même gain, quel titre a demandé
                  le moins d'agitation ? » — deux entreprises peuvent afficher le même rendement net sur la période, mais
                  l'une y est arrivée en ligne quasi droite, l'autre en oscillant fortement. Ce tableau les distingue.
                </p>
                <p>
                  <strong>Colonne « Rendement net ».</strong> = performance entre la première et la dernière
                  clôture de la période, dividendes nets compris. C'est la colonne « Dividendes compris » de l'onglet
                  « Par performance » de l'écran Classements.
                </p>
                <p>
                  <strong>Colonne « Volatilité totale ».</strong> Reprend la variation totale cumulée vue dans l'onglet
                  précédent (« Variation totale ») — la somme de toute l'agitation intrajournalière sur la période, hausses
                  et baisses confondues.
                </p>
                <p>
                  <strong>Colonne « Ratio rendement/risque ».</strong> = rendement net ÷ volatilité totale. Plus il est
                  élevé, meilleur est le rendement obtenu pour un niveau d'agitation donné. Un ratio négatif signifie une
                  perte nette sur la période, quelle que soit l'agitation. Ce ratio ne dit rien sur le futur — il décrit
                  seulement comment la période passée s'est déroulée.
                </p>
                <p>
                  Clique un en-tête de colonne pour trier le tableau ; la ligne du meilleur ratio est surlignée
                  automatiquement. Bouton « Exporter en CSV » au-dessus du tableau pour retravailler ces chiffres dans
                  Excel.
                </p>
              </InfoPanel>

              {selected.length > 0 && riskAdjustedQuery.isLoading && <LoadingState label="Calcul en cours…" />}
              {selected.length > 0 && riskAdjustedQuery.error && <ErrorState message={(riskAdjustedQuery.error as Error).message} />}

              {riskAdjustedQuery.data && riskAdjustedQuery.data.length > 0 && (
                <Card>
                  <div className="mb-3 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                    <span>
                      {bestRiskAdjusted
                        ? `Meilleur ratio rendement/risque de la sélection : ${bestRiskAdjusted.symbol} (${bestRiskAdjusted.risk_adjusted_ratio!.toFixed(3)}) — ligne surlignée ci-dessous.`
                        : 'Aucun ratio calculable sur cette sélection/période.'}
                    </span>
                    <button type="button" onClick={exportRiskAdjustedCsv} className="ml-auto underline hover:text-gray-700 dark:hover:text-gray-200">
                      Exporter en CSV
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                          <th className="pb-2 pr-3">
                            <input
                              type="checkbox"
                              checked={riskAdjustedSelected.length === riskAdjustedQuery.data.length}
                              onChange={() =>
                                setRiskAdjustedSelected(
                                  riskAdjustedSelected.length === riskAdjustedQuery.data!.length ? [] : riskAdjustedQuery.data!.map((r) => r.company_id)
                                )
                              }
                            />
                          </th>
                          <SortableTh label="Symbole" align="left" active={riskAdjustedSort?.key === 'symbol'} dir={riskAdjustedSort?.dir ?? 'desc'} onClick={() => toggleRiskAdjustedSort('symbol')} />
                          <th className="pb-2 pr-3">Entreprise</th>
                          <SortableTh
                            label="Rendement net"
                            help="Performance entre la première et la dernière clôture de la période, dividendes nets compris."
                            active={riskAdjustedSort?.key === 'net_return_percent'}
                            dir={riskAdjustedSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskAdjustedSort('net_return_percent')}
                          />
                          <SortableTh
                            label="Volatilité totale"
                            help="Somme de la variation totale quotidienne (hausses + baisses cumulées) sur la période — voir le graphe de l'onglet « Variation totale »."
                            active={riskAdjustedSort?.key === 'total_volatility_percent'}
                            dir={riskAdjustedSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskAdjustedSort('total_volatility_percent')}
                          />
                          <SortableTh
                            label="Ratio rendement/risque"
                            help="Rendement net ÷ volatilité totale — plus il est élevé, meilleur est le rendement obtenu pour un niveau d'agitation donné. Un ratio négatif signifie une perte nette sur la période. Ne dit rien sur le futur, décrit seulement comment la période passée s'est déroulée."
                            active={riskAdjustedSort?.key === 'risk_adjusted_ratio'}
                            dir={riskAdjustedSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskAdjustedSort('risk_adjusted_ratio')}
                          />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedRiskAdjusted.map((r) => (
                          <tr
                            key={r.company_id}
                            className={`border-t border-gray-100 dark:border-gray-800 ${
                              bestRiskAdjusted && r.company_id === bestRiskAdjusted.company_id ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''
                            }`}
                          >
                            <td className="py-2 pr-3">
                              <input
                                type="checkbox"
                                checked={riskAdjustedSelected.includes(r.company_id)}
                                onChange={() => toggleRiskAdjustedRow(r.company_id)}
                              />
                            </td>
                            <td className="py-2 pr-3 font-medium">{r.symbol}</td>
                            <td className="py-2 pr-3 text-gray-600 dark:text-gray-300">{r.name}</td>
                            <td
                              className={`py-2 pr-3 text-right tabular-nums ${
                                (r.net_return_percent ?? 0) > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : (r.net_return_percent ?? 0) < 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-gray-500'
                              }`}
                            >
                              {r.net_return_percent !== null ? `${r.net_return_percent > 0 ? '+' : ''}${r.net_return_percent.toFixed(2)}%` : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {r.total_volatility_percent !== null ? `${r.total_volatility_percent.toFixed(2)}%` : '—'}
                            </td>
                            <td className="py-2 text-right font-semibold tabular-nums">
                              {r.risk_adjusted_ratio !== null ? r.risk_adjusted_ratio.toFixed(3) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    {riskAdjustedSelected.length > 0
                      ? `${riskAdjustedSelected.length} entreprise(s) cochée(s) — l'analyse IA portera sur ce sous-ensemble.`
                      : "Coche des lignes ci-dessus pour restreindre l'analyse IA à un sous-ensemble (par défaut : tout le tableau)."}
                  </p>
                  <ChartAiAnalysis
                    chartType="risk_adjusted"
                    parameters={{
                      company_ids: [...selected].sort((a, b) => a - b),
                      start_date: startDate,
                      end_date: endDate,
                      selected_company_ids:
                        riskAdjustedSelected.length > 0
                          ? [...riskAdjustedSelected].sort((a, b) => a - b)
                          : riskAdjustedQuery.data.map((r) => r.company_id).sort((a, b) => a - b),
                    }}
                    data={riskAdjustedSelected.length === 0 ? riskAdjustedQuery.data : riskAdjustedQuery.data.filter((r) => riskAdjustedSelected.includes(r.company_id))}
                  />
                </Card>
              )}
            </>
          )}

          {statsTab === 'relative_strength' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Il répond à la question « ce titre bat-il le marché, ou
                  se contente-t-il de suivre la tendance générale ? » — une hausse de 2% un jour où tout le marché monte
                  de 3% est en réalité une <em>sous</em>-performance, ce que le cours brut ne montre pas seul.
                </p>
                <p>
                  <strong>Comment lire le graphe.</strong> Chaque jour : variation en % du titre moins variation en % de
                  l'indice BRVM-COMPOSITE (qui regroupe l'ensemble des sociétés cotées à la BRVM, pondérées par leur
                  capitalisation boursière) le même jour. Au-dessus de la ligne 0% : le titre a fait mieux que le marché
                  ce jour-là. En-dessous : il a fait moins bien — même si son propre cours a progressé ce jour-là.
                </p>
                <p>
                  <strong>Comment l'utiliser.</strong> Une courbe qui reste régulièrement au-dessus de 0% signale un
                  titre qui surperforme durablement le marché (indépendamment de la tendance générale, haussière ou
                  baissière) ; une courbe qui oscille fortement autour de 0% signale un titre qui suit globalement le
                  marché sans direction propre marquée.
                </p>
                <p>
                  <strong>Ligne grise en pointillés.</strong> C'est la variation quotidienne réelle de l'indice
                  BRVM-COMPOSITE lui-même (la référence par rapport à laquelle chaque titre est comparé) — affichée
                  directement plutôt que laissée implicite, pour voir d'un coup d'œil si un jour donné était plutôt
                  porteur ou difficile pour l'ensemble du marché.
                </p>
              </InfoPanel>

              {selected.length > 0 && relativeStrengthQuery.isLoading && <LoadingState label="Chargement…" />}
              {selected.length > 0 && relativeStrengthQuery.error && (
                <ErrorState message={(relativeStrengthQuery.error as Error).message} />
              )}

              {relativeStrengthChartData.length > 0 && (
                <Card title="Surperformance / sous-performance quotidienne vs BRVM-COMPOSITE">
                  <ResponsiveContainer width="100%" height={320}>
                    <LineChart data={relativeStrengthChartData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                      <YAxis tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => `${v}%`} />
                      <ReferenceLine y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />
                      <Tooltip
                        formatter={(value, name) => [`${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(2)}%`, name]}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line
                        type="monotone"
                        dataKey="BRVM-COMPOSITE"
                        name="BRVM-COMPOSITE (variation quotidienne)"
                        stroke="var(--chart-muted)"
                        strokeDasharray="5 3"
                        dot={false}
                        strokeWidth={1.5}
                        connectNulls
                      />
                      {relativeStrengthSeries.map((serie) => (
                        <Line
                          key={serie.company_id}
                          type="monotone"
                          dataKey={serie.symbol}
                          stroke={colorFor(serie.company_id, selected)}
                          dot={false}
                          strokeWidth={2}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>

                  <ChartAiAnalysis
                    chartType="relative_strength"
                    parameters={{ company_ids: [...selected].sort((a, b) => a - b), start_date: startDate, end_date: endDate }}
                    data={relativeStrengthSeries}
                  />
                </Card>
              )}

              {selected.length > 0 && relativeStrengthQuery.data && relativeStrengthChartData.length === 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400">Aucune donnée pour la sélection sur cette période.</p>
              )}
            </>
          )}

          {statsTab === 'volatilite' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> La <strong>volatilité</strong>, c'est l'agitation du cours :
                  à quel point il monte et descend d'un jour à l'autre. Un titre très volatil peut rapporter beaucoup…
                  ou faire peur en chemin. Cet onglet met ce risque en images, là où les autres onglets ne donnaient que
                  des tableaux : classement de toutes les entreprises, <strong>volatilité glissante</strong> (le titre
                  devient-il plus nerveux ?), <strong>courbe de recul depuis le plus haut</strong> (« si j'avais acheté
                  au pire moment… »), <strong>nuage risque/rendement</strong> et{' '}
                  <strong>distribution des variations quotidiennes</strong>.
                </p>
                <p>
                  Le classement et le nuage couvrent tout le marché ; les courbes détaillées portent sur les
                  entreprises cochées ci-dessus, dans leurs couleurs. Rappel important : la volatilité décrit le
                  <strong> passé</strong>, elle ne prédit pas le prochain mouvement.
                </p>
                <p>
                  <strong>Même nom, calcul indépendant.</strong> « Volatilité annualisée » et « Pire recul depuis un
                  sommet » (Max Drawdown) reprennent les mêmes notions que les colonnes « Vol. ann. » et « Max DD » de
                  l'onglet « Métriques de risque avancées » — mais sont recalculées ici par un endpoint séparé
                  (classement marché entier plutôt que sélection précise). Les deux devraient converger, un écart
                  notable pour une même entreprise et une même période vaut la peine d'être vérifié sur l'onglet
                  « Métriques de risque avancées », plus détaillé et à privilégier en cas de doute.
                </p>
              </InfoPanel>
              <VolatilityCharts
                companies={companies}
                selectedIds={selected}
                colorFor={colorFor}
                startDate={startDate}
                endDate={endDate}
              />
            </>
          )}

          {statsTab === 'risk_metrics_advanced' && (
            <>
              <InfoPanel>
                <p>
                  <strong>À quoi sert cet onglet.</strong> Métriques de risque/performance standard du domaine,
                  calculées à partir des rendements journaliers réels de chaque entreprise — plus rigoureuses que le
                  ratio simplifié de l'onglet « Performance ajustée au risque » (qui reste utile, mais utilise
                  l'agitation intrajournalière cumulée comme mesure de risque plutôt qu'un vrai écart-type de
                  rendements, et n'a pas de taux sans risque).
                </p>
                <p>
                  <strong>Historique minimum.</strong> En-dessous de 20 rendements journaliers disponibles, toutes ces
                  métriques restent vides sauf le rendement net simple — un Sharpe ou une volatilité « annualisée »
                  calculés sur 2-3 jours seraient du bruit statistique, pas une information exploitable.
                </p>
                <p>
                  <strong>CAGR / Volatilité annualisée / Sharpe / Sortino.</strong> Le CAGR est le rendement composé
                  ramené à un rythme annuel. La volatilité annualisée est l'écart-type des rendements journaliers
                  multiplié par √252 (jours de bourse par an). Le Sharpe = (rendement annualisé − taux sans risque) ÷
                  volatilité annualisée — <strong>taux sans risque fixé à 0% par défaut</strong> (pas de proxy simple
                  pour les bons du Trésor UEMOA/BCEAO dans cette application), donc à interpréter comme un ratio
                  rendement/risque plutôt qu'un Sharpe au sens strict tant qu'aucun taux réel n'est renseigné. Le
                  Sortino est identique mais ne pénalise que l'agitation à la baisse (écart-type des seuls rendements
                  négatifs) — un titre qui monte en dents de scie a un meilleur Sortino qu'un Sharpe, à rendement égal.
                </p>
                <p>
                  <strong>Max Drawdown / Calmar.</strong> Le Max Drawdown est la perte la plus importante qu'aurait
                  subie un investisseur entré au pire moment (au sommet précédent) sur la période — une mesure de
                  risque très concrète, indépendante de la volatilité. Le Calmar = CAGR ÷ |Max Drawdown| : plus il est
                  élevé, meilleur est le rendement obtenu pour un même niveau de perte maximale subie.
                </p>
                <p>
                  <strong>VaR / CVaR 95%.</strong> La VaR historique est le pire rendement journalier observé parmi les
                  5% de pires jours de la période (percentile empirique, pas une hypothèse de distribution normale). La
                  CVaR est la moyenne de ces pires jours — toujours pire (ou égale) que la VaR, donne une idée de
                  l'ampleur moyenne d'une mauvaise journée plutôt que juste son seuil.
                </p>
                <p>
                  <strong>Skewness / Kurtosis.</strong> La skewness indique si les mouvements extrêmes du titre penchent
                  plutôt vers les gains ou les pertes. La kurtosis (affichée en excès par rapport à une loi normale, 0 =
                  normale) indique si les événements extrêmes sont plus fréquents que ne le suggérerait un simple
                  écart-type — une kurtosis élevée signale un risque de mouvement brutal sous-estimé par le Sharpe seul.
                </p>
                <p>
                  <strong>Bêta.</strong> Sensibilité du titre aux mouvements de l'indice BRVM-COMPOSITE, calculée par
                  régression (covariance/variance des rendements quotidiens sur les jours communs) — à distinguer de
                  l'onglet « Force relative vs indice » (un écart de rendement jour par jour, pas un coefficient de
                  régression). Bêta &gt; 1 : le titre amplifie les mouvements du marché ; &lt; 1 : il les amortit.
                </p>
                <p>
                  Chaque en-tête a sa propre bulle d'aide (icône <span aria-hidden="true">?</span>) et trie le tableau
                  au clic ; la ligne du meilleur Sharpe de la sélection est surlignée automatiquement. « Exporter en
                  CSV » au-dessus du tableau pour retravailler ces métriques dans Excel.
                </p>
              </InfoPanel>

              {selected.length > 0 && riskMetricsQuery.isLoading && <LoadingState label="Calcul en cours…" />}
              {selected.length > 0 && riskMetricsQuery.error && (
                <ErrorState message={(riskMetricsQuery.error as Error).message} />
              )}

              {riskMetricsQuery.data && riskMetricsQuery.data.length > 0 && (
                <Card>
                  {(() => {
                    const benchmarkReturn = riskMetricsQuery.data.find((r) => r.benchmark_return_percent !== null)?.benchmark_return_percent ?? null
                    return (
                      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">
                        <strong>BRVM-COMPOSITE sur la période :</strong>{' '}
                        {benchmarkReturn !== null ? (
                          <span className={benchmarkReturn > 0 ? 'text-emerald-600 dark:text-emerald-400' : benchmarkReturn < 0 ? 'text-red-600 dark:text-red-400' : ''}>
                            {benchmarkReturn > 0 ? '+' : ''}{benchmarkReturn.toFixed(2)}%
                          </span>
                        ) : (
                          '—'
                        )}{' '}
                        <span className="text-gray-400 dark:text-gray-500">(la valeur concrète face à laquelle lire la colonne Bêta ci-dessous)</span>
                      </p>
                    )
                  })()}
                  <div className="mb-3 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                    <span>
                      {bestSharpe
                        ? `Meilleur Sharpe de la sélection : ${bestSharpe.symbol} (${bestSharpe.sharpe_ratio!.toFixed(3)}) — ligne surlignée ci-dessous.`
                        : 'Aucun Sharpe calculable (historique insuffisant sur toute la sélection).'}
                    </span>
                    <button type="button" onClick={exportRiskMetricsCsv} className="ml-auto underline hover:text-gray-700 dark:hover:text-gray-200">
                      Exporter en CSV
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                          <th className="pb-2 pr-3">
                            <input
                              type="checkbox"
                              checked={riskMetricsSelected.length === riskMetricsQuery.data.length}
                              onChange={() =>
                                setRiskMetricsSelected(
                                  riskMetricsSelected.length === riskMetricsQuery.data!.length
                                    ? []
                                    : riskMetricsQuery.data!.map((r) => r.company_id)
                                )
                              }
                            />
                          </th>
                          <SortableTh label="Symbole" align="left" active={riskMetricsSort?.key === 'symbol'} dir={riskMetricsSort?.dir ?? 'desc'} onClick={() => toggleRiskMetricsSort('symbol')} />
                          <th className="pb-2 pr-3">Entreprise</th>
                          <SortableTh
                            label="Rdt net"
                            help="(dernier cours de clôture − premier cours) ÷ premier cours, sur la période choisie."
                            active={riskMetricsSort?.key === 'net_return_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('net_return_percent')}
                          />
                          <SortableTh
                            label="Div. compris"
                            help="Même rendement avec les dividendes nets réinvestis à leur date de paiement. Le CAGR, le Sharpe et les autres métriques reposent sur ce rendement."
                            active={riskMetricsSort?.key === 'total_return_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('total_return_percent')}
                          />
                          <SortableTh
                            label="CAGR"
                            help="Rendement composé ramené à un rythme annuel (performance de la période extrapolée sur 1 an, à méthode constante)."
                            active={riskMetricsSort?.key === 'cagr_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('cagr_percent')}
                          />
                          <SortableTh
                            label="Vol. ann."
                            help="Écart-type des rendements journaliers multiplié par √252 (jours de bourse par an) — mesure statistique de l'agitation, à distinguer de la « Volatilité totale » de l'onglet Performance ajustée au risque (somme d'agitation intrajournalière, pas un écart-type)."
                            active={riskMetricsSort?.key === 'annualized_volatility_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('annualized_volatility_percent')}
                          />
                          <SortableTh
                            label="Sharpe"
                            help="(rendement annualisé − taux sans risque) ÷ volatilité annualisée — taux sans risque fixé à 0% par défaut (pas de proxy simple pour les bons du Trésor UEMOA/BCEAO ici), donc à lire comme un ratio rendement/risque plutôt qu'un Sharpe au sens strict. Plus il est élevé, meilleur est le rendement obtenu par unité de risque pris."
                            active={riskMetricsSort?.key === 'sharpe_ratio'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('sharpe_ratio')}
                          />
                          <SortableTh
                            label="Sortino"
                            help="Comme le Sharpe, mais ne pénalise que l'agitation à la baisse (écart-type des seuls rendements négatifs) — un titre qui monte en dents de scie a un meilleur Sortino qu'un Sharpe, à rendement égal."
                            active={riskMetricsSort?.key === 'sortino_ratio'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('sortino_ratio')}
                          />
                          <SortableTh
                            label="Max DD"
                            help="Perte la plus forte qu'aurait subie un investisseur entré au pire moment (au sommet précédent) sur la période — une mesure de risque concrète, indépendante de la volatilité. Survole la valeur pour voir les dates du pic et du creux."
                            active={riskMetricsSort?.key === 'max_drawdown_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('max_drawdown_percent')}
                          />
                          <SortableTh
                            label="Calmar"
                            help="CAGR ÷ |Max Drawdown| — plus il est élevé, meilleur est le rendement obtenu pour un même niveau de perte maximale subie."
                            active={riskMetricsSort?.key === 'calmar_ratio'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('calmar_ratio')}
                          />
                          <SortableTh
                            label="VaR 95%"
                            help="Pire rendement journalier observé parmi les 5% de pires jours de la période (percentile empirique, pas une hypothèse de distribution normale) — le seuil de perte qu'une mauvaise journée atteint ou dépasse 5% du temps."
                            active={riskMetricsSort?.key === 'var_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('var_percent')}
                          />
                          <SortableTh
                            label="CVaR 95%"
                            help="Moyenne des rendements au-delà du seuil VaR — toujours pire (ou égale) que la VaR, donne l'ampleur moyenne d'une mauvaise journée plutôt que juste son seuil."
                            active={riskMetricsSort?.key === 'cvar_percent'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('cvar_percent')}
                          />
                          <SortableTh
                            label="Skew."
                            help="Asymétrie de la distribution des rendements : positive = les mouvements extrêmes penchent plutôt vers les gains ; négative = plutôt vers les pertes."
                            active={riskMetricsSort?.key === 'skewness'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('skewness')}
                          />
                          <SortableTh
                            label="Kurt."
                            help="Excès de kurtosis (0 = loi normale) : une valeur élevée signale des événements extrêmes plus fréquents que ne le suggérerait un simple écart-type — un risque de mouvement brutal sous-estimé par le Sharpe seul."
                            active={riskMetricsSort?.key === 'excess_kurtosis'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('excess_kurtosis')}
                          />
                          <SortableTh
                            label="Bêta"
                            help="Sensibilité du titre aux mouvements de l'indice BRVM-COMPOSITE (régression sur les rendements quotidiens communs). Au-dessus de 1 : le titre amplifie les mouvements du marché. En-dessous de 1 : il les amortit."
                            active={riskMetricsSort?.key === 'beta'}
                            dir={riskMetricsSort?.dir ?? 'desc'}
                            onClick={() => toggleRiskMetricsSort('beta')}
                          />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedRiskMetrics.map((r) => (
                          <tr
                            key={r.company_id}
                            className={`border-t border-gray-100 dark:border-gray-800 ${
                              bestSharpe && r.company_id === bestSharpe.company_id ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''
                            }`}
                          >
                            <td className="py-2 pr-3">
                              <input
                                type="checkbox"
                                checked={riskMetricsSelected.includes(r.company_id)}
                                onChange={() => toggleRiskMetricsRow(r.company_id)}
                              />
                            </td>
                            <td className="py-2 pr-3 font-medium">{r.symbol}</td>
                            <td className="py-2 pr-3 text-gray-600 dark:text-gray-300">{r.name}</td>
                            <td
                              className={`py-2 pr-3 text-right tabular-nums ${
                                (r.net_return_percent ?? 0) > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : (r.net_return_percent ?? 0) < 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-gray-500'
                              }`}
                            >
                              {r.net_return_percent !== null ? `${r.net_return_percent > 0 ? '+' : ''}${r.net_return_percent.toFixed(2)}%` : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {r.total_return_percent != null ? `${r.total_return_percent > 0 ? '+' : ''}${r.total_return_percent.toFixed(2)}%` : '—'}
                            </td>
                            {r.insufficient_history ? (
                              <td className="py-2 text-gray-400 dark:text-gray-600" colSpan={11}>
                                Historique insuffisant ({r.daily_returns_count}/20 rendements journaliers requis)
                              </td>
                            ) : (
                              <>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.cagr_percent !== null ? `${r.cagr_percent > 0 ? '+' : ''}${r.cagr_percent.toFixed(2)}%` : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.annualized_volatility_percent !== null ? `${r.annualized_volatility_percent.toFixed(2)}%` : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums font-semibold">
                                  {r.sharpe_ratio !== null ? r.sharpe_ratio.toFixed(3) : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.sortino_ratio !== null ? r.sortino_ratio.toFixed(3) : '—'}
                                </td>
                                <td
                                  className="py-2 pr-3 text-right tabular-nums text-red-600 dark:text-red-400"
                                  title={
                                    r.max_drawdown_peak_date && r.max_drawdown_trough_date
                                      ? `Du ${r.max_drawdown_peak_date} au ${r.max_drawdown_trough_date}`
                                      : undefined
                                  }
                                >
                                  {r.max_drawdown_percent !== null ? `${r.max_drawdown_percent.toFixed(2)}%` : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.calmar_ratio !== null ? r.calmar_ratio.toFixed(3) : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.var_percent !== null ? `${r.var_percent.toFixed(2)}%` : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.cvar_percent !== null ? `${r.cvar_percent.toFixed(2)}%` : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.skewness !== null ? r.skewness.toFixed(2) : '—'}
                                </td>
                                <td className="py-2 pr-3 text-right tabular-nums">
                                  {r.excess_kurtosis !== null ? r.excess_kurtosis.toFixed(2) : '—'}
                                </td>
                                <td className="py-2 text-right tabular-nums" title={`Calculé sur ${r.beta_common_days} jour(s) commun(s) avec l'indice`}>
                                  {r.beta !== null ? r.beta.toFixed(2) : '—'}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    {riskMetricsSelected.length > 0
                      ? `${riskMetricsSelected.length} entreprise(s) cochée(s) — l'analyse IA portera sur ce sous-ensemble.`
                      : "Coche des lignes ci-dessus pour restreindre l'analyse IA à un sous-ensemble (par défaut : tout le tableau)."}
                  </p>
                  <ChartAiAnalysis
                    chartType="risk_metrics_advanced"
                    parameters={{
                      company_ids: [...selected].sort((a, b) => a - b),
                      start_date: startDate,
                      end_date: endDate,
                      selected_company_ids:
                        riskMetricsSelected.length > 0
                          ? [...riskMetricsSelected].sort((a, b) => a - b)
                          : riskMetricsQuery.data.map((r) => r.company_id).sort((a, b) => a - b),
                    }}
                    data={riskMetricsSelected.length === 0 ? riskMetricsQuery.data : riskMetricsQuery.data.filter((r) => riskMetricsSelected.includes(r.company_id))}
                    companyIdsForReports={riskMetricsSelected}
                  />
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
