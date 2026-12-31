import type { ReactNode } from 'react'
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
import { CompanyPriceSeasonality } from '../CompanyPriceSeasonality'
import { useCompanyStudy } from '../hooks/useCompanyStudy'
import { StudyAutoCard } from '../StudyAutoCard'
import { StudyGuidePanel } from '../StudyGuidePanel'
import { TheoreticalValueCard } from '../TheoreticalValueCard'
import type { TabProps } from '../hooks/useCompanyDashboard'

const PARTS = [
  { id: 'etude-guide', label: 'Étude automatique et lecture guidée' },
  { id: 'etude-valeur', label: 'Valeur théorique' },
  { id: 'etude-societe', label: 'La société' },
  { id: 'etude-saisons', label: 'Saisons et cycles' },
  { id: 'etude-dividende', label: 'Dividende' },
  { id: 'etude-notes', label: 'Mes notes' },
] as const

function Part({ id, children }: { id: (typeof PARTS)[number]['id']; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titre`} className="flex scroll-mt-24 flex-col gap-4">
      <h3 id={`${id}-titre`} className="text-lg font-semibold">
        {PARTS.find((p) => p.id === id)!.label}
      </h3>
      {children}
    </section>
  )
}

/** Onglet « Étude » : les guides d'étude de la société remplis avec ses chiffres et ses comptes, puis sa fiche. */
export function StudyTab({ companyId, selectedCompany }: Pick<TabProps, 'companyId' | 'selectedCompany'>) {
  const data = useCompanyStudy(selectedCompany)
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Parties de l’étude" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {PARTS.map((p) => (
          <button key={p.id} type="button" onClick={() => document.getElementById(p.id)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })} className="font-medium text-signal underline-offset-2 hover:underline">
            {p.label}
          </button>
        ))}
      </nav>

      <Part id="etude-guide">
        <StudyAutoCard company={selectedCompany} data={data} />
        <StudyGuidePanel company={selectedCompany} data={data} />
      </Part>

      <Part id="etude-valeur">
        <TheoreticalValueCard company={selectedCompany} />
      </Part>

      <Part id="etude-societe">
        <CompanyProfile
          companyId={companyId}
          description={selectedCompany.description}
          productsServices={selectedCompany.products_services}
          isSeasonal={selectedCompany.is_seasonal}
          seasonalDetail={selectedCompany.seasonal_detail}
          isTradingCompany={selectedCompany.is_trading_company}
          tradingClassificationNote={selectedCompany.trading_classification_note}
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CompanyShareholders companyId={companyId} />
          <CompanyMarketPosition companyId={companyId} />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CompanySubsidiaries companyId={companyId} />
          <CompanyBusinessRelationships companyId={companyId} />
        </div>
      </Part>

      <Part id="etude-saisons">
        <CompanyPriceSeasonality companyId={companyId} />
        {selectedCompany.is_seasonal && selectedCompany.is_seasonal !== 'non' && <CompanySeasonalityCalendar companyId={companyId} />}
        <CompanySeasonalComparison companyId={companyId} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CompanyCyclicality companyId={companyId} />
          <CompanyInternationalPricingHistory companyId={companyId} />
        </div>
      </Part>

      <Part id="etude-dividende">
        <CompanyDividendYieldHistory companyId={companyId} />
      </Part>

      <Part id="etude-notes">
        <CompanyAnalysisNotes companyId={companyId} />
      </Part>
    </div>
  )
}
