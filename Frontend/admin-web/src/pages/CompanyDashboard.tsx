import { lazy, Suspense } from 'react'
import { CompanyBanner } from '../components/company/CompanyBanner'
import { CompanyDossierExport } from '../components/company/CompanyDossierExport'
import { DocumentModal } from '../components/company/DocumentModal'
import { TABS, type TabId } from '../components/company/dashboardTabs'
import { useCompanyDashboard, type CompanyDashboardData, type TabProps } from '../components/company/hooks/useCompanyDashboard'
import { QueryState } from '../components/QueryState'
import { Card, Input, LoadingState, Tabs } from '../components/ui'
import { CompanyCarousel } from '../components/CompanyCarousel'
import { todayIso } from '../lib/format'

// Le code de chaque onglet n'est téléchargé qu'à sa première ouverture : la fiche s'affiche sans attendre les dix-huit autres.
const AnnouncementsTab = lazy(() => import('../components/company/tabs/AnnouncementsTab').then((m) => ({ default: m.AnnouncementsTab })))
const BacktestTab = lazy(() => import('../components/company/tabs/BacktestTab').then((m) => ({ default: m.BacktestTab })))
const BulletinTab = lazy(() => import('../components/company/tabs/BulletinTab').then((m) => ({ default: m.BulletinTab })))
const ChatTab = lazy(() => import('../components/company/tabs/ChatTab').then((m) => ({ default: m.ChatTab })))
const CombinedAnalysisTab = lazy(() => import('../components/company/tabs/CombinedAnalysisTab').then((m) => ({ default: m.CombinedAnalysisTab })))
const MarketFactorsTab = lazy(() => import('../components/company/tabs/MarketFactorsTab').then((m) => ({ default: m.MarketFactorsTab })))
const EventsTab = lazy(() => import('../components/company/tabs/EventsTab').then((m) => ({ default: m.EventsTab })))
const FlowTab = lazy(() => import('../components/company/tabs/FlowTab').then((m) => ({ default: m.FlowTab })))
const GlobalAnalysisTab = lazy(() => import('../components/company/tabs/GlobalAnalysisTab').then((m) => ({ default: m.GlobalAnalysisTab })))
const OperationsTab = lazy(() => import('../components/company/tabs/OperationsTab').then((m) => ({ default: m.OperationsTab })))
const OrderBookTab = lazy(() => import('../components/company/tabs/OrderBookTab').then((m) => ({ default: m.OrderBookTab })))
const QuotesTab = lazy(() => import('../components/company/tabs/QuotesTab').then((m) => ({ default: m.QuotesTab })))
const RankingTab = lazy(() => import('../components/company/tabs/RankingTab').then((m) => ({ default: m.RankingTab })))
const ReportsTab = lazy(() => import('../components/company/tabs/ReportsTab').then((m) => ({ default: m.ReportsTab })))
const RiskTab = lazy(() => import('../components/company/tabs/RiskTab').then((m) => ({ default: m.RiskTab })))
const StudyTab = lazy(() => import('../components/company/tabs/StudyTab').then((m) => ({ default: m.StudyTab })))
const CompanyFinancialStatements = lazy(() => import('../components/CompanyFinancialStatements').then((m) => ({ default: m.CompanyFinancialStatements })))
const CompanyAccountLines = lazy(() => import('../components/CompanyAccountLines').then((m) => ({ default: m.CompanyAccountLines })))
const CompanyExternalAnalyses = lazy(() => import('../components/CompanyExternalAnalyses').then((m) => ({ default: m.CompanyExternalAnalyses })))
const CompanyFundamentals = lazy(() => import('../components/CompanyFundamentals').then((m) => ({ default: m.CompanyFundamentals })))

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
    case 'comptes-compares':
      return <CompanyAccountLines companyId={common.companyId} />
    case 'flux':
      return <FlowTab {...common} />
    case 'carnet':
      return <OrderBookTab {...common} />
    case 'evenements':
      return <EventsTab {...common} />
    case 'facteurs':
      return <MarketFactorsTab companyId={common.companyId} />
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
    case 'historique-analyses':
      return <CompanyExternalAnalyses companyId={common.companyId} symbol={common.selectedCompany.symbol} startDate={common.startDate} endDate={common.endDate} />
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
            {selectedCompany && (
              <div className="sm:ml-auto">
                <CompanyDossierExport company={selectedCompany} startDate={startDate} endDate={endDate} />
              </div>
            )}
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
          <Suspense fallback={<LoadingState label="Chargement de l'onglet…" />}>
            <ActiveTab tab={activeTab} common={common} data={data} />
          </Suspense>
        </>
      )}

      {data.reports.viewDocumentId !== null && <DocumentModal reports={data.reports} />}
    </div>
  )
}
