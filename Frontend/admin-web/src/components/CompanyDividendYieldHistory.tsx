import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyDividendYieldEntry } from '../lib/types'
import { Button, Card, ErrorState, Input, LoadingState, Select } from './ui'
import { PercentHistoryChart } from './PercentHistoryChart'

type MetricType = CompanyDividendYieldEntry['metric_type']

const METRIC_OPTIONS: { value: MetricType; label: string; color: string }[] = [
  { value: 'taux_distribution', label: 'Taux de distribution (payout ratio)', color: '#8b5cf6' },
  { value: 'rendement_dividende', label: 'Rendement du dividende', color: '#10b981' },
]

/** Une ligne d'historique — affichage, ou édition en place si "isEditing". */
function EntryRow({ entry, isEditing, onEdit, onCancel, onSave, isSaving, onDelete }: {
  entry: CompanyDividendYieldEntry
  isEditing: boolean
  onEdit: () => void
  onCancel: () => void
  onSave: (fields: { record_date: string; percent_value: number; fiscal_year: number | null }) => void
  isSaving: boolean
  onDelete: () => void
}) {
  const [recordDate, setRecordDate] = useState(entry.record_date)
  const [percentValue, setPercentValue] = useState(String(entry.percent_value))
  const [fiscalYear, setFiscalYear] = useState(entry.fiscal_year ? String(entry.fiscal_year) : '')

  if (!isEditing) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <div className="min-w-0">
          <span className="tabular-nums font-medium text-gray-800 dark:text-gray-100">{entry.percent_value}%</span>
          <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{entry.record_date}</span>
          {entry.fiscal_year && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">— exercice {entry.fiscal_year}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs">
          <button type="button" onClick={onEdit} className="text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">
            Modifier
          </button>
          <button type="button" onClick={onDelete} className="text-red-500 underline hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
            Supprimer
          </button>
        </div>
      </div>
    )
  }

  const canSubmit = recordDate !== '' && percentValue !== '' && !Number.isNaN(Number(percentValue))

  return (
    <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-36">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Date</span>
          <Input type="date" value={recordDate} onChange={(e) => setRecordDate(e.target.value)} />
        </label>
        <label className="w-24">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">%</span>
          <Input type="number" min="0" step="0.01" value={percentValue} onChange={(e) => setPercentValue(e.target.value)} />
        </label>
        <label className="w-24">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Exercice</span>
          <Input type="number" min="2000" max="2100" value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Button
          disabled={isSaving || !canSubmit}
          onClick={() => onSave({ record_date: recordDate, percent_value: Number(percentValue), fiscal_year: fiscalYear ? Number(fiscalYear) : null })}
        >
          {isSaving ? 'Enregistrement…' : 'Enregistrer'}
        </Button>
        <button type="button" onClick={onCancel} className="text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">
          Annuler
        </button>
      </div>
    </div>
  )
}

/**
 * Historique chiffré de la politique de rémunération (dividende)
 * (company_dividend_yield_history, migration 037) — pendant numérique des
 * notes textuelles levier_remuneration/perspective_remuneration
 * (CompanyAnalysisNotes). Deux indicateurs : taux de distribution (payout
 * ratio) et rendement du dividende. Voir ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyDividendYieldHistory({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [formType, setFormType] = useState<MetricType>('rendement_dividende')
  const [recordDate, setRecordDate] = useState('')
  const [percentValue, setPercentValue] = useState('')
  const [fiscalYear, setFiscalYear] = useState('')

  const listQuery = useQuery({
    queryKey: ['company-dividend-yield', companyId],
    queryFn: () => callApi<{ history: CompanyDividendYieldEntry[]; count: number }>('api_company_dividend_yield.php', 'list', { company_id: companyId }),
  })
  const history = listQuery.data?.history ?? []
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-dividend-yield', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_dividend_yield.php', 'add', {
        company_id: companyId,
        record_date: recordDate,
        metric_type: formType,
        percent_value: Number(percentValue),
        fiscal_year: fiscalYear ? Number(fiscalYear) : null,
      }),
    onSuccess: () => {
      setShowForm(false)
      setRecordDate('')
      setPercentValue('')
      setFiscalYear('')
      invalidate()
    },
  })

  const updateMutation = useMutation({
    mutationFn: (vars: { id: number; record_date: string; percent_value: number; fiscal_year: number | null }) =>
      callApi('api_company_dividend_yield.php', 'update', vars),
    onSuccess: () => { setEditingId(null); invalidate() },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_dividend_yield.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  const canSubmit = recordDate !== '' && percentValue !== '' && !Number.isNaN(Number(percentValue))

  return (
    <Card title="Politique de rémunération — historique chiffré">
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        Saisi ici à la main ou par recherche IA, exercice par exercice — pour le rendement du dividende{' '}
        <em>constaté sur le marché aujourd'hui</em>, voir la tuile « Rendement » du bandeau en haut de page
        (rang inclus) ou l'onglet « Fondamentaux », qui peuvent légèrement différer de l'historique ci-dessous.
      </p>
      {listQuery.isLoading && <LoadingState />}
      {listQuery.error && <ErrorState message={(listQuery.error as Error).message} />}

      {!listQuery.isLoading && history.length === 0 && (
        <p className="mb-3 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
      )}

      {METRIC_OPTIONS.map((metric) => {
        const rows = history.filter((h) => h.metric_type === metric.value)
        if (rows.length === 0) return null
        const chartPoints = rows.map((h) => ({ record_date: h.record_date, percent_value: Number(h.percent_value) }))
        return (
          <div key={metric.value} className="mb-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{metric.label}</p>
            {chartPoints.length >= 2 && (
              <div className="mb-2">
                <PercentHistoryChart data={chartPoints} color={metric.color} />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              {rows.map((h) => (
                <EntryRow
                  key={h.id}
                  entry={h}
                  isEditing={editingId === h.id}
                  onEdit={() => setEditingId(h.id)}
                  onCancel={() => setEditingId(null)}
                  onSave={(fields) => updateMutation.mutate({ id: h.id, ...fields })}
                  isSaving={updateMutation.isPending}
                  onDelete={() => { if (window.confirm('Supprimer définitivement ce relevé ?')) deleteMutation.mutate(h.id) }}
                />
              ))}
            </div>
          </div>
        )
      })}

      {!showForm ? (
        <Button variant="secondary" onClick={() => setShowForm(true)}>+ Ajouter un relevé</Button>
      ) : (
        <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
          <div className="flex flex-wrap items-end gap-3">
            <label className="w-64">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Indicateur</span>
              <Select value={formType} onChange={(e) => setFormType(e.target.value as MetricType)}>
                {METRIC_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </label>
            <label className="w-36">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Date</span>
              <Input type="date" value={recordDate} onChange={(e) => setRecordDate(e.target.value)} />
            </label>
            <label className="w-24">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">%</span>
              <Input type="number" min="0" step="0.01" value={percentValue} onChange={(e) => setPercentValue(e.target.value)} />
            </label>
            <label className="w-24">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Exercice</span>
              <Input type="number" min="2000" max="2100" value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} placeholder="2025" />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <Button disabled={addMutation.isPending || !canSubmit} onClick={() => addMutation.mutate()}>
              {addMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            >
              Annuler
            </button>
          </div>
          {addMutation.isError && (
            <p className="text-xs text-red-600 dark:text-red-400">{(addMutation.error as Error).message}</p>
          )}
        </div>
      )}
    </Card>
  )
}
