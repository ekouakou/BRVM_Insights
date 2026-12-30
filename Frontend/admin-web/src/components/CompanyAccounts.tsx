import { useSearchParams } from 'react-router-dom'
import { ACCOUNT_VIEWS, accountView } from './company/dashboardTabs'
import { CompanyAccountLines } from './CompanyAccountLines'
import { CompanyFinancialStatements } from './CompanyFinancialStatements'
import { CompanyFundamentals } from './CompanyFundamentals'
import { InterimAccountsCard } from './InterimAccountsCard'

/**
 * Onglet « Fondamentaux » : tout ce qui vient des comptes publiés par la
 * société, en trois vues (?vue=…). Auparavant trois onglets séparés.
 */
export function CompanyAccounts({ companyId }: { companyId: number }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const view = accountView(searchParams.get('vue'))

  const open = (id: string) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      if (id === ACCOUNT_VIEWS[0].id) next.delete('vue')
      else next.set('vue', id)
      return next
    })

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Vue des comptes">
        {ACCOUNT_VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={v.id === view}
            onClick={() => open(v.id)}
            className={`rounded-lg border px-3 py-2 text-left transition-colors ${
              v.id === view
                ? 'border-gray-900 bg-surface dark:border-gray-100'
                : 'border-line text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'
            }`}
          >
            <span className={`block text-sm ${v.id === view ? 'font-semibold text-ink' : 'font-medium'}`}>{v.label}</span>
            <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">{v.hint}</span>
          </button>
        ))}
      </div>

      {view !== 'etats' && <InterimAccountsCard key={companyId} companyId={companyId} />}
      {view === 'synthese' && <CompanyFundamentals companyId={companyId} />}
      {view === 'comparaison' && <CompanyAccountLines companyId={companyId} />}
      {view === 'etats' && <CompanyFinancialStatements companyId={companyId} />}
    </div>
  )
}
