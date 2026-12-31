import { Link } from 'react-router-dom'
import type { Company } from '../../lib/types'
import { useTheoreticalValues } from '../../lib/useTheoreticalValues'
import { QueryState } from '../QueryState'
import { TheoreticalValueSummary } from '../TheoreticalValueSummary'
import { Card } from '../ui'

/** « Étude » : ce que vaudrait l'action selon le calcul, face à son cours. */
export function TheoreticalValueCard({ company }: { company: Company }) {
  const query = useTheoreticalValues()
  const mine = query.data?.find((v) => v.company_id === company.company_id)
  return (
    <Card title={`Combien devrait valoir l’action ${company.symbol} ?`}>
      <div className="flex flex-col gap-4">
        <QueryState query={query} title="Valeur théorique" loadingLabel="Calcul de la valeur théorique…" />
        {mine && <TheoreticalValueSummary model={mine.model} />}
        {query.data && !mine && <p className="text-sm text-ink-2">Aucun rapport annuel analysé pour cette société : la valeur ne peut pas être calculée.</p>}
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link to="/market-insights?tab=valeur" className="font-medium text-signal underline-offset-2 hover:underline">
            Comparer toutes les sociétés
          </Link>
          <Link to={`/company?symbol=${company.symbol}&tab=fondamentaux`} className="font-medium text-signal underline-offset-2 hover:underline">
            Détail du calcul dans « Fondamentaux »
          </Link>
        </p>
      </div>
    </Card>
  )
}
