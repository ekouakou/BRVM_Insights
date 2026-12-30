import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import { changeAfter, DIRECTION, type AlertDirection, type CompanyAlertHistory, type HistoryEvent, type MarketAlertHistory } from '../lib/priceAlerts'
import { useCompanies } from '../lib/useCompanies'
import { QueryState } from './QueryState'
import { Card, SearchableSelect, Select, Table } from './ui'

const COLOR: Record<AlertDirection, string> = {
  hausse: 'var(--chart-positive)',
  baisse: 'var(--chart-negative)',
  neutre: 'var(--chart-muted)',
}
/** Séances regardées après une alerte. */
const AFTER = 5
const PAGE = 20

const date = (iso: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', options)
const tick = (iso: string) => date(iso, { day: 'numeric', month: 'short' })

/** Historique des alertes : le cours d'une société avec ses alertes, ou le nombre d'alertes de toute la cote. */
export function PriceAlertHistory({ companyId, onCompany }: { companyId: string; onCompany: (companyId: string) => void }) {
  const [sessions, setSessions] = useState(120)
  const [ruleKey, setRuleKey] = useState('')
  const companies = useCompanies().data ?? []
  const params = { sessions, company_id: companyId ? Number(companyId) : null, rule_key: ruleKey }
  const query = useQuery({
    queryKey: ['price-alerts', 'history', params],
    queryFn: () => callApi<MarketAlertHistory | CompanyAlertHistory>('api_price_alerts.php', 'history', params),
    // Garder l'affichage pendant un changement de durée, mais jamais les données d'une autre société.
    placeholderData: (previous, previousQuery) =>
      (previousQuery?.queryKey[2] as typeof params | undefined)?.company_id === params.company_id ? keepPreviousData(previous) : undefined,
  })
  const data = query.data
  const company = companies.find((c) => String(c.company_id) === companyId)

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Entreprise</span>
          <SearchableSelect
            value={companyId}
            onChange={onCompany}
            placeholder="Toute la cote"
            options={companies.map((c) => ({ value: String(c.company_id), label: `${c.symbol} — ${c.name}` }))}
          />
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Durée</span>
          <Select value={sessions} onChange={(e) => setSessions(Number(e.target.value))}>
            <option value={20}>1 mois (20 séances)</option>
            <option value={60}>3 mois (60 séances)</option>
            <option value={120}>6 mois (120 séances)</option>
            <option value={250}>1 an (250 séances)</option>
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium text-ink-2">Type d’alerte</span>
          <SearchableSelect
            value={ruleKey}
            onChange={setRuleKey}
            placeholder="Tous"
            options={(data?.rules ?? []).map((r) => ({ value: r.key, label: r.label }))}
          />
        </label>
      </div>

      <QueryState query={query} title="Historique des alertes" loadingLabel="Chargement de l’historique…" />
      {companyId && (
        <button type="button" onClick={() => onCompany('')} className="self-start text-sm font-medium text-signal underline-offset-2 hover:underline">
          ← Toute la cote
        </button>
      )}
      {data && 'quotes' in data && <CompanyHistory key={companyId} data={data} title={company ? `${company.symbol} — ${company.name}` : 'Cours et alertes'} />}
      {data && 'companies' in data && <MarketHistory data={data} ruleKey={ruleKey} onCompany={onCompany} />}
    </div>
  )
}

