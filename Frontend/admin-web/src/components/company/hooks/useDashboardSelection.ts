import { useCallback, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCompanies } from '../../../lib/useCompanies'
import { DEFAULT_TAB, isTabId, type TabId } from '../dashboardTabs'

const LAST_COMPANY_KEY = 'brvm_dashboard_last_company'

/**
 * Entreprise et onglet affichés. L'URL (?symbol=…&tab=…) fait foi : elle
 * survit au rechargement, se partage et suit le bouton Précédent. Sans
 * symbole valide : dernière entreprise consultée, sinon la première.
 */
export function useDashboardSelection() {
  const [searchParams, setSearchParams] = useSearchParams()
  const symbolParam = searchParams.get('symbol')
  const tabParam = searchParams.get('tab')

  const companiesQuery = useCompanies()
  const companies = useMemo(
    () => [...(companiesQuery.data ?? [])].sort((a, b) => a.symbol.localeCompare(b.symbol)),
    [companiesQuery.data],
  )

  const selectedCompany = useMemo(() => {
    const bySymbol = (symbol: string | null) => (symbol ? companies.find((c) => c.symbol === symbol) : undefined)
    return bySymbol(symbolParam) ?? bySymbol(localStorage.getItem(LAST_COMPANY_KEY)) ?? companies[0] ?? null
  }, [companies, symbolParam])

  const activeTab: TabId = isTabId(tabParam) ? tabParam : DEFAULT_TAB

  // Aligne l'URL sur ce qui est réellement affiché (symbole absent ou inconnu,
  // onglet invalide), sans créer d'entrée d'historique.
  const displayedSymbol = selectedCompany?.symbol
  const invalidTab = tabParam !== null && !isTabId(tabParam)
  useEffect(() => {
    if (!displayedSymbol || (symbolParam === displayedSymbol && !invalidTab)) return
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.set('symbol', displayedSymbol)
        if (invalidTab) next.delete('tab')
        return next
      },
      { replace: true },
    )
  }, [displayedSymbol, symbolParam, invalidTab, setSearchParams])

  const navigateTo = useCallback(
    (key: 'symbol' | 'tab', value: string) =>
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous)
        next.set(key, value)
        return next
      }),
    [setSearchParams],
  )

  function selectCompany(companyId: number) {
    const company = companies.find((c) => c.company_id === companyId)
    if (!company || company === selectedCompany) return
    localStorage.setItem(LAST_COMPANY_KEY, company.symbol)
    navigateTo('symbol', company.symbol)
  }

  function setActiveTab(tab: TabId) {
    if (tab !== activeTab) navigateTo('tab', tab)
  }

  return {
    companiesQuery,
    companies,
    selectedCompany,
    companyId: selectedCompany?.company_id ?? null,
    selectCompany,
    activeTab,
    setActiveTab,
  }
}
