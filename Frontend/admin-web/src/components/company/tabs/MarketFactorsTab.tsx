import { CompanyNews } from '../../CompanyNews'
import { CompanyMarketFactors } from '../../CompanyMarketFactors'
import { CompanySectorFactors } from '../../CompanySectorFactors'
import { InfoPanel } from '../../ui'
import type { TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Facteurs de marché » : ce qui, hors de la BRVM, pèse sur la société puis sur tout son secteur d'activité. */
export function MarketFactorsTab({ companyId }: Pick<TabProps, 'companyId'>) {
  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>À quoi sert cet onglet.</strong> Le cours d'une action dépend aussi de ce qui se passe hors de la BRVM :
          prix des matières premières que la société vend ou achète, dollar, taux de la BCEAO. Ces chiffres bougent avant
          les résultats publiés.
        </p>
        <p>
          <strong>Actualités de la société.</strong> En tête, comme sur sa page de cotation chez Sika Finance : les articles
          de presse qui la concernent et les communiqués qu'elle publie. Le texte de chacun est gardé en copie, lisible
          même si le site le retire.
        </p>
        <p>
          <strong>Deux niveaux de facteurs.</strong> D'abord ceux propres à la société (ses matières premières), puis ceux de
          son <strong>secteur d'activité</strong>, qui touchent aussi ses concurrentes cotées, avec la presse du secteur.
        </p>
        <p>
          <strong>Limite.</strong> Le sens attendu (favorable ou défavorable) est une lecture économique générale, pas une
          mesure : la colonne « Observé sur le cours » dit si le titre a réellement suivi le facteur.
        </p>
      </InfoPanel>
      <CompanyNews companyId={companyId} />
      <CompanyMarketFactors companyId={companyId} />
      <CompanySectorFactors companyId={companyId} />
    </div>
  )
}
