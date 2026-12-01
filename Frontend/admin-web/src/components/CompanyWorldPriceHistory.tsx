import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyWorldPriceEntry } from '../lib/types'
import { Button, ErrorState, Input, LoadingState } from './ui'
import { PriceHistoryChart } from './PriceHistoryChart'

const CHART_COLOR = '#f59e0b'

/** Une ligne d'historique — affichage, ou édition en place si "isEditing". */
function PriceRow({ entry, isEditing, onEdit, onCancel, onSave, isSaving, onDelete }: {
  entry: CompanyWorldPriceEntry
  isEditing: boolean
  onEdit: () => void
  onCancel: () => void
  onSave: (fields: { price_date: string; price_value: number; unit: string; commodity_label: string | null }) => void
  isSaving: boolean
  onDelete: () => void
}) {
  const [priceDate, setPriceDate] = useState(entry.price_date)
  const [priceValue, setPriceValue] = useState(String(entry.price_value))
  const [unit, setUnit] = useState(entry.unit)
  const [commodityLabel, setCommodityLabel] = useState(entry.commodity_label ?? '')

  if (!isEditing) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <div className="min-w-0">
          <span className="tabular-nums font-medium text-gray-800 dark:text-gray-100">{entry.price_value} {entry.unit}</span>
          <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{entry.price_date}</span>
          {entry.commodity_label && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">— {entry.commodity_label}</span>}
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

  const canSubmit = priceDate !== '' && priceValue !== '' && !Number.isNaN(Number(priceValue)) && unit.trim() !== ''

  return (
    <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-36">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Date</span>
          <Input type="date" value={priceDate} onChange={(e) => setPriceDate(e.target.value)} />
        </label>
        <label className="w-28">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Cours</span>
          <Input type="number" min="0" step="0.01" value={priceValue} onChange={(e) => setPriceValue(e.target.value)} />
        </label>
        <label className="w-32">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Unité</span>
          <Input value={unit} onChange={(e) => setUnit(e.target.value)} />
        </label>
        <label className="min-w-40 flex-1">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Référence (optionnel)</span>
          <Input value={commodityLabel} onChange={(e) => setCommodityLabel(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Button
          disabled={isSaving || !canSubmit}
          onClick={() => onSave({ price_date: priceDate, price_value: Number(priceValue), unit: unit.trim(), commodity_label: commodityLabel.trim() || null })}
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
 * Historique du cours mondial de la matière première suivie
 * (company_world_price_history, migration 035) — pendant du prix local
 * (CompanyLocalPriceHistory) : pour les entreprises exposées aux cours
 * mondiaux, le cours de la matière première (USD, cotée à SICOM/Bursa
 * Malaysia/Brent selon le cas) est une série distincte du prix local, tout
 * aussi utile à suivre. Affiché sous le bloc Prix international quand
 * celui-ci n'est pas "non".
 */
export function CompanyWorldPriceHistory({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [priceDate, setPriceDate] = useState('')
  const [priceValue, setPriceValue] = useState('')
  const [unit, setUnit] = useState('USD/tonne')
  const [commodityLabel, setCommodityLabel] = useState('')

  const listQuery = useQuery({
    queryKey: ['company-world-price', companyId],
    queryFn: () => callApi<{ history: CompanyWorldPriceEntry[]; count: number }>('api_company_world_price.php', 'list', { company_id: companyId }),
  })
  const history = listQuery.data?.history ?? []
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-world-price', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_world_price.php', 'add', {
        company_id: companyId,
        price_date: priceDate,
        price_value: Number(priceValue),
        unit: unit.trim(),
        commodity_label: commodityLabel.trim() || null,
      }),
    onSuccess: () => {
      setShowForm(false)
      setPriceDate('')
      setPriceValue('')
      setCommodityLabel('')
      invalidate()
    },
  })

  const updateMutation = useMutation({
    mutationFn: (vars: { id: number; price_date: string; price_value: number; unit: string; commodity_label: string | null }) =>
      callApi('api_company_world_price.php', 'update', vars),
    onSuccess: () => { setEditingId(null); invalidate() },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_world_price.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  const canSubmit = priceDate !== '' && priceValue !== '' && !Number.isNaN(Number(priceValue)) && unit.trim() !== ''

  return (
    <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Cours mondial (historique)</p>

      {listQuery.isLoading && <LoadingState />}
      {listQuery.error && <ErrorState message={(listQuery.error as Error).message} />}

      {!listQuery.isLoading && history.length === 0 && (
        <p className="mb-2 text-sm italic text-gray-400 dark:text-gray-500">Aucun relevé enregistré.</p>
      )}

      {(() => {
        const mainUnit = history[0]?.unit
        const chartPoints = history
          .filter((h) => h.unit === mainUnit)
          .map((h) => ({ price_date: h.price_date, price_value: Number(h.price_value) }))
        return chartPoints.length >= 2 ? (
          <div className="mb-2">
            <PriceHistoryChart data={chartPoints} color={CHART_COLOR} unit={mainUnit} />
          </div>
        ) : null
      })()}

      <div className="flex flex-col gap-1.5">
        {history.map((h) => (
          <PriceRow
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

      <div className="mt-2">
        {!showForm ? (
          <Button variant="secondary" onClick={() => setShowForm(true)}>+ Ajouter un relevé</Button>
        ) : (
          <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
            <div className="flex flex-wrap items-end gap-3">
              <label className="w-36">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Date</span>
                <Input type="date" value={priceDate} onChange={(e) => setPriceDate(e.target.value)} />
              </label>
              <label className="w-28">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Cours</span>
                <Input type="number" min="0" step="0.01" value={priceValue} onChange={(e) => setPriceValue(e.target.value)} />
              </label>
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Unité</span>
                <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="USD/tonne" />
              </label>
              <label className="min-w-40 flex-1">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Référence (optionnel)</span>
                <Input value={commodityLabel} onChange={(e) => setCommodityLabel(e.target.value)} placeholder="Ex. Caoutchouc naturel (SICOM)" />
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
      </div>
    </div>
  )
}
