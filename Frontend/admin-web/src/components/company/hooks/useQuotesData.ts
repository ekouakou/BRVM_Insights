import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import { todayIso } from '../../../lib/format'
import type { CompanyPriceSeries, MaCrossoverEvent, OhlcPoint, RsiDivergenceEvent, TechnicalIndicatorPoint } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'

/** Onglet « Cours » : cours, indicateurs, signaux et relevés intrajournaliers. */
export function useQuotesData({ companyId, startDate, endDate, activeTab }: DashboardContext) {
  const [showSma, setShowSma] = useState({ sma_10: true, sma_20: true, sma_50: false })
  const [showVwap, setShowVwap] = useState(false)
  const [intradayStartTime, setIntradayStartTime] = useState('')
  const [intradayEndTime, setIntradayEndTime] = useState('')

  // Onglet « Cours » — ohlc/indicateurs/crossovers alimentent aussi
  // globalAnalysisData (recent_price_history, ma_crossovers) et l'onglet
  // « Bulletin » (graphes cours/volumes, historique des cotations), donc
  // restent également actifs sur ces deux onglets. divergenceQuery n'est
  // utilisé que par l'onglet Cours lui-même.
  const showsCours = activeTab === 'cours' || activeTab === 'globale' || activeTab === 'bulletin'

  const ohlcQuery = useQuery({
    queryKey: ['dashboard-ohlc', companyId, startDate, endDate],
    queryFn: () =>
      callApi<OhlcPoint[]>('api_quotes.php', 'ohlc', { company_id: companyId, start_date: startDate, end_date: endDate }),
    enabled: !!companyId && startDate <= endDate && showsCours,
  })

  const indicatorsQuery = useQuery({
    queryKey: ['dashboard-indicators', companyId, startDate, endDate],
    queryFn: () =>
      callApi<TechnicalIndicatorPoint[]>('api_technical_indicators.php', 'get_indicators', {
        company_id: companyId,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsCours,
    meta: { silentError: true },
  })

  const crossoversQuery = useQuery({
    queryKey: ['dashboard-crossovers', companyId, startDate, endDate],
    queryFn: () =>
      callApi<MaCrossoverEvent[]>('api_signals.php', 'crossovers', {
        company_id: companyId,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsCours,
  })

  const divergenceQuery = useQuery({
    queryKey: ['dashboard-rsi-divergence', companyId, startDate, endDate],
    queryFn: () =>
      callApi<RsiDivergenceEvent[]>('api_signals.php', 'divergence', {
        company_id: companyId,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && activeTab === 'cours',
  })

  // Relevés intrajournaliers — voir Quotes.tsx pour le détail du principe
  // (un point par synchro, séances qui se suivent sur plusieurs jours), même
  // logique de rafraîchissement automatique quand la période affichée
  // inclut aujourd'hui. Même période que les autres sections (startDate/
  // endDate, unique sélecteur en haut de page).
  const intradaySingleDay = startDate === endDate
  const intradayIsLive = endDate === todayIso()
  const intradayQuery = useQuery({
    queryKey: ['dashboard-intraday', companyId, startDate, endDate],
    queryFn: () =>
      callApi<CompanyPriceSeries[]>('api_quotes.php', 'compare', {
        company_ids: [companyId],
        granularity: 'intraday',
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && activeTab === 'cours',
    refetchInterval: intradayIsLive ? 60_000 : false,
  })

  const priceWithSma = useMemo(() => {
    const indicatorsByDate = new Map((indicatorsQuery.data ?? []).map((i) => [i.trading_date, i]))
    return (ohlcQuery.data ?? []).map((p) => {
      const ind = indicatorsByDate.get(p.date)
      return {
        ...p,
        sma_10: ind?.sma_10 != null ? Number(ind.sma_10) : undefined,
        sma_20: ind?.sma_20 != null ? Number(ind.sma_20) : undefined,
        sma_50: ind?.sma_50 != null ? Number(ind.sma_50) : undefined,
        vwap: ind?.vwap != null ? Number(ind.vwap) : undefined,
      }
    })
  }, [ohlcQuery.data, indicatorsQuery.data])

  const advancedIndicatorsData = useMemo(
    () =>
      (indicatorsQuery.data ?? []).map((i) => ({
        date: i.trading_date,
        adx_14: i.adx_14 != null ? Number(i.adx_14) : null,
        stoch_k: i.stoch_k != null ? Number(i.stoch_k) : null,
        stoch_d: i.stoch_d != null ? Number(i.stoch_d) : null,
        roc_12: i.roc_12 != null ? Number(i.roc_12) : null,
        obv: i.obv != null ? Number(i.obv) : null,
        rsi_14: i.rsi_14 != null ? Number(i.rsi_14) : null,
      })),
    [indicatorsQuery.data],
  )
  const hasAdvancedIndicator = (key: 'adx_14' | 'stoch_k' | 'roc_12' | 'obv' | 'rsi_14') =>
    advancedIndicatorsData.some((d) => d[key] !== null)

  // timeOfDay (HH:MM, toujours extrait des mêmes positions du datetime
  // complet) sert au filtre heure début/fin ci-dessous, indépendamment de
  // "time" (le libellé affiché, qui inclut la date en mode multi-jours).
  const intradayDataAll = (intradayQuery.data?.[0]?.data ?? []).map((p, i, arr) => {
    const timeOfDay = String(p.date).slice(11, 16)
    // Volume CUMULÉ depuis l'ouverture (c'est ainsi que brvm.org le publie)
    // et titres réellement échangés depuis le relevé précédent. Le delta est
    // laissé à null au changement de journée et sur une baisse du cumul :
    // avant ~9h10 la page affiche encore la séance de la VEILLE, un delta
    // négatif ne signifie donc rien (même garde que ExecutionFlowBuilder).
    const prev = arr[i - 1]
    let volumeDelta: number | null = null
    if (
      prev &&
      p.volume !== null && p.volume !== undefined &&
      prev.volume !== null && prev.volume !== undefined &&
      String(prev.date).slice(0, 10) === String(p.date).slice(0, 10)
    ) {
      const delta = Number(p.volume) - Number(prev.volume)
      volumeDelta = delta >= 0 ? delta : null
    }
    return {
      time: intradaySingleDay ? timeOfDay : String(p.date).slice(0, 16),
      timeOfDay,
      price: Number(p.price),
      variation_percent: p.variation !== null ? Number(p.variation) : null,
      volume_cumulative: p.volume !== null && p.volume !== undefined ? Number(p.volume) : null,
      volume_delta: volumeDelta,
    }
  })
  const intradayData = intradayDataAll.filter(
    (p) => (!intradayStartTime || p.timeOfDay >= intradayStartTime) && (!intradayEndTime || p.timeOfDay <= intradayEndTime),
  )

  return {
    showSma,
    setShowSma,
    showVwap,
    setShowVwap,
    intradayStartTime,
    setIntradayStartTime,
    intradayEndTime,
    setIntradayEndTime,
    ohlcQuery,
    indicatorsQuery,
    crossoversQuery,
    divergenceQuery,
    intradayQuery,
    intradaySingleDay,
    intradayDataAll,
    intradayData,
    priceWithSma,
    advancedIndicatorsData,
    hasAdvancedIndicator,
  }
}
