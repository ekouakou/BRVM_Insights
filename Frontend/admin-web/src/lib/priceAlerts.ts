/** Alertes de prix automatiques (api_price_alerts.php, action overview ; règles dans class/PriceAlertRules.php). */

export type AlertDirection = 'hausse' | 'baisse' | 'neutre'

export interface PriceAlertRule {
  key: string
  label: string
  description: string
  direction: AlertDirection
  enabled: boolean
  /** null : règle sans seuil réglable. */
  threshold: number | null
  default_threshold: number | null
  unit: string | null
  min: number | null
  max: number | null
}

export interface PriceAlertEvent {
  id: number
  company_id: number
  symbol: string
  name: string
  rule_key: string
  session_date: string
  direction: AlertDirection
  message: string
  close_price: number
  /** false : notifiée, puis démentie par un cours plus récent de la même séance. */
  still_valid: boolean
  detected_at: string
  notified_at: string | null
}

export interface PriceAlertsOverview {
  session_date: string | null
  checked_at: string | null
  rules: PriceAlertRule[]
  events: PriceAlertEvent[]
}

export interface CompanyAlerts {
  company_id: number
  symbol: string
  name: string
  events: PriceAlertEvent[]
}

export interface AlertFilters {
  companyId: string
  direction: '' | AlertDirection
  ruleKey: string
}

export function filterEvents(events: PriceAlertEvent[], filters: AlertFilters): PriceAlertEvent[] {
  return events.filter(
    (e) =>
      (!filters.companyId || String(e.company_id) === filters.companyId) &&
      (!filters.direction || e.direction === filters.direction) &&
      (!filters.ruleKey || e.rule_key === filters.ruleKey),
  )
}

/** Une entrée par société : alerte la plus récente d'abord, puis le plus d'alertes, puis le symbole. */
export function groupByCompany(events: PriceAlertEvent[]): CompanyAlerts[] {
  const groups = new Map<number, CompanyAlerts>()
  for (const event of events) {
    const group = groups.get(event.company_id) ?? { company_id: event.company_id, symbol: event.symbol, name: event.name, events: [] }
    group.events.push(event)
    groups.set(event.company_id, group)
  }
  for (const group of groups.values()) group.events.sort((a, b) => b.session_date.localeCompare(a.session_date) || a.id - b.id)
  return [...groups.values()].sort(
    (a, b) =>
      b.events[0].session_date.localeCompare(a.events[0].session_date) || b.events.length - a.events.length || a.symbol.localeCompare(b.symbol),
  )
}

/** Libellé, repère et couleurs de chaque sens d’alerte. */
export const DIRECTION: Record<AlertDirection, { mark: string; className: string }> = {
  baisse: { mark: '▼', className: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
  hausse: { mark: '▲', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  neutre: { mark: '●', className: 'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
}

type DirectionCounts = Record<AlertDirection, number>
export type HistoryEvent = Pick<PriceAlertEvent, 'id' | 'rule_key' | 'session_date' | 'direction' | 'message'>

/** api_price_alerts.php, action history sans société. */
export interface MarketAlertHistory {
  rules: PriceAlertRule[]
  dates: string[]
  sessions: ({ date: string } & DirectionCounts)[]
  companies: ({ company_id: number; symbol: string; name: string } & DirectionCounts)[]
}

/** api_price_alerts.php, action history pour une société. */
export interface CompanyAlertHistory {
  rules: PriceAlertRule[]
  dates: string[]
  quotes: { date: string; close: number }[]
  events: HistoryEvent[]
}

/** Variation du cours, en %, entre la séance de l’alerte et la N-ième suivante ; null si elle n’a pas encore eu lieu. */
export function changeAfter(quotes: { date: string; close: number }[], sessionDate: string, sessions: number): number | null {
  const start = quotes.findIndex((q) => q.date === sessionDate)
  const end = start < 0 ? undefined : quotes[start + sessions]
  return end ? (end.close / quotes[start].close - 1) * 100 : null
}
