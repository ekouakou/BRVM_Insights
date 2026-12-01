import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import { Card, Select } from './ui'

type SeasonalValue = 'non' | 'partiellement' | 'oui'

const SEASONAL_OPTIONS: { value: SeasonalValue; label: string }[] = [
  { value: 'non', label: 'Non' },
  { value: 'partiellement', label: 'Partiellement' },
  { value: 'oui', label: 'Oui' },
]

/** Édition en place d'un champ texte de `companies` — un seul appel PATCH-like (`update`, un seul champ) par sauvegarde. */
function EditableField({
  companyId,
  field,
  label,
  value,
  placeholder,
  onSaved,
}: {
  companyId: number
  field: 'description' | 'products_services' | 'seasonal_detail' | 'trading_classification_note'
  label: string
  value: string | null | undefined
  placeholder: string
  onSaved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')

  const saveMutation = useMutation({
    mutationFn: (text: string) => callApi('api_companies.php', 'update', { id: companyId, [field]: text }),
    onSuccess: () => { onSaved(); setEditing(false) },
  })

  if (!editing) {
    return (
      <div className="flex items-start justify-between gap-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</div>
          {value ? (
            <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{value}</p>
          ) : (
            <p className="text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => { setDraft(value ?? ''); setEditing(true) }}
          className="shrink-0 text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
        >
          Modifier
        </button>
      </div>
    )
  }

  return (
    <div className="py-2">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</div>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        placeholder={placeholder}
        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      />
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          disabled={saveMutation.isPending}
          onClick={() => saveMutation.mutate(draft.trim())}
          className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
        >
          {saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
        >
          Annuler
        </button>
        {saveMutation.isError && (
          <span className="text-xs text-red-600 dark:text-red-400">{(saveMutation.error as Error).message}</span>
        )}
      </div>
    </div>
  )
}

/**
 * Fiche descriptive d'une entreprise — Domaine (companies.description),
 * Produits / services (companies.products_services), Saisonnière
 * (companies.is_seasonal) et Détail saisonnier (companies.seasonal_detail) —
 * migrations 030/031. Voir ANALYSE_ENTREPRISES_BRVM.md pour la définition de
 * chaque champ.
 */
export function CompanyProfile({
  companyId,
  description,
  productsServices,
  isSeasonal,
  seasonalDetail,
  isTradingCompany,
  tradingClassificationNote,
}: {
  companyId: number
  description: string | null | undefined
  productsServices: string | null | undefined
  isSeasonal: SeasonalValue | null | undefined
  seasonalDetail: string | null | undefined
  isTradingCompany: number | null | undefined
  tradingClassificationNote: string | null | undefined
}) {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['companies-list'] })

  const seasonalMutation = useMutation({
    mutationFn: (is_seasonal: SeasonalValue) => callApi('api_companies.php', 'update', { id: companyId, is_seasonal }),
    onSuccess: invalidate,
  })

  const tradingMutation = useMutation({
    mutationFn: (is_trading_company: boolean) => callApi('api_companies.php', 'update', { id: companyId, is_trading_company: is_trading_company ? 1 : 0 }),
    onSuccess: invalidate,
  })

  return (
    <Card title="Fiche entreprise">
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        <EditableField
          companyId={companyId}
          field="description"
          label="Domaine"
          value={description}
          placeholder="Ex. fabrication et distribution de produits agroalimentaires…"
          onSaved={invalidate}
        />
        <EditableField
          companyId={companyId}
          field="products_services"
          label="Produits / services"
          value={productsServices}
          placeholder="Ex. café soluble, cubes et condiments, lait, nutrition infantile…"
          onSaved={invalidate}
        />
        <div className="flex items-center justify-between gap-3 py-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
            Entreprise saisonnière ?
          </span>
          <div className="w-44">
            <Select
              value={isSeasonal ?? 'non'}
              onChange={(e) => seasonalMutation.mutate(e.target.value as SeasonalValue)}
              disabled={seasonalMutation.isPending}
            >
              {SEASONAL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </div>
        </div>
        {seasonalMutation.isError && (
          <p className="py-1 text-xs text-red-600 dark:text-red-400">{(seasonalMutation.error as Error).message}</p>
        )}
        <EditableField
          companyId={companyId}
          field="seasonal_detail"
          label="Détail saisonnier"
          value={seasonalDetail}
          placeholder="Ex. haute saison novembre-avril, basse saison mai-octobre…"
          onSaved={invalidate}
        />
        <div className="flex items-center justify-between gap-3 py-2">
          <span
            className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500"
            title="Ton jugement — classement personnel, pas une donnée du document"
          >
            Entreprise de trading ?
          </span>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={!!isTradingCompany}
              disabled={tradingMutation.isPending}
              onChange={(e) => tradingMutation.mutate(e.target.checked)}
            />
            {isTradingCompany ? 'Oui' : 'Non'}
          </label>
        </div>
        {tradingMutation.isError && (
          <p className="py-1 text-xs text-red-600 dark:text-red-400">{(tradingMutation.error as Error).message}</p>
        )}
        <EditableField
          companyId={companyId}
          field="trading_classification_note"
          label="Pourquoi (optionnel)"
          value={tradingClassificationNote}
          placeholder="Ex. cyclique fort, suit le cours mondial du caoutchouc — profil trading actif plutôt que détention longue…"
          onSaved={invalidate}
        />
      </div>
    </Card>
  )
}
