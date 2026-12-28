import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import type { CompanyMarketFactorsData } from '../lib/types'
import { pct } from './company/dashboardFormat'
import { FactorRole, NewsLink, ObservedLink, PressureBadge } from './MarketFactorParts'
import { QueryState } from './QueryState'
import { Card } from './ui'

/** Facteurs externes d'une société (matières premières, dollar) ; ses actualités sont dans CompanyNews. */
export function CompanyMarketFactors({ companyId }: { companyId: number }) {
  const query = useQuery({
    queryKey: ['company-market-factors', companyId],
    queryFn: () => callApi<CompanyMarketFactorsData>('api_market_factors.php', 'company', { company_id: companyId }),
  })
  const data = query.data

  return (
    <>
      <QueryState query={query} title="Facteurs de marché" />
      {data && (
        <>
          <Card title="Facteurs externes qui pèsent sur cette société">
            {data.exposures.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Aucune matière première suivie en propre pour cette société : elle subit surtout les facteurs de son
                secteur, détaillés plus bas. Tous les facteurs suivis sont sur l'écran{' '}
                <Link to="/market-factors" className="underline">Facteurs de marché</Link>.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {data.exposures.map((e) => (
                  <li key={e.factor_code} className="flex flex-col gap-1 text-sm">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong>{e.factor_name}</strong>
                      <span className="text-gray-500 dark:text-gray-400"><FactorRole role={e.role} /></span>
                      <PressureBadge pressure={e.pressure} />
                      <span className="tabular-nums text-gray-600 dark:text-gray-300">
                        {pct(e.change_3m_percent, 1)} en 3 mois, {pct(e.change_12m_percent, 1)} en 12 mois (en FCFA)
                      </span>
                      <NewsLink filter="factor" value={e.factor_code} count={e.factor_news_count} />
                    </span>
                    <span className="text-gray-600 dark:text-gray-300">{e.rationale}</span>
                    <span className="text-gray-500 dark:text-gray-400">
                      Observé sur le cours : <ObservedLink exposure={e} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  )
}