function CompanyHistory({ data, title }: { data: CompanyAlertHistory; title: string }) {
  const [limit, setLimit] = useState(PAGE)
  const bySession = new Map<string, HistoryEvent[]>()
  for (const event of data.events) bySession.set(event.session_date, [...(bySession.get(event.session_date) ?? []), event])
  const labels = new Map(data.rules.map((r) => [r.key, r.label]))
  if (data.quotes.length < 2) return <p className="text-sm text-ink-3">Pas assez de cours sur cette période.</p>

  return (
    <>
      <Card title={title}>
        <Legend items={['hausse', 'baisse', 'neutre']} />
        <div
          role="img"
          aria-label={`Cours de clôture du ${date(data.quotes[0].date)} au ${date(data.quotes.at(-1)!.date)}, ${bySession.size} séance${bySession.size > 1 ? 's' : ''} avec alerte`}
        >
          <ResponsiveContainer width="100%" height={340}>
            <LineChart data={data.quotes} margin={{ top: 18, right: 14, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--chart-muted)" strokeOpacity={0.2} vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} minTickGap={40} tickFormatter={tick} />
              <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={58} domain={['auto', 'auto']} tickFormatter={(v: number) => fmt(v, 0)} />
              <Tooltip
                isAnimationActive={false}
                cursor={{ stroke: 'var(--chart-muted)' }}
                content={({ active, payload }) => {
                  const quote = payload?.[0]?.payload as { date: string; close: number } | undefined
                  if (!active || !quote) return null
                  return (
                    <div className="max-w-xs rounded-md border border-line bg-surface p-2.5 text-xs text-ink shadow-lg">
                      <div className="font-semibold">
                        {date(quote.date)} : {fmt(quote.close, 0)} FCFA
                      </div>
                      {bySession.get(quote.date)?.map((e) => (
                        <div key={e.id} className="mt-1 flex gap-1.5">
                          <span aria-hidden="true" style={{ color: COLOR[e.direction] }}>{DIRECTION[e.direction].mark}</span>
                          <span>{e.message}</span>
                        </div>
                      ))}
                    </div>
                  )
                }}
              />
              <Line
                dataKey="close"
                stroke="var(--chart-1)"
                strokeWidth={2}
                isAnimationActive={false}
                activeDot={{ r: 4 }}
                dot={({ cx, cy, payload }) => (
                  <AlertMarks key={payload.date} x={Number(cx)} y={Number(cy)} directions={new Set(bySession.get(payload.date)?.map((e) => e.direction))} />
                )}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title={`Alertes passées (${data.events.length})`}>
        {data.events.length === 0 ? (
          <p className="text-sm text-ink-3">Aucune alerte sur cette période.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-3">
              La dernière colonne donne la variation du cours {AFTER} séances après l’alerte, hors dividendes. Un tiret : elles ne sont pas encore passées.
            </p>
            <Table headers={['Séance', 'Alerte', 'Détail', `${AFTER} séances après`]}>
              {data.events.slice(0, limit).map((e) => {
                const after = changeAfter(data.quotes, e.session_date, AFTER)
                return (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-ink-3">{date(e.session_date)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${DIRECTION[e.direction].className}`}>
                        <span aria-hidden="true">{DIRECTION[e.direction].mark}</span> {labels.get(e.rule_key) ?? e.rule_key}
                      </span>
                    </td>
                    <td className="min-w-64 px-3 py-2">{e.message}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{after === null ? '—' : `${after > 0 ? '+' : ''}${fmt(after)} %`}</td>
                  </tr>
                )
              })}
            </Table>
            {limit < data.events.length && (
              <button type="button" onClick={() => setLimit(data.events.length)} className="mt-3 text-sm font-medium text-signal underline-offset-2 hover:underline">
                Voir les {data.events.length} alertes
              </button>
            )}
          </>
        )}
      </Card>
    </>
  )
}

/** Hausse au-dessus du cours, baisse en dessous, volume sur la ligne : la forme et la place se lisent sans la couleur. */
function AlertMarks({ x, y, directions }: { x: number; y: number; directions: Set<AlertDirection> }) {
  const ring = { stroke: 'var(--surface)', strokeWidth: 1 }
  return (
    <g pointerEvents="none">
      {directions.has('neutre') && <circle cx={x} cy={y} r={4} fill={COLOR.neutre} {...ring} />}
      {directions.has('hausse') && <path d={`M${x - 5},${y - 7}h10l-5,-9z`} fill={COLOR.hausse} {...ring} />}
      {directions.has('baisse') && <path d={`M${x - 5},${y + 7}h10l-5,9z`} fill={COLOR.baisse} {...ring} />}
    </g>
  )
}

function MarketHistory({ data, ruleKey, onCompany }: { data: MarketAlertHistory; ruleKey: string; onCompany: (companyId: string) => void }) {
  const volumeOnly = data.rules.find((r) => r.key === ruleKey)?.direction === 'neutre'
  const shown: AlertDirection[] = volumeOnly ? ['neutre'] : ['hausse', 'baisse']
  // Les baisses descendent sous zéro : même échelle que les hausses.
  const bars = data.sessions.map((s) => ({ ...s, down: -s.baisse }))
  return (
    <>
      <Card title="Nombre d’alertes par séance">
        <Legend items={shown} />
        <div role="img" aria-label={`Nombre d’alertes par séance sur ${data.dates.length} séances`}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={bars} stackOffset="sign" margin={{ top: 5, right: 8, bottom: 0, left: 0 }} barCategoryGap="15%">
              <CartesianGrid stroke="var(--chart-muted)" strokeOpacity={0.2} vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} minTickGap={40} tickFormatter={tick} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={32} tickFormatter={(v: number) => String(Math.abs(v))} />
              <Tooltip
                isAnimationActive={false}
                cursor={{ fill: 'var(--chart-muted)', fillOpacity: 0.12 }}
                content={({ active, payload }) => {
                  const s = payload?.[0]?.payload as MarketAlertHistory['sessions'][number] | undefined
                  if (!active || !s) return null
                  return (
                    <div className="rounded-md border border-line bg-surface p-2.5 text-xs text-ink shadow-lg">
                      <div className="mb-1 font-semibold">{date(s.date)}</div>
                      <div>Hausse : {s.hausse}</div>
                      <div>Baisse : {s.baisse}</div>
                      <div>Volume : {s.neutre}</div>
                    </div>
                  )
                }}
              />
              <ReferenceLine y={0} stroke="var(--chart-muted)" />
              {volumeOnly ? (
                <Bar dataKey="neutre" fill={COLOR.neutre} maxBarSize={24} isAnimationActive={false} />
              ) : (
                <>
                  <Bar dataKey="hausse" stackId="a" fill={COLOR.hausse} maxBarSize={24} isAnimationActive={false} />
                  <Bar dataKey="down" stackId="a" fill={COLOR.baisse} maxBarSize={24} isAnimationActive={false} />
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
        {!volumeOnly && <p className="mt-1 text-xs text-ink-3">Les volumes anormaux ne sont pas tracés ; survole une barre pour les voir.</p>}
      </Card>

      <Card title="Alertes par société">
        <p className="mb-3 text-sm text-ink-3">Clique sur une société pour voir son cours et ses alertes.</p>
        <Table headers={['Société', 'Hausse', 'Baisse', 'Volume', 'Total']}>
          {data.companies.map((c) => (
            <tr key={c.company_id}>
              <td className="px-3 py-2">
                <button type="button" title={c.name} onClick={() => onCompany(String(c.company_id))} className="font-semibold text-ink underline-offset-2 hover:underline">
                  {c.symbol}
                </button>
                <span className="ml-2 hidden text-ink-3 sm:inline">{c.name}</span>
              </td>
              <td className="px-3 py-2 tabular-nums">{c.hausse}</td>
              <td className="px-3 py-2 tabular-nums">{c.baisse}</td>
              <td className="px-3 py-2 tabular-nums">{c.neutre}</td>
              <td className="px-3 py-2 font-semibold tabular-nums">{c.hausse + c.baisse + c.neutre}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  )
}

const LEGEND: Record<AlertDirection, string> = { hausse: 'Alerte de hausse', baisse: 'Alerte de baisse', neutre: 'Volume anormal' }

function Legend({ items }: { items: AlertDirection[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((direction) => (
        <li key={direction} className="flex items-center gap-1.5">
          <span aria-hidden="true" style={{ color: COLOR[direction] }}>{DIRECTION[direction].mark}</span>
          {LEGEND[direction]}
        </li>
      ))}
    </ul>
  )
}
