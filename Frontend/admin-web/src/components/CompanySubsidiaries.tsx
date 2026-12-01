import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { Company, CompanySubsidiary } from '../lib/types'
import { Button, Card, ErrorState, Input, LoadingState, Select } from './ui'

const emptyForm = { name: '', country: '', percent: '', linkedCompanyId: '' }

/**
 * Filiales détenues par une entreprise cotée (company_subsidiaries,
 * migration 034) — distinct de l'actionnariat (company_shareholders, QUI
 * détient le capital de la société cotée) : ici, QUOI la société cotée
 * détient elle-même. Voir ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanySubsidiaries({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const listQuery = useQuery({
    queryKey: ['company-subsidiaries', companyId],
    queryFn: () => callApi<{ subsidiaries: CompanySubsidiary[]; count: number }>('api_company_subsidiaries.php', 'list', { company_id: companyId }),
  })
  const subsidiaries = listQuery.data?.subsidiaries ?? []

  // Réutilise le cache déjà chargé par CompanyDashboard (même clé de requête).
  const companiesQuery = useQuery({
    queryKey: ['companies-list'],
    queryFn: () => callApi<Company[]>('api_companies.php', 'list', { per_page: 200, active: 1 }),
  })
  const companies = [...(companiesQuery.data ?? [])].sort((a, b) => a.symbol.localeCompare(b.symbol))

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-subsidiaries', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_subsidiaries.php', 'add', {
        company_id: companyId,
        subsidiary_name: form.name.trim(),
        country: form.country.trim() || null,
        ownership_percent: form.percent === '' ? null : Number(form.percent),
        linked_company_id: form.linkedCompanyId ? Number(form.linkedCompanyId) : null,
      }),
    onSuccess: () => { setShowForm(false); setForm(emptyForm); invalidate() },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_subsidiaries.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  return (
    <Card title="Filiales">
      {listQuery.isLoading && <LoadingState />}
      {listQuery.error && <ErrorState message={(listQuery.error as Error).message} />}

      {!listQuery.isLoading && subsidiaries.length === 0 && (
        <p className="mb-3 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
      )}

      <div className="flex flex-col gap-2">
        {subsidiaries.map((s) => (
          <div key={s.id} className="flex items-start justify-between gap-2 rounded-md border border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-gray-800 dark:text-gray-100">{s.subsidiary_name}</span>
                {s.country && (
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                    {s.country}
                  </span>
                )}
                {s.ownership_percent !== null && (
                  <span className="tabular-nums text-xs text-gray-500 dark:text-gray-400">{s.ownership_percent}%</span>
                )}
                {s.linked_company_symbol && (
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    Cotée à la BRVM ({s.linked_company_symbol})
                  </span>
                )}
              </div>
              {s.description && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{s.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => { if (window.confirm(`Supprimer définitivement « ${s.subsidiary_name} » ?`)) deleteMutation.mutate(s.id) }}
              className="shrink-0 text-xs text-red-500 underline hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
            >
              Supprimer
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3">
        {!showForm ? (
          <Button variant="secondary" onClick={() => setShowForm(true)}>+ Ajouter une filiale</Button>
        ) : (
          <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-48 flex-1">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Nom</span>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Orabank Mali" />
              </label>
              <label className="w-40">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Pays (optionnel)</span>
                <Input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} placeholder="Ex. Mali" />
              </label>
              <label className="w-28">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">% détenu</span>
                <Input type="number" min="0" max="100" step="0.01" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} />
              </label>
              <label className="w-56">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Si aussi cotée à la BRVM</span>
                <Select value={form.linkedCompanyId} onChange={(e) => setForm({ ...form, linkedCompanyId: e.target.value })}>
                  <option value="">Aucune (non cotée)</option>
                  {companies.filter((c) => c.company_id !== companyId).map((c) => (
                    <option key={c.company_id} value={c.company_id}>{c.symbol} — {c.name}</option>
                  ))}
                </Select>
              </label>
            </div>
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
