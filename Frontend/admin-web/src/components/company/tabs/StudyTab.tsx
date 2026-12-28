import { CompanyProfile } from '../../CompanyProfile'
import { CompanySeasonalityCalendar } from '../../CompanySeasonalityCalendar'
import { CompanySeasonalComparison } from '../../CompanySeasonalComparison'
import { CompanyCyclicality } from '../../CompanyCyclicality'
import { CompanyInternationalPricingHistory } from '../../CompanyInternationalPricingHistory'
import { CompanyAnalysisNotes } from '../../CompanyAnalysisNotes'
import { CompanyDividendYieldHistory } from '../../CompanyDividendYieldHistory'
import { CompanyShareholders } from '../../CompanyShareholders'
import { CompanyBusinessRelationships } from '../../CompanyBusinessRelationships'
import { CompanySubsidiaries } from '../../CompanySubsidiaries'
import { CompanyMarketPosition } from '../../CompanyMarketPosition'
import type { TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Étude » : profil, saisonnalité, actionnariat et position de marché. */
export function StudyTab({ companyId, selectedCompany }: Pick<TabProps, 'companyId' | 'selectedCompany'>) {
  return (
    <div className="flex flex-col gap-4">
      <CompanyProfile
        companyId={companyId}
        description={selectedCompany.description}
        productsServices={selectedCompany.products_services}
        isSeasonal={selectedCompany.is_seasonal}
        seasonalDetail={selectedCompany.seasonal_detail}
        isTradingCompany={selectedCompany.is_trading_company}
        tradingClassificationNote={selectedCompany.trading_classification_note}
      />

      {selectedCompany.is_seasonal && selectedCompany.is_seasonal !== 'non' && (
        <CompanySeasonalityCalendar companyId={companyId} />
      )}

      <CompanySeasonalComparison companyId={companyId} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CompanyCyclicality companyId={companyId} />
        <CompanyInternationalPricingHistory companyId={companyId} />
      </div>

      <CompanyAnalysisNotes companyId={companyId} />

      <CompanyDividendYieldHistory companyId={companyId} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CompanyShareholders companyId={companyId} />
        <CompanyBusinessRelationships companyId={companyId} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CompanySubsidiaries companyId={companyId} />
        <CompanyMarketPosition companyId={companyId} />
      </div>
    </div>
  )
}
