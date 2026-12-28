import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi, uploadFile } from '../../../lib/apiClient'
import type { CompanyDocumentAnalysis, CompanyDocumentDetail, CompanyDocumentSummary, ReportAnalysisStats, ReportSummary } from '../../../lib/types'
import { useContentMarkdownJob } from '../../../lib/useContentMarkdownJob'
import type { DashboardContext } from './useCompanyDashboard'
import { useResetOnChange } from './useResetOnChange'

/** Onglet « Rapports » : rapports, documents complémentaires et document consulté. */
export function useReportsData({ companyId, selectedCompany, activeTab }: DashboardContext) {
  const queryClient = useQueryClient()
  const [documentTitle, setDocumentTitle] = useState('')
  const [viewDocumentId, setViewDocumentId] = useState<number | null>(null)
  const [showRawDocumentText, setShowRawDocumentText] = useState(false)
  const documentFileInput = useRef<HTMLInputElement | null>(null)
  const [includeDocumentsInStats, setIncludeDocumentsInStats] = useState(false)

  // « Précédent » peut changer d'entreprise alors qu'un document est ouvert.
  useResetOnChange(companyId, closeDocument)

  function closeDocument() {
    setViewDocumentId(null)
    setShowRawDocumentText(false)
  }

  const reportsQuery = useQuery({
    queryKey: ['dashboard-reports', selectedCompany?.symbol],
    queryFn: () => callApi<ReportSummary[]>('api_reports.php', 'list', { symbol: selectedCompany?.symbol }),
    enabled: !!selectedCompany && (activeTab === 'rapports' || activeTab === 'globale' || activeTab === 'combinee'),
  })

  // Recalculé côté backend à chaque appel à partir des analyses déjà en
  // base (pas de cache dédié) — reflète automatiquement tout nouveau
  // rapport analysé entre deux visites de cet onglet, sans changement de
  // code (voir ReportAnalysisService::getCompanyAnalysisStats()). Utilisé
  // uniquement par l'onglet « Rapports » lui-même, pas par l'analyse globale.
  const reportAnalysisStatsQuery = useQuery({
    queryKey: ['dashboard-report-analysis-stats', companyId, includeDocumentsInStats],
    queryFn: () =>
      callApi<ReportAnalysisStats>('api_report_analysis.php', 'stats', {
        company_id: companyId,
        include_documents: includeDocumentsInStats,
      }),
    enabled: !!companyId && activeTab === 'rapports',
  })

  // Documents ajoutés manuellement (voir api_company_documents.php) — pas
  // scrapés depuis brvm.org, servent de ressource additionnelle pour l'IA.
  const companyDocumentsQuery = useQuery({
    queryKey: ['dashboard-company-documents', companyId],
    queryFn: () => callApi<CompanyDocumentSummary[]>('api_company_documents.php', 'list', { company_id: companyId }),
    enabled: !!companyId && (activeTab === 'rapports' || activeTab === 'globale'),
  })

  const documentDetailQuery = useQuery({
    queryKey: ['dashboard-company-document-detail', viewDocumentId],
    queryFn: () => callApi<CompanyDocumentDetail>('api_company_documents.php', 'get', { id: viewDocumentId }),
    enabled: viewDocumentId !== null,
    refetchInterval: (query) => (query.state.data?.markdown_status === 'processing' ? 4000 : false),
  })

  const uploadDocumentMutation = useMutation({
    mutationFn: ({ file, title, companyId }: { file: File; title: string; companyId: number }) =>
      uploadFile<{ id: number; status: string }>('api_company_documents.php', 'upload', file, { title, company_id: companyId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-company-documents', companyId] })
      setDocumentTitle('')
      if (documentFileInput.current) documentFileInput.current.value = ''
    },
  })

  const formatDocumentMarkdownMutation = useMutation({
    mutationFn: (id: number) => callApi<{ id: number; status: string }>('api_company_documents.php', 'format_markdown', { id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-company-document-detail', viewDocumentId] })
    },
  })

  // Bouton dédié "Formater via Python" : appelle directement le service
  // Python (Backend/ocr-service), distinct du bouton PHP ci-dessus.
  const pyDocumentMarkdown = useContentMarkdownJob('documents', [
    ['dashboard-company-document-detail', viewDocumentId],
    ['dashboard-company-documents', companyId],
  ])

  // Dernière analyse IA en cache pour le document actuellement consulté
  // (aucun appel IA ici, juste une lecture) — voir CompanyDocumentAnalysisService::getLatest().
  const documentAnalysisQuery = useQuery({
    queryKey: ['dashboard-document-analysis', viewDocumentId],
    queryFn: () => callApi<CompanyDocumentAnalysis | null>('api_company_document_analysis.php', 'get', { document_id: viewDocumentId }),
    enabled: viewDocumentId !== null,
  })

  const analyzeDocumentMutation = useMutation({
    mutationFn: ({ id, forceRefresh }: { id: number; forceRefresh: boolean }) =>
      callApi<CompanyDocumentAnalysis>('api_company_document_analysis.php', 'analyze', { document_id: id, force_refresh: forceRefresh }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-document-analysis', viewDocumentId] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-company-documents', companyId] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-report-analysis-stats', companyId] })
    },
  })

  const deleteDocumentMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_documents.php', 'delete', { id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-company-documents', companyId] })
      setViewDocumentId(null)
    },
  })

  function handleDocumentUpload() {
    const file = documentFileInput.current?.files?.[0]
    if (!companyId || !documentTitle.trim() || !file) return
    uploadDocumentMutation.mutate({ file, title: documentTitle.trim(), companyId })
  }

  return {
    documentTitle,
    setDocumentTitle,
    documentFileInput,
    viewDocumentId,
    setViewDocumentId,
    closeDocument,
    showRawDocumentText,
    setShowRawDocumentText,
    includeDocumentsInStats,
    setIncludeDocumentsInStats,
    reportsQuery,
    allReports: reportsQuery.data ?? [],
    reportAnalysisStatsQuery,
    companyDocumentsQuery,
    documentDetailQuery,
    documentAnalysisQuery,
    uploadDocumentMutation,
    formatDocumentMarkdownMutation,
    pyDocumentMarkdown,
    analyzeDocumentMutation,
    deleteDocumentMutation,
    handleDocumentUpload,
  }
}
