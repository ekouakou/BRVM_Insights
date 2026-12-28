import { OrderBookLiquidityPanel } from '../../CompanyOrderBook'
import { InfoPanel } from '../../ui'
import type { TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Carnet & liquidité » : meilleures limites publiées chaque soir. */
export function OrderBookTab({ companyId, startDate, endDate }: Pick<TabProps, 'companyId' | 'startDate' | 'endDate'>) {
  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>À quoi sert cet onglet.</strong> Chaque soir, le Bulletin Officiel de la Cote publie pour
          chaque action les <strong>meilleures limites</strong> du carnet : combien de titres attendent à
          l'achat et à la vente, et à quels prix. Cet onglet en fait une série temporelle : évolution de
          l'offre et de la demande, spread, équilibre, <strong>taux d'absorption</strong> (l'offre affichée la
          veille a-t-elle trouvé preneur ?) et un <strong>score de liquidité 0-100</strong> qui répond à la
          question clé : « si je possède N actions, le marché peut-il les absorber rapidement ? ». Attention à
          ne jamais sur-interpréter : une baisse de l'offre peut venir d'exécutions <em>ou</em> d'annulations —
          chaque lecture est confrontée aux volumes réellement échangés, et chaque chiffre porte sa nature
          (🟦 observé, 🟨 calculé, 🟧 estimé).
        </p>
      </InfoPanel>
      <OrderBookLiquidityPanel companyId={companyId} startDate={startDate} endDate={endDate} />
    </div>
  )
}
