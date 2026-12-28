import { CompanyBanner } from '../components/company/CompanyBanner'
import { DocumentModal } from '../components/company/DocumentModal'
import { TABS, type TabId } from '../components/company/dashboardTabs'
import { useCompanyDashboard, type CompanyDashboardData, type TabProps } from '../components/company/hooks/useCompanyDashboard'
import { AnnouncementsTab } from '../components/company/tabs/AnnouncementsTab'
import { BacktestTab } from '../components/company/tabs/BacktestTab'
import { BulletinTab } from '../components/company/tabs/BulletinTab'
import { ChatTab } from '../components/company/tabs/ChatTab'
import { CombinedAnalysisTab } from '../components/company/tabs/CombinedAnalysisTab'
import { EventsTab } from '../components/company/tabs/EventsTab'
import { FlowTab } from '../components/company/tabs/FlowTab'
import { GlobalAnalysisTab } from '../components/company/tabs/GlobalAnalysisTab'
import { OperationsTab } from '../components/company/tabs/OperationsTab'
import { OrderBookTab } from '../components/company/tabs/OrderBookTab'
import { QuotesTab } from '../components/company/tabs/QuotesTab'
import { RankingTab } from '../components/company/tabs/RankingTab'
import { ReportsTab } from '../components/company/tabs/ReportsTab'
import { RiskTab } from '../components/company/tabs/RiskTab'
import { StudyTab } from '../components/company/tabs/StudyTab'
import { CompanyFinancialStatements } from '../components/CompanyFinancialStatements'
import { CompanyFundamentals } from '../components/CompanyFundamentals'
import { QueryState } from '../components/QueryState'
import { Card, Input, Tabs } from '../components/ui'
import { CompanyCarousel } from '../components/CompanyCarousel'
import { todayIso } from '../lib/format'

function ActiveTab({ tab, common, data }: { tab: TabId; common: TabProps; data: CompanyDashboardData }) {
  switch (tab) {
    case 'globale':
      return <GlobalAnalysisTab {...common} global={data.global} quotes={data.quotes} risk={data.risk} />
    case 'chat':
      return <ChatTab {...common} global={data.global} />
    case 'cours':
      return <QuotesTab {...common} quotes={data.quotes} />
    case 'etude':
      return <StudyTab {...common} />
    case 'fondamentaux':
      return <CompanyFundamentals companyId={common.companyId} />
    case 'etats-financiers':
      return <CompanyFinancialStatements companyId={common.companyId} />
    case 'flux':
      return <FlowTab {...common} />
    case 'carnet':
      return <OrderBookTab {...common} />
    case 'evenements':
      return <EventsTab {...common} />
    case 'annonces':
      return <AnnouncementsTab {...common} />
    case 'operations':
      return <OperationsTab {...common} global={data.global} />
    case 'rapports':
      return <ReportsTab {...common} reports={data.reports} global={data.global} />
    case 'combinee':
      return <CombinedAnalysisTab {...common} combinedAnalysis={data.combinedAnalysis} />
    case 'backtest':
      return <BacktestTab {...common} backtest={data.backtest} />
    case 'risque':
      return <RiskTab {...common} risk={data.risk} />
    case 'classement':
      return <RankingTab {...common} banner={data.banner} market={data.market} />
    case 'bulletin':
      return <BulletinTab {...common} banner={data.banner} quotes={data.quotes} global={data.global} market={data.market} bulletin={data.bulletin} />
  }
}

export function CompanyDashboard() {
  const data = useCompanyDashboard()
  const { companiesQuery, companies, selectedCompany, selectCompany, activeTab, setActiveTab } = data.selection
  const { startDate, setStartDate, endDate, setEndDate } = data.period
  const common = selectedCompany && { companyId: selectedCompany.company_id, selectedCompany, startDate, endDate }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Tableau de bord entreprise</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Vue consolidée d'une entreprise sélectionnée : cours, fondamentaux, opérations sur titres, rapports,
          backtest, performance/risque, classement et contexte sectoriel, réunis sur un seul écran.
        </p>
      </div>

      <Card>
        <div className="flex flex-col gap-4">
          <label>
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Entreprise</span>
            <CompanyCarousel
              companies={companies}
              selectedId={selectedCompany?.company_id ?? null}
              onSelect={(id) => selectCompany(id)}
            />
          </label>
          <div className="flex flex-wrap items-end gap-4">
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début</span>
              <Input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin</span>
              <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </div>
        </div>
        {startDate > endDate && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">La date de début doit précéder la date de fin.</p>
        )}
      </Card>

      <QueryState title="Liste des entreprises" loadingLabel="Chargement des entreprises…" query={companiesQuery} />
      {companiesQuery.data && companies.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucune entreprise active.</p>
      )}

      {common && (
        <>
          <CompanyBanner {...common} banner={data.banner} setActiveTab={setActiveTab} />
          <Tabs tabs={[...TABS]} active={activeTab} onChange={(id) => setActiveTab(id as TabId)} />
          <ActiveTab tab={activeTab} common={common} data={data} />
        </>
      )}

      {data.reports.viewDocumentId !== null && <DocumentModal reports={data.reports} />}
    </div>
  )
}
