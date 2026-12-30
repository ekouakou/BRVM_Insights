import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import type { PriceAlertRule, PriceAlertsOverview } from '../lib/priceAlerts'
import { QueryState } from './QueryState'
import { Button, Card, ErrorState, Input } from './ui'

/** Réglage des règles automatiques, commun à toutes les sociétés. */
export function PriceAlertRules() {
  const query = useQuery({
    queryKey: ['price-alerts', 'overview', 1],
    queryFn: () => callApi<PriceAlertsOverview>('api_price_alerts.php', 'overview', { sessions: 1 }),
  })
  if (!query.data) return <QueryState query={query} loadingLabel="Lecture des réglages…" />
  return (
    <Card title="Règles automatiques">
      <p className="mb-4 text-sm text-ink-3">
        Ces réglages valent pour toutes les sociétés. Pour surveiller un cours précis sur une seule société, utilise l’onglet Mes seuils.
      </p>
      <ul className="divide-y divide-line">
        {query.data.rules.map((rule) => (
          // La clé reprend le réglage enregistré : le champ repart de lui après une sauvegarde.
          <RuleRow key={`${rule.key}-${rule.enabled}-${rule.threshold}`} rule={rule} />
        ))}
      </ul>
    </Card>
  )
}

function RuleRow({ rule }: { rule: PriceAlertRule }) {
  const queryClient = useQueryClient()
  const [threshold, setThreshold] = useState(rule.threshold === null ? '' : String(rule.threshold))
  const save = useMutation({
    mutationFn: (enabled: boolean) =>
      callApi('api_price_alerts.php', 'save_rule', {
        rule_key: rule.key,
        enabled: enabled ? 1 : 0,
        threshold: rule.threshold === null ? null : Number(threshold),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['price-alerts'] }),
  })
  const changed = rule.threshold !== null && Number(threshold) !== rule.threshold

  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <label className="flex items-center gap-2 text-sm font-medium text-ink">
            <input type="checkbox" checked={rule.enabled} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
            {rule.label}
          </label>
          <p className="mt-1 text-xs text-ink-3">{rule.description}</p>
        </div>
        {rule.threshold !== null && (
          <div className="flex items-center gap-2 text-sm text-ink-2">
            <div className="w-24">
              <Input
                type="number"
                aria-label={`Seuil : ${rule.label}`}
                title={`Entre ${fmt(rule.min)} et ${fmt(rule.max)} — ${fmt(rule.default_threshold)} par défaut`}
                min={rule.min ?? undefined}
                max={rule.max ?? undefined}
                step={rule.unit === 'séances' ? 1 : 0.5}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </div>
            <span className="w-14">{rule.unit}</span>
            <Button variant="secondary" disabled={!changed || !threshold || save.isPending} onClick={() => save.mutate(rule.enabled)}>
              Enregistrer
            </Button>
          </div>
        )}
      </div>
      {save.isError && <ErrorState message={(save.error as Error).message} />}
    </li>
  )
}
