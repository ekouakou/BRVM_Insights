import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../../lib/apiClient'
import type { SeasonDetail } from '../../lib/priceSeasonality'
import { PriceSeasonalityDetail } from '../PriceSeasonalityDetail'
import { QueryState } from '../QueryState'
import { Card } from '../ui'

/** Onglet Étude : la saisonnalité du cours de la société. */
export function CompanyPriceSeasonality({ companyId }: { companyId: number }) {
  const detail = useQuery({
    queryKey: ['price-seasonality-detail', companyId],
    queryFn: () => callApi<SeasonDetail>('api_price_seasonality.php', 'detail', { company_id: companyId }),
    staleTime: 600_000,
  })
  return (
    <Card title="Saisonnalité du cours : mois forts et mois faibles">
      <QueryState query={detail} title="Saisonnalité" />
      {detail.data && <PriceSeasonalityDetail detail={detail.data} />}
      <Link to="/price-seasonality" className="mt-4 inline-block text-sm font-medium text-signal underline-offset-2 hover:underline">
        Comparer avec toute la cote, et voir si ces saisons se sont répétées
      </Link>
    </Card>
  )
}
