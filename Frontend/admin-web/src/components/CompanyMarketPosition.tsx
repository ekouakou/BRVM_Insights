import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyMarketPositionEntry } from '../lib/types'
import { Button, Card, ErrorState, Input, LoadingState, Select } from './ui'

type Scope = CompanyMarketPositionEntry['scope']

const SCOPE_OPTIONS: { value: Scope; label: string }[] = [
  { value: 'local', label: 'Local' },
  { value: 'national', label: 'National' },
  { value: 'regional', label: 'Régional' },
  { value: 'mondial', label: 'Mondial' },
]

function scopeBadgeClass(scope: Scope) {
  switch (scope) {
    case 'mondial':
      return 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
    case 'regional':
      return 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
    case 'national':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
    default:
      return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  }
}

const emptyForm = { scope: 'national' as Scope, category: '', rank: '', label: '', share: '' }

/**
 * Positionnement / classement face à la concurrence
 * (company_market_position, migration 034) — part de marché, rang
 * local/national/régional/mondial. Voir ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyMarketPosition({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const listQuery = useQuery({
    queryKey: ['company-market-position', companyId],
    queryFn: () => callApi<{ positions: CompanyMarketPositionEntry[]; count: number }>('api_company_market_position.php', 'list', { company_id: companyId }),
  })
  const positions = listQuery.data?.positions ?? []
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-market-position', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_market_position.php', 'add', {
        company_id: companyId,
        scope: form.scope,
        category: form.category.trim(),
        rank_value: form.rank === '' ? null : Number(form.rank),
        rank_label: form.label.trim(),
        market_share_percent: form.share === '' ? null : Number(form.share),
      }),
    onSuccess: () => { setShowForm(false); setForm(emptyForm); invalidate() },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_market_position.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  const canSubmit = form.category.trim() !== '' && form.label.trim() !== ''

  return (
    <Card title="Positionnement">
      {listQuery.isLoading && <LoadingState />}
      {listQuery.error && <ErrorState message={(listQuery.error as Error).message} />}

      {!listQuery.isLoading && positions.length === 0 && (
        <p className="mb-3 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
      )}

      <div className="flex flex-col gap-2">
        {positions.map((p) => (
          <div key={p.id} className="flex items-start justify-between gap-2 rounded-md border border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${scopeBadgeClass(p.scope)}`}>
                  {SCOPE_OPTIONS.find((o) => o.value === p.scope)?.label}
                </span>
                <span className="font-medium text-gray-800 dark:text-gray-100">{p.rank_label}</span>
                {p.market_share_percent !== null && (
                  <span className="tabular-nums text-xs text-gray-500 dark:text-gray-400">{p.market_share_percent}% de part de marché</span>
                )}
              </div>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{p.category}</p>
            </div>
            <button
              type="button"
              onClick={() => { if (window.confirm('Supprimer définitivement cette entrée ?')) deleteMutation.mutate(p.id) }}
              className="shrink-0 text-xs text-red-500 underline hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
            >
              Supprimer
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3">
        {!showForm ? (
          <Button variant="secondary" onClick={() => setShowForm(true)}>+ Ajouter un positionnement</Button>
        ) : (
          <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
            <div className="flex flex-wrap items-end gap-3">
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Échelle</span>
                <Select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as Scope })}>
                  {SCOPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </label>
              <label className="min-w-48 flex-1">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Catégorie</span>
                <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Ex. Distribution automobile" />
              </label>
              <label className="w-24">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Rang (optionnel)</span>
                <Input type="number" min="1" value={form.rank} onChange={(e) => setForm({ ...form, rank: e.target.value })} />
              </label>
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">% part de marché</span>
                <Input type="number" min="0" max="100" step="0.01" value={form.share} onChange={(e) => setForm({ ...form, share: e.target.value })} />
              </label>
            </div>
            <Input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="Libellé — ex. « 1er réseau automobile du pays »"
            />
            <div className="flex items-center gap-3">
              <Button disabled={addMutation.isPending || !canSubmit} onClick={() => addMutation.mutate()}>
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
