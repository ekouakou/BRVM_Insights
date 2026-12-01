import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyShareholder } from '../lib/types'
import { Button, Card, ErrorState, Input, LoadingState, Select } from './ui'

type ShareholderType = CompanyShareholder['shareholder_type']

const TYPE_OPTIONS: { value: ShareholderType; label: string }[] = [
  { value: 'etat', label: 'État' },
  { value: 'groupe_industriel', label: 'Groupe industriel' },
  { value: 'banque_institution_financiere', label: 'Banque / institution financière' },
  { value: 'fonds_investissement', label: "Fonds d'investissement" },
  { value: 'flottant_public', label: 'Flottant public' },
  { value: 'salaries', label: 'Salariés' },
  { value: 'autre', label: 'Autre' },
]

function typeLabel(t: ShareholderType) {
  return TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t
}

const emptyForm = { name: '', type: 'groupe_industriel' as ShareholderType, percent: '', isReference: false, validFrom: '', sourceNote: '' }

/**
 * Actionnariat historisé d'une entreprise (company_shareholders, migration
 * 029) — QUI détient le capital, avec période de validité pour capter un
 * changement d'actionnaire sans écraser l'ancienne donnée. Voir
 * ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyShareholders({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const listQuery = useQuery({
    queryKey: ['company-shareholders', companyId],
    queryFn: () => callApi<{ shareholders: CompanyShareholder[]; count: number }>('api_company_shareholders.php', 'list', { company_id: companyId }),
  })
  const shareholders = listQuery.data?.shareholders ?? []
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-shareholders', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_shareholders.php', 'add', {
        company_id: companyId,
        shareholder_name: form.name.trim(),
        shareholder_type: form.type,
        ownership_percent: form.percent === '' ? null : Number(form.percent),
        is_reference_shareholder: form.isReference ? 1 : 0,
        valid_from: form.validFrom || null,
        source_note: form.sourceNote.trim() || null,
      }),
    onSuccess: () => { setShowForm(false); setForm(emptyForm); invalidate() },
  })

  const closeMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_shareholders.php', 'update', { id, valid_to: new Date().toISOString().slice(0, 10) }),
    onSuccess: invalidate,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_shareholders.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  return (
    <Card title="Actionnariat">
      {listQuery.isLoading && <LoadingState />}
      {listQuery.error && <ErrorState message={(listQuery.error as Error).message} />}

      {!listQuery.isLoading && shareholders.length === 0 && (
        <p className="mb-3 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
      )}

      <div className="flex flex-col gap-2">
        {shareholders.map((s) => (
          <div key={s.id} className="flex items-start justify-between gap-2 rounded-md border border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-gray-800 dark:text-gray-100">{s.shareholder_name}</span>
                {s.ownership_percent !== null && (
                  <span className="tabular-nums text-gray-500 dark:text-gray-400">{s.ownership_percent}%</span>
                )}
                {!!s.is_reference_shareholder && (
                  <span className="rounded-full bg-gray-900 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-gray-100 dark:text-gray-900">
                    Référence
                  </span>
                )}
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                  {typeLabel(s.shareholder_type)}
                </span>
                {s.valid_to && (
                  <span className="text-[11px] text-gray-400 dark:text-gray-500">jusqu'au {s.valid_to}</span>
                )}
              </div>
              {s.source_note && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{s.source_note}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-3 text-xs">
              {!s.valid_to && (
                <button
                  type="button"
                  onClick={() => { if (window.confirm(`Marquer « ${s.shareholder_name} » comme n'étant plus actionnaire aujourd'hui ?`)) closeMutation.mutate(s.id) }}
                  className="text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  Clôturer
                </button>
              )}
              <button
                type="button"
                onClick={() => { if (window.confirm(`Supprimer définitivement « ${s.shareholder_name} » ?`)) deleteMutation.mutate(s.id) }}
                className="text-red-500 underline hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
              >
                Supprimer
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3">
        {!showForm ? (
          <Button variant="secondary" onClick={() => setShowForm(true)}>+ Ajouter un actionnaire</Button>
        ) : (
          <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-48 flex-1">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Nom</span>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Attijariwafa Bank" />
              </label>
              <label className="w-56">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Type</span>
                <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ShareholderType })}>
                  {TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </label>
              <label className="w-28">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">% capital</span>
                <Input type="number" min="0" max="100" step="0.01" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} />
              </label>
              <label className="w-40">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Depuis (optionnel)</span>
                <Input type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
              </label>
              <label className="flex items-center gap-2 pb-1.5 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" checked={form.isReference} onChange={(e) => setForm({ ...form, isReference: e.target.checked })} />
                Actionnaire de référence
              </label>
            </div>
            <Input
              value={form.sourceNote}
              onChange={(e) => setForm({ ...form, sourceNote: e.target.value })}
              placeholder="Source (optionnel) — ex. Rapport annuel 2025"
            />
            <div className="flex items-center gap-3">
              <Button disabled={addMutation.isPending || form.name.trim() === ''} onClick={() => addMutation.mutate()}>
                {addMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
              <button
                type="button"
                onClick={() => { setShowForm(false); setForm(emptyForm) }}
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
      </div>
    </Card>
  )
}
