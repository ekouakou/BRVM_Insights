import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyBusinessRelationship } from '../lib/types'
import { Button, Card, ErrorState, Input, LoadingState, Select } from './ui'

type RelationshipType = CompanyBusinessRelationship['relationship_type']

const TYPE_OPTIONS: { value: RelationshipType; label: string }[] = [
  { value: 'actionnaire_technique', label: 'Actionnaire technique' },
  { value: 'licence_marque', label: 'Licence de marque' },
  { value: 'fournisseur_cle', label: 'Fournisseur clé' },
  { value: 'equipementier', label: 'Équipementier' },
  { value: 'distributeur', label: 'Distributeur' },
  { value: 'client_principal', label: 'Client principal' },
  { value: 'client_categorie', label: 'Client (catégorie)' },
  { value: 'autre', label: 'Autre' },
]

function typeLabel(t: RelationshipType) {
  return TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t
}

const emptyForm = { type: 'client_principal' as RelationshipType, name: '', named: true, description: '', sourceNote: '' }

/**
 * Partenaires ET clients d'une entreprise (company_business_relationships,
 * migration 029) — actionnaire technique, licence de marque, fournisseur,
 * équipementier, distributeur, ou client nommé/par catégorie. Voir
 * ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyBusinessRelationships({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const listQuery = useQuery({
    queryKey: ['company-business-relationships', companyId],
    queryFn: () => callApi<{ relationships: CompanyBusinessRelationship[]; count: number }>('api_company_business_relationships.php', 'list', { company_id: companyId }),
  })
  const relationships = listQuery.data?.relationships ?? []
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-business-relationships', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_business_relationships.php', 'add', {
        company_id: companyId,
        relationship_type: form.type,
        counterparty_name: form.name.trim(),
        is_named: form.named ? 1 : 0,
        description: form.description.trim() || null,
        source_note: form.sourceNote.trim() || null,
      }),
    onSuccess: () => { setShowForm(false); setForm(emptyForm); invalidate() },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_business_relationships.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  return (
    <Card title="Partenaires & clients">
      {listQuery.isLoading && <LoadingState />}
      {listQuery.error && <ErrorState message={(listQuery.error as Error).message} />}

      {!listQuery.isLoading && relationships.length === 0 && (
        <p className="mb-3 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
      )}

      <div className="flex flex-col gap-2">
        {relationships.map((r) => (
          <div key={r.id} className="flex items-start justify-between gap-2 rounded-md border border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-gray-800 dark:text-gray-100">{r.counterparty_name}</span>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                  {typeLabel(r.relationship_type)}
                </span>
                {!r.is_named && (
                  <span className="text-[11px] italic text-gray-400 dark:text-gray-500">catégorie générique</span>
                )}
                {r.until_date && (
                  <span className="text-[11px] text-gray-400 dark:text-gray-500">jusqu'au {r.until_date}</span>
                )}
              </div>
              {r.description && <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">{r.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => { if (window.confirm(`Supprimer définitivement « ${r.counterparty_name} » ?`)) deleteMutation.mutate(r.id) }}
              className="shrink-0 text-xs text-red-500 underline hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
            >
              Supprimer
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3">
        {!showForm ? (
          <Button variant="secondary" onClick={() => setShowForm(true)}>+ Ajouter un partenaire/client</Button>
        ) : (
          <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-48 flex-1">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Nom / catégorie</span>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Michelin, ou « Grande distribution »" />
              </label>
              <label className="w-56">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Type</span>
                <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as RelationshipType })}>
                  {TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </label>
              <label className="flex items-center gap-2 pb-1.5 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" checked={form.named} onChange={(e) => setForm({ ...form, named: e.target.checked })} />
                Contrepartie nommée et vérifiée
              </label>
            </div>
            <textarea
              placeholder="Description (optionnel)…"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={2}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
            />
            <Input
              value={form.sourceNote}
              onChange={(e) => setForm({ ...form, sourceNote: e.target.value })}
              placeholder="Source (optionnel)"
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
