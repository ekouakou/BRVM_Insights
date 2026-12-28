import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { IndexHistoryPoint, MarketIndex, VolumeRankingRow } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'

/**
 * Onglet « Bulletin » : ce qui n'existe nulle part ailleurs dans le
 * Tableau de bord — indice de référence choisi par l'utilisateur et
 * volumes/capitalisation de la période. Le reste (cours, signal,
 * performance/rang, fondamentaux, opérations sur titres, secteur) est
 * réutilisé depuis useQuotesData/useBannerData/useGlobalAnalysisData/
 * useMarketData plutôt que rechargé une seconde fois — c'est le but même
 * de fusionner le Bulletin dans ce tableau de bord plutôt que de le garder
 * en écran séparé avec son propre sélecteur d'entreprise et ses propres
 * requêtes.
 */
export function useBulletinData({ startDate, endDate, activeTab }: DashboardContext) {
  const [benchmarkCode, setBenchmarkCode] = useState('BRVM-COMPOSITE')
  const showsBulletin = activeTab === 'bulletin'

  const indicesListQuery = useQuery({
    queryKey: ['market-indices-list'],
    queryFn: () => callApi<MarketIndex[]>('api_market.php', 'indices', { sub_action: 'list' }),
    enabled: showsBulletin,
  })

  const benchmarkHistoryQuery = useQuery({
    queryKey: ['bulletin-index-history', benchmarkCode, startDate, endDate],
    queryFn: () =>
      callApi<IndexHistoryPoint[]>('api_market.php', 'indices', { sub_action: 'history', code: benchmarkCode, start_date: startDate, end_date: endDate }),
    enabled: showsBulletin && startDate <= endDate,
  })

  // Pas de filtre company_id côté backend (voir VolumeRanking.tsx) — classement
  // complet du marché, on retrouve la ligne de l'entreprise sélectionnée.
  const volumeRankingQuery = useQuery({
    queryKey: ['bulletin-volume-ranking', startDate, endDate],
    queryFn: () => callApi<VolumeRankingRow[]>('api_quotes.php', 'volume_ranking', { start_date: startDate, end_date: endDate }),
    enabled: showsBulletin && startDate <= endDate,
  })

  return { benchmarkCode, setBenchmarkCode, indicesListQuery, benchmarkHistoryQuery, volumeRankingQuery }
}
