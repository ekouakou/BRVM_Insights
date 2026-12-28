import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { AiProvider } from '../../../lib/aiModels'
import type { BulletinSummary, CombinedAnalysisResult, ReportSummary } from '../../../lib/types'
import { useResetOnChange } from './useResetOnChange'
import type { DashboardContext } from './useCompanyDashboard'

/**
 * Onglet « Analyse combinée » : croise les rapports de l'entreprise
 * sélectionnée (déjà chargés par l'onglet Rapports, voir useReportsData)
 * avec des bulletins de marché (BRVM, pas propres à une entreprise) dans
 * une même analyse IA. Les rapports sélectionnés sont réinitialisés en
 * changeant d'entreprise ; les bulletins, propres au marché, sont conservés.
 */
export function useCombinedAnalysisData({ companyId, activeTab }: DashboardContext, allReports: ReportSummary[]) {
  const queryClient = useQueryClient()
  const showsCombinee = activeTab === 'combinee'

  const [selectedReports, setSelectedReports] = useState<{ id: number; label: string }[]>([])
  const [selectedBulletinIds, setSelectedBulletinIds] = useState<number[]>([])
  const [showResult, setShowResult] = useState(false)
  const [historyOverride, setHistoryOverride] = useState<CombinedAnalysisResult | null>(null)
  const [compareMode, setCompareMode] = useState(false)
  const [compareLeftId, setCompareLeftId] = useState<number | null>(null)
  const [compareRightId, setCompareRightId] = useState<number | null>(null)
  const [provider, setProvider] = useState<AiProvider>('gemini')
  const [model, setModel] = useState('')
  const modelListId = useId()
  const [reportTypeFilter, setReportTypeFilter] = useState('')

  useResetOnChange(companyId, () => {
    setSelectedReports([])
    setShowResult(false)
    setHistoryOverride(null)
    setCompareMode(false)
  })

  const bulletinsQuery = useQuery({
    queryKey: ['bulletins-list'],
    queryFn: () => callApi<BulletinSummary[]>('api_bulletins.php', 'list'),
    enabled: showsCombinee,
  })

  const reportIds = useMemo(() => selectedReports.map((r) => r.id), [selectedReports])

  const compareMutation = useMutation({
    mutationFn: (forceRefresh: boolean) =>
      callApi<CombinedAnalysisResult>('api_combined_analysis.php', 'compare', {
        report_ids: reportIds,
        bulletin_ids: selectedBulletinIds,
        provider,
        model: model || undefined,
        force_refresh: forceRefresh,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['combined-analysis-history', reportIds, selectedBulletinIds] })
    },
  })

  const historyQuery = useQuery({
    queryKey: ['combined-analysis-history', reportIds, selectedBulletinIds],
    queryFn: () =>
      callApi<CombinedAnalysisResult[]>('api_combined_analysis.php', 'history', {
        report_ids: reportIds,
        bulletin_ids: selectedBulletinIds,
      }),
    enabled: showsCombinee && reportIds.length > 0 && selectedBulletinIds.length > 0,
  })

  const rateMutation = useMutation({
    mutationFn: ({ id, rating }: { id: number; rating: number }) =>
      callApi<CombinedAnalysisResult>('api_combined_analysis.php', 'rate', { id, rating }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['combined-analysis-history', reportIds, selectedBulletinIds] })
      setHistoryOverride((prev) => (prev && prev.id === updated.id ? updated : prev))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi<null>('api_combined_analysis.php', 'delete', { id }),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['combined-analysis-history', reportIds, selectedBulletinIds] })
      setHistoryOverride((prev) => (prev && prev.id === id ? null : prev))
      if (compareMutation.data?.id === id) compareMutation.reset()
      if (compareLeftId === id) setCompareLeftId(null)
      if (compareRightId === id) setCompareRightId(null)
    },
  })

  const result = historyOverride ?? compareMutation.data
  const history = historyQuery.data ?? []
  const compareLeft = history.find((h) => h.id === compareLeftId) ?? null
  const compareRight = history.find((h) => h.id === compareRightId) ?? null
  const selectedReportIds = useMemo(() => new Set(selectedReports.map((r) => r.id)), [selectedReports])

  function toggleReport(report: ReportSummary, symbol: string) {
    setSelectedReports((prev) => {
      if (prev.some((r) => r.id === report.id)) return prev.filter((r) => r.id !== report.id)
      return [...prev, { id: report.id, label: `${symbol} — ${report.report_type} (${report.publish_date ?? '?'})` }]
    })
  }

  function toggleBulletin(id: number) {
    setSelectedBulletinIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  // Seuls les rapports/bulletins déjà mis en forme en markdown sont utilisables
  // pour l'analyse IA combinée — les autres restent visibles mais grisés.
  const eligibleReports = allReports
    .filter((r) => r.text_extracted)
    .filter((r) => !reportTypeFilter || r.report_type === reportTypeFilter)
  const selectableReports = eligibleReports.filter((r) => r.markdown_status === 'success')
  const allReportsSelected = selectableReports.length > 0 && selectableReports.every((r) => selectedReportIds.has(r.id))

  function toggleAllReports(symbol: string) {
    if (allReportsSelected) {
      const idsToRemove = new Set(selectableReports.map((r) => r.id))
      setSelectedReports((prev) => prev.filter((r) => !idsToRemove.has(r.id)))
    } else {
      setSelectedReports((prev) => {
        const existingIds = new Set(prev.map((r) => r.id))
        const additions = selectableReports
          .filter((r) => !existingIds.has(r.id))
          .map((r) => ({ id: r.id, label: `${symbol} — ${r.report_type} (${r.publish_date ?? '?'})` }))
        return [...prev, ...additions]
      })
    }
  }

  const selectableBulletinIds = useMemo(
    () => (bulletinsQuery.data ?? []).filter((b) => b.text_extracted && b.markdown_status === 'success').map((b) => b.id),
    [bulletinsQuery.data],
  )
  const allBulletinsSelected = selectableBulletinIds.length > 0 && selectableBulletinIds.every((id) => selectedBulletinIds.includes(id))

  function toggleAllBulletins() {
    if (allBulletinsSelected) {
      const idsToRemove = new Set(selectableBulletinIds)
      setSelectedBulletinIds((prev) => prev.filter((id) => !idsToRemove.has(id)))
    } else {
      setSelectedBulletinIds((prev) => {
        const existing = new Set(prev)
        const additions = selectableBulletinIds.filter((id) => !existing.has(id))
        return [...prev, ...additions]
      })
    }
  }

  function openAnalysis() {
    setShowResult(true)
    setHistoryOverride(null)
    compareMutation.mutate(false)
  }

  const bulletins = (bulletinsQuery.data ?? []).filter((b) => b.text_extracted)

  return {
    selectedReports, setSelectedReports,
    selectedBulletinIds,
    showResult, setShowResult,
    historyOverride, setHistoryOverride,
    compareMode, setCompareMode,
    compareLeftId, setCompareLeftId,
    compareRightId, setCompareRightId,
    provider, setProvider,
    model, setModel,
    modelListId,
    reportTypeFilter, setReportTypeFilter,
    bulletinsQuery,
    bulletins,
    eligibleReports,
    selectableReports,
    selectedReportIds,
    allReportsSelected,
    toggleReport,
    toggleAllReports,
    selectableBulletinIds,
    allBulletinsSelected,
    toggleBulletin,
    toggleAllBulletins,
    compareMutation,
    historyQuery,
    history,
    compareLeft,
    compareRight,
    rateMutation,
    deleteMutation,
    openAnalysis,
    result,
  }
}

export type CombinedAnalysisData = ReturnType<typeof useCombinedAnalysisData>
