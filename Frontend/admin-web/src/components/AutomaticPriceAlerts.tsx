import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import { DIRECTION, filterEvents, groupByCompany, type AlertDirection, type AlertFilters, type PriceAlertsOverview } from '../lib/priceAlerts'
import { QueryState } from './QueryState'
import { Card, InfoPanel, SearchableSelect, Select, StatTile } from './ui'

/** Les cours arrivent à chaque passage de la tâche planifiée : l'écran relit les alertes chaque minute. */
const REFRESH_MS = 60_000

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

export function AutomaticPriceAlerts({ onHistory }: { onHistory: (companyId: number) => void }) {
  const [sessions, setSessions] = useState(1)
  const [filters, setFilters] = useState<AlertFilters>({ companyId: '', direction: '', ruleKey: '' })
  const query = useQuery({
    queryKey: ['price-alerts', 'overview', sessions],
    queryFn: () => callApi<PriceAlertsOverview>('api_price_alerts.php', 'overview', { sessions }),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  })
  const data = query.data
  if (!data) return <QueryState query={query} loadingLabel="Lecture des alertes…" />

  const events = filterEvents(data.events, filters)
  const groups = groupByCompany(events)
  const count = (direction: AlertDirection) => events.filter((e) => e.direction === direction).length
  const labels = new Map(data.rules.map((r) => [r.key, r.label]))
  const companies = groupByCompany(data.events).sort((a, b) => a.symbol.localeCompare(b.symbol))
  const filtered = Boolean(filters.companyId || filters.direction || filters.ruleKey)

  return (
    <div className="flex flex-col gap-4">
      <QueryState query={query} />
      <p className="text-sm text-ink-3">
        {data.session_date ? `Dernière séance : ${day(data.session_date)}` : 'Aucun cours enregistré'}
        {data.checked_at ? ` · calculées le ${day(data.checked_at.slice(0, 10))} à ${data.checked_at.slice(11, 16)}` : ' · pas encore calculées'}
      </p>

      <InfoPanel>
        <p>
          Les alertes de toutes les sociétés cotées sont recalculées après chaque synchronisation des cours, et les nouvelles sont envoyées en une
          seule notification. Les règles et leurs seuils se changent dans l’onglet Réglages.
        </p>
        <p>
          Pendant la séance, le cours bouge encore : une alerte peut disparaître. Si elle avait déjà été notifiée, elle reste affichée, barrée.
        </p>
        <p>Une alerte signale un mouvement ; elle n’en donne pas la cause et n’est pas un conseil d’achat ou de vente.</p>
      </InfoPanel>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Période</span>
          <Select value={sessions} onChange={(e) => setSessions(Number(e.target.value))}>
            <option value={1}>Dernière séance</option>
            <option value={5}>5 dernières séances</option>
            <option value={20}>20 dernières séances</option>
            <option value={60}>60 dernières séances</option>
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Entreprise</span>
          <SearchableSelect
            value={filters.companyId}
            onChange={(companyId) => setFilters({ ...filters, companyId })}
            placeholder="Toutes"
            options={companies.map((c) => ({ value: String(c.company_id), label: `${c.symbol} — ${c.name}` }))}
          />
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Sens</span>
          <Select value={filters.direction} onChange={(e) => setFilters({ ...filters, direction: e.target.value as AlertFilters['direction'] })}>
            <option value="">Tous</option>
            <option value="baisse">Baisse</option>
            <option value="hausse">Hausse</option>
            <option value="neutre">Volume</option>
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Type d’alerte</span>
          <SearchableSelect
            value={filters.ruleKey}
            onChange={(ruleKey) => setFilters({ ...filters, ruleKey })}
            placeholder="Tous"
            options={data.rules.map((r) => ({ value: r.key, label: r.label }))}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Sociétés en alerte" value={groups.length} />
        <StatTile label="Alertes de baisse" value={count('baisse')} tone="negative" />
        <StatTile label="Alertes de hausse" value={count('hausse')} tone="positive" />
        <StatTile label="Volumes anormaux" value={count('neutre')} />
      </div>

      {groups.length === 0 ? (
        <p className="text-sm text-ink-3">{filtered ? 'Aucune alerte ne correspond à ces filtres.' : 'Aucune alerte sur cette période.'}</p>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {groups.map((group) => (
              <li key={group.company_id} className="grid gap-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[220px_1fr]">
                <div>
                  <Link to={`/company?symbol=${group.symbol}`} className="font-semibold text-ink underline-offset-2 hover:underline">
                    {group.symbol}
                  </Link>
                  <p className="text-xs text-ink-3">{group.name}</p>
                  <button
                    type="button"
                    aria-label={`Historique et graphique de ${group.symbol}`}
                    onClick={() => onHistory(group.company_id)}
                    className="mt-1 text-xs font-medium text-signal underline-offset-2 hover:underline"
                  >
                    Historique et graphique
                  </button>
                </div>
                <ul aria-label={`Alertes ${group.symbol}`} className="flex flex-col gap-2">
                  {group.events.map((event) => (
                    <li key={event.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${DIRECTION[event.direction].className}`}>
                        <span aria-hidden="true">{DIRECTION[event.direction].mark}</span> {labels.get(event.rule_key) ?? event.rule_key}
                      </span>
                      <span className={event.still_valid ? 'text-ink' : 'text-ink-3 line-through'}>{event.message}</span>
                      {!event.still_valid && <span className="text-xs text-ink-3">n’est plus vraie au dernier cours</span>}
                      {sessions > 1 && <span className="text-xs text-ink-3">{day(event.session_date)}</span>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
