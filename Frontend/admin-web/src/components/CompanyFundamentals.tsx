import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { FundamentalsRow, ReportAnalysis, ValuationModel } from '../lib/types'
import { Button, Card, ErrorState, InfoPanel, LoadingState, Modal } from './ui'
import { ChartAiAnalysis } from './ChartAiAnalysis'
import { FundamentalsDetailPanel } from './FundamentalsDetailPanel'
import { FinancialsEditForm } from './FinancialsEditForm'
import { EditIcon, EyeIcon, IconButton, TrashIcon } from './icons'

function fmt(n: number | null): string {
  return n === null ? '—' : n.toLocaleString('fr-FR', { maximumFractionDigits: 0 })
}

type FormTarget = { mode: 'new' } | { mode: 'edit'; row: FundamentalsRow }

/**
 * Fondamentaux d'une entreprise — fusion de l'ancien onglet "Fondamentaux"
 * (ratios extraits par IA, lecture seule) et de l'écran "Saisie manuelle"
 * (gestion des exercices, IA + manuel confondus) en une seule section
 * centralisée dans le Tableau de bord entreprise : plus besoin de naviguer
 * vers un écran séparé pour ajouter/corriger un exercice. Voir
 * ReportAnalysisService::saveManualFinancials() — fonctionne même sans
 * aucun rapport IA déjà traité (un rapport "ancre" est créé en arrière-plan).
 */
