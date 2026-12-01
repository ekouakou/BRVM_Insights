import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyInternationalPricingEntry } from '../lib/types'
import { Button, Card, ErrorState, Input, LoadingState, Select } from './ui'
import { CompanyLocalPriceHistory } from './CompanyLocalPriceHistory'
import { CompanyWorldPriceHistory } from './CompanyWorldPriceHistory'

type Level = CompanyInternationalPricingEntry['pricing_level']

const LEVEL_OPTIONS: { value: Level; label: string }[] = [
  { value: 'non', label: 'Non' },
  { value: 'partiellement', label: 'Partiellement' },
  { value: 'oui', label: 'Oui' },
]

function levelBadgeClass(level: Level) {
  switch (level) {
    case 'oui':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    case 'partiellement':
      return 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
    default:
      return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  }
}

/**
 * Historique du critère « Prix fixés à l'international ? »
 * (company_international_pricing_history, migration 032) — le prix de
 * vente (ou au minimum le coût des intrants) dépend-il de cours mondiaux
 * plutôt que d'un prix purement local/régulé ? Historisé : ajouter une
 * entrée clôture automatiquement l'entrée en cours. Voir
 * ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyInternationalPricingHistory({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [level, setLevel] = useState<Level>('non')
  const [explanation, setExplanation] = useState('')
  const [validFrom, setValidFrom] = useState('')

  const historyQuery = useQuery({
    queryKey: ['company-international-pricing', companyId],
    queryFn: () => callApi<{ history: CompanyInternationalPricingEntry[]; count: number }>(
      'api_company_international_pricing.php', 'list', { company_id: companyId },
    ),
  })
  const history = historyQuery.data?.history ?? []
  const current = history.find((h) => h.valid_to === null) ?? null

  // Masqué par défaut pour les entreprises dont le prix n'est pas mondial —
  // pas pertinent d'afficher le bloc en détail, mais reste accessible via
  // "Afficher / gérer" pour enregistrer un futur changement. Un booléen de
  // rendu, PAS un retour anticipé : tous les hooks ci-dessous doivent
  // s'exécuter à chaque rendu (règles des hooks React), quel que soit l'état
  // collapsed/expanded.
  const isNonInternational = current !== null && current.pricing_level === 'non'
  const collapsed = isNonInternational && !expanded

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-international-pricing', companyId] })

  const addMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_international_pricing.php', 'add', {
        company_id: companyId,
        pricing_level: level,
        explanation: explanation.trim() || null,
        valid_from: validFrom || null,
      }),
    onSuccess: () => {
      setShowForm(false)
      setLevel('non')
      setExplanation('')
      setValidFrom('')
      invalidate()
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi('api_company_international_pricing.php', 'delete', { id }),
    onSuccess: invalidate,
  })

  if (collapsed) {
    return (
      <Card title="Prix international">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-gray-500 dark:text-gray-400">Prix fixé localement — non exposé aux cours mondiaux.</p>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="shrink-0 text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            Afficher / gérer
          </button>
        </div>
      </Card>
    )
  }

  return (
    <Card title="Prix international">
      {historyQuery.isLoading && <LoadingState />}
      {historyQuery.error && <ErrorState message={(historyQuery.error as Error).message} />}

      {current && (
        <div className="mb-3">
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${levelBadgeClass(current.pricing_level)}`}>
            {LEVEL_OPTIONS.find((o) => o.value === current.pricing_level)?.label}
          </span>
          {current.explanation && (
            <>
              <div className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                Politique de fixation des prix
              </div>
              <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{current.explanation}</p>
            </>
          )}
        </div>
      )}
      {!current && !historyQuery.isLoading && (
        <p className="mb-3 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
      )}

      {!showForm ? (
        <Button variant="secondary" onClick={() => setShowForm(true)}>+ Enregistrer un changement</Button>
      ) : (
        <div className="flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
          <div className="flex flex-wrap items-end gap-3">
            <label className="w-40">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Nouveau niveau</span>
              <Select value={level} onChange={(e) => setLevel(e.target.value as Level)}>
                {LEVEL_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </label>
            <label className="w-40">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                Effectif à partir du
              </span>
              <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
            </label>
          </div>
          <textarea
            placeholder="Explication…"
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            rows={2}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
          />
          <div className="flex items-center gap-3">
            <Button disabled={addMutation.isPending} onClick={() => addMutation.mutate()}>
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

      {history.length > 1 && (
        <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Historique</p>
          {history.map((h) => (
            <div key={h.id} className="flex items-start justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
              <div>
                <span className={`mr-2 rounded-full px-2 py-0.5 font-semibold ${levelBadgeClass(h.pricing_level)}`}>
                  {LEVEL_OPTIONS.find((o) => o.value === h.pricing_level)?.label}
                </span>
                <span>{h.valid_from ?? '…'} → {h.valid_to ?? "aujourd'hui"}</span>
                {h.explanation && <p className="mt-0.5 text-gray-600 dark:text-gray-300">{h.explanation}</p>}
              </div>
              <button
                type="button"
                onClick={() => { if (window.confirm('Supprimer définitivement cette entrée ?')) deleteMutation.mutate(h.id) }}
                className="shrink-0 text-red-500 underline hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
              >
                Supprimer
              </button>
            </div>
          ))}
        </div>
      )}

      {current && current.pricing_level !== 'non' && (
        <>
          <CompanyWorldPriceHistory companyId={companyId} />
          <CompanyLocalPriceHistory companyId={companyId} />
        </>
      )}

      {isNonInternational && expanded && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="mt-3 text-xs text-gray-400 underline hover:text-gray-600 dark:hover:text-gray-300"
        >
          Masquer à nouveau
        </button>
      )}
    </Card>
  )
}
