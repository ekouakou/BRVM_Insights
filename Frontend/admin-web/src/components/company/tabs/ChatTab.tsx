import { CompanyChatBot } from '../../CompanyChatBot'
import { Card, InfoPanel } from '../../ui'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Assistant IA ». */
export function ChatTab({ selectedCompany, global }: TabProps & Pick<CompanyDashboardData, 'global'>) {
  const { globalAnalysisData } = global

  return (
    <div className="flex flex-col gap-4">
      <Card title={`Assistant IA — ${selectedCompany.symbol}`}>
        <InfoPanel title="Comment fonctionne cet assistant ?">
          <p>
            Discussion continue avec une IA qui s'appuie sur <strong>toutes les données déjà chargées de ce
            tableau de bord</strong> (cours, signal, indicateurs techniques, fondamentaux, opérations sur
            titres, backtest, performance/risque, classement, contexte sectoriel) et peut{' '}
            <strong>chercher sur internet</strong> pour compléter (actualité récente, contexte de marché,
            définitions). Les réponses sont volontairement détaillées et vulgarisées, pensées pour un
            débutant en bourse — la conversation est sauvegardée et reprend là où tu l'as laissée.
          </p>
        </InfoPanel>

        <div className="mt-3">
          <CompanyChatBot
            companyId={selectedCompany.company_id}
            company={{ symbol: selectedCompany.symbol, name: selectedCompany.name, sector: selectedCompany.sector_name ?? null }}
            dashboardData={globalAnalysisData}
          />
        </div>
      </Card>
    </div>
  )
}