export function CompanyFundamentals({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ analysisId: number; label: string } | null>(null)
  // Ligne dont le détail (ratios complets) est affiché ci-dessous — par
  // défaut le dernier exercice connu (history[0], déjà trié DESC côté
  // backend), mais consultable pour n'importe quel exercice de l'historique.
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)

  const historyQuery = useQuery({
    queryKey: ['fundamentals-history', companyId],
    queryFn: () => callApi<FundamentalsRow[]>('api_fundamentals.php', 'history', { company_id: companyId }),
  })
  const history = historyQuery.data ?? []
  const displayed = history[selectedIndex ?? 0] ?? null

  const valuationQuery = useQuery({
    queryKey: ['company-valuation', companyId, displayed?.source_report_id],
    queryFn: () => callApi<ValuationModel>('api_valuation.php', 'compute', { company_id: companyId, fundamentals: displayed }),
    enabled: displayed !== null,
  })

  // Pré-remplissage du formulaire "Modifier" — chiffres bruts de l'analyse exacte visée, pas juste "la dernière".
  const editTarget = formTarget?.mode === 'edit' ? formTarget.row : null
  const editPrefillQuery = useQuery({
    queryKey: ['report-analysis-exact', editTarget?.source_report_id, editTarget?.source_provider, editTarget?.source_model],
    queryFn: () =>
      callApi<ReportAnalysis | null>('api_report_analysis.php', 'get', {
        report_id: editTarget?.source_report_id,
        provider: editTarget?.source_provider,
        model: editTarget?.source_model,
      }),
    enabled: editTarget !== null,
  })

  const deleteMutation = useMutation({
    mutationFn: (analysisId: number) => callApi('api_report_analysis.php', 'delete', { id: analysisId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fundamentals-history', companyId] })
      queryClient.invalidateQueries({ queryKey: ['fundamentals-list'] })
      queryClient.invalidateQueries({ queryKey: ['company-valuation', companyId] })
      queryClient.invalidateQueries({ queryKey: ['theoretical-values'] })
      queryClient.invalidateQueries({ queryKey: ['account-lines', companyId] })
      setConfirmDelete(null)
      setSelectedIndex(null)
    },
  })

  function refreshAfterSave() {
    queryClient.invalidateQueries({ queryKey: ['fundamentals-history', companyId] })
    queryClient.invalidateQueries({ queryKey: ['fundamentals-list'] })
    queryClient.invalidateQueries({ queryKey: ['company-valuation', companyId] })
    queryClient.invalidateQueries({ queryKey: ['theoretical-values'] })
    queryClient.invalidateQueries({ queryKey: ['account-lines', companyId] })
    setFormTarget(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          Ratios financiers <strong>extraits par IA</strong> du rapport sélectionné, ou <strong>saisis à la main</strong>{' '}
          quand aucun rapport n'a encore été traité pour un exercice — les deux alimentent exactement les mêmes ratios
          et graphes ci-dessous, et restent modifiables ou supprimables à tout moment.
        </p>
        <p>
          Ce sont les chiffres de référence de l’application : classements, profils d’investisseur et étiquettes les utilisent. La vue
          « Comparaison N / N-1 » les reprend automatiquement ; un chiffre corrigé ici y est donc corrigé aussi.
        </p>
      </InfoPanel>

      {historyQuery.isLoading && <LoadingState label="Chargement de l'historique…" />}
      {historyQuery.error && <ErrorState message={(historyQuery.error as Error).message} />}

      {historyQuery.data && (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Exercices renseignés ({history.length})</h3>
            <Button onClick={() => setFormTarget({ mode: 'new' })}>+ Nouvelle saisie</Button>
          </div>

          {history.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Aucune donnée pour cette entreprise pour l'instant.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                    <th className="pb-2 pr-3">Rapport</th>
                    <th className="pb-2 pr-3">Type</th>
                    <th className="pb-2 pr-3">Source</th>
                    <th className="pb-2 pr-3 text-right">CA</th>
                    <th className="pb-2 pr-3 text-right">Résultat net</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row, i) => (
                    <tr
                      key={row.source_analysis_id ?? `${row.source_report_id}-${i}`}
                      className={`border-t border-gray-100 dark:border-gray-800 ${(selectedIndex ?? 0) === i ? 'bg-gray-50 dark:bg-gray-900' : ''}`}
                    >
                      <td className="py-2 pr-3" title={row.source_report_title}>
                        {row.source_publish_date ?? '—'}
                      </td>
                      <td className="py-2 pr-3 text-gray-500 dark:text-gray-400">{row.source_report_type}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            row.source_provider === 'manuel'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                              : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                          }`}
                        >
                          {row.source_provider === 'manuel' ? 'Manuel' : `IA — ${row.source_provider}`}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmt(row.revenue)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmt(row.net_income)}</td>
                      <td className="py-2">
                        <div className="flex items-center gap-1">
                          <IconButton title="Voir le détail des ratios" onClick={() => setSelectedIndex(i)}>
                            <EyeIcon />
                          </IconButton>
                          <IconButton title="Modifier" onClick={() => setFormTarget({ mode: 'edit', row })}>
                            <EditIcon />
                          </IconButton>
                          {row.source_provider === 'manuel' && row.source_analysis_id !== null && (
                            <IconButton
                              title="Supprimer cette saisie"
                              tone="danger"
                              onClick={() => setConfirmDelete({ analysisId: row.source_analysis_id!, label: row.source_report_title })}
                            >
                              <TrashIcon />
                            </IconButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {displayed && (
        <>
          <FundamentalsDetailPanel row={displayed} valuationQuery={valuationQuery} />
          <ChartAiAnalysis
            chartType="fundamentals"
            parameters={{ selected_company_ids: [companyId] }}
            data={[displayed]}
          />
        </>
      )}

      {confirmDelete && (
        <Modal title="Supprimer cette saisie ?" onClose={() => setConfirmDelete(null)}>
          <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">
            « {confirmDelete.label} » sera définitivement supprimée. Cette action est irréversible.
          </p>
          {deleteMutation.error && <ErrorState message={(deleteMutation.error as Error).message} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmDelete(null)}>
              Annuler
            </Button>
            <Button onClick={() => deleteMutation.mutate(confirmDelete.analysisId)} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? 'Suppression…' : 'Supprimer'}
            </Button>
          </div>
        </Modal>
      )}

      {formTarget?.mode === 'new' && (
        <FinancialsEditForm
          reportId={null}
          companyId={companyId}
          initialKeyFinancials={null}
          initialValuationAssessment={null}
          onClose={() => setFormTarget(null)}
          onSaved={refreshAfterSave}
        />
      )}

      {formTarget?.mode === 'edit' && editTarget && (
        editPrefillQuery.isLoading ? (
          <Modal title="Données financières" onClose={() => setFormTarget(null)}>
            <LoadingState label="Chargement de l'analyse à corriger…" />
          </Modal>
        ) : (
          <FinancialsEditForm
            reportId={editTarget.source_report_id}
            reportTitle={editTarget.source_report_title}
            initialKeyFinancials={editPrefillQuery.data?.analysis?.key_financials ?? null}
            initialValuationAssessment={editPrefillQuery.data?.analysis?.valuation_assessment ?? null}
            onClose={() => setFormTarget(null)}
            onSaved={refreshAfterSave}
          />
        )
      )}
    </div>
  )
}
