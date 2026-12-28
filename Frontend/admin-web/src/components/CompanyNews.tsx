import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { MarketNewsItem } from '../lib/types'
import { NewsList } from './MarketFactorParts'
import { QueryState } from './QueryState'
import { Button, Card } from './ui'

/** Articles affichés d'emblée, puis ajoutés à chaque « Voir plus ». */
const PAGE_SIZE = 10
/** Source des communiqués publiés par la société elle-même (PDF). */
const RELEASE_SOURCE = 'sika_communique'

function Feed({ title, items, emptyLabel }: { title: string; items: MarketNewsItem[]; emptyLabel: string }) {
  const [shown, setShown] = useState(PAGE_SIZE)
  return (
    <Card title={`${title} (${items.length})`}>
      <NewsList items={items.slice(0, shown)} emptyLabel={emptyLabel} />
      {items.length > shown && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setShown(shown + 2 * PAGE_SIZE)}>Voir plus ({items.length - shown} restants)</Button>
          <Button variant="secondary" onClick={() => setShown(items.length)}>Tout afficher</Button>
        </div>
      )}
    </Card>
  )
}

/**
 * Actualités d'une société, rangées comme sur sa page de cotation chez Sika
 * Finance : les articles de presse d'un côté, les communiqués qu'elle publie
 * de l'autre. Tout l'historique relevé est là, les plus récents d'abord.
 */
export function CompanyNews({ companyId }: { companyId: number }) {
  const query = useQuery({
    queryKey: ['company-news', companyId],
    queryFn: () => callApi<MarketNewsItem[]>('api_market_factors.php', 'news', { company_id: companyId, limit: 1000 }),
  })
  const items = query.data
  if (!items) return <QueryState query={query} title="Actualités de la société" />
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Feed title="Actualités" items={items.filter((item) => item.source !== RELEASE_SOURCE)} emptyLabel="Aucun article relevé pour cette société." />
      <Feed title="Communiqués" items={items.filter((item) => item.source === RELEASE_SOURCE)} emptyLabel="Aucun communiqué relevé pour cette société." />
    </div>
  )
}
