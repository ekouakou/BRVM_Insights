import { CompanyMarketEvents } from '../../CompanyMarketEvents'
import { InfoPanel } from '../../ui'
import type { TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Événements » : journal daté des informations sur l'entreprise (les facteurs externes et la presse sont dans « Facteurs de marché »). */
export function EventsTab({ companyId, selectedCompany }: Pick<TabProps, 'companyId' | 'selectedCompany'>) {
  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>À quoi sert cet onglet.</strong> Le cours d'une action réagit aux informations — annonces,
          résultats, contrats, changements de direction, litiges… Cet onglet constitue un <strong>journal
          daté</strong> de ces informations pour cette entreprise : tu y gardes une trace de ce que tu
          découvres (saisie manuelle), et tu peux demander à l'IA d'aller chercher sur internet les
          informations récentes — <strong>rien n'est enregistré sans ta relecture et ta confirmation</strong>,
          et le jugement d'impact (positif/négatif sur le cours) reste toujours le tien, jamais celui de
          l'IA. Avec le temps, ce journal devient un historique interprétable : « que savait-on, et quand ? »
        </p>
        <p>
          Pour les dividendes, AG et autres opérations déjà <strong>officielles</strong>, préfère « Annonces
          BRVM » (annonces de l'émetteur) ou « Opérations sur titres » (extraites des Bulletins Officiels) —
          plus fiables sur ces catégories précises que la recherche IA libre de cet onglet. Les matières premières, le
          dollar, les taux et les articles de presse sont dans l'onglet « Facteurs de marché ».
        </p>
      </InfoPanel>
      <CompanyMarketEvents companyId={companyId} companyName={selectedCompany.name} />
    </div>
  )
}
