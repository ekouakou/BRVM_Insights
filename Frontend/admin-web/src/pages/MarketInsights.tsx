import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt, fmtCompact } from '../lib/format'
import { compareNullable, type SortDir } from '../lib/sort'
import type { HistoryPosition, LimitStreak, LimitStreaks, LiquidityExit, ValuationHistory, ValuationOverview } from '../lib/types'
import { liquidityBadgeClass, pct } from '../components/company/dashboardFormat'
import { NumberField } from '../components/NumberField'
import { QueryState } from '../components/QueryState'
import { TheoreticalValueTable } from '../components/TheoreticalValueTable'
import { Card, InfoPanel, SearchableSelect, SortableTh, StatTile, Tabs } from '../components/ui'

const TABS = [
  { id: 'valorisation', label: 'Valorisation' },
  { id: 'valeur', label: 'Valeur théorique' },
  { id: 'limites', label: 'Séances à ±7,5 %' },
  { id: 'liquidite', label: 'Liquidité en FCFA' },
]

/** Analyses propres à la BRVM : valorisation dans le temps, limite quotidienne de variation, temps de revente. */
export function MarketInsights() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const active = TABS.some((t) => t.id === requested) ? requested! : TABS[0].id

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Analyses BRVM</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Chaque titre est-il cher par rapport à son passé, bloqué à sa limite du jour, facile à revendre ?
        </p>
      </div>
      <Tabs tabs={TABS} active={active} onChange={(id) => setSearchParams({ tab: id }, { replace: true })} />
      {active === 'valorisation' && <ValuationTab />}
      {active === 'valeur' && <TheoreticalValueTable />}
      {active === 'limites' && <LimitTab />}
      {active === 'liquidite' && <LiquidityTab />}
    </div>
  )
}

function useSort<K extends string>(initial: K, initialDir: SortDir = 'desc') {
  const [sort, setSort] = useState<{ key: K; dir: SortDir }>({ key: initial, dir: initialDir })
  const header = (key: K) => ({
    active: sort.key === key,
    dir: sort.dir,
    onClick: () => setSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' })),
  })
  return { sort, header }
}

/** Position dans l'historique : la barre et le chiffre disent la même chose, sans dépendre de la couleur. */
function Position({ position }: { position: HistoryPosition | null }) {
  if (!position) return <span className="text-gray-400 dark:text-gray-500">—</span>
  return (
    <span
      className="inline-flex items-center gap-2"
      title={`Médiane ${fmt(position.median)} · de ${fmt(position.min)} à ${fmt(position.max)} sur ${position.sessions} séances`}
    >
      <span className="relative h-1.5 w-16 rounded-full bg-gray-200 dark:bg-gray-700">
        <span
          className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gray-900 dark:bg-gray-100"
          style={{ left: `${position.percentile}%` }}
        />
      </span>
      <span className="w-10 text-right tabular-nums">{position.percentile}%</span>
    </span>
  )
}

function ValuationTab() {
  const [companyId, setCompanyId] = useState<number | null>(null)
  const { sort, header } = useSort<'symbol' | 'sector' | 'per' | 'per_position' | 'per_vs_sector' | 'yield' | 'yield_position'>('per_position', 'asc')
  const overview = useQuery({
    queryKey: ['valuation-overview'],
    queryFn: () => callApi<ValuationOverview>('api_market_insights.php', 'valuation_overview', {}),
  })
  const rows = useMemo(() => {
    const value = (r: ValuationOverview['rows'][number]) => {
      switch (sort.key) {
        case 'symbol': return r.symbol
        case 'sector': return r.sector
        case 'per': return r.per
        case 'per_position': return r.per_history?.percentile
        case 'per_vs_sector': return r.per_vs_sector_percent
        case 'yield': return r.yield_percent
        case 'yield_position': return r.yield_history?.percentile
      }
    }
    return [...(overview.data?.rows ?? [])].sort((a, b) => compareNullable(value(a), value(b), sort.dir))
  }, [overview.data, sort])
  const selected = companyId ?? rows[0]?.company_id ?? null

  return (
    <>
      <InfoPanel>
        <p>
          Le <strong>PER</strong> dit combien d'années de bénéfices tu paies ; le <strong>rendement net</strong>, ce que
          rapporte le dernier dividende au cours actuel. Les deux viennent du bulletin officiel de la BRVM.
        </p>
        <p>
          <strong>Position dans le passé.</strong> 10 % veut dire que la valeur n'a été plus basse que pendant 10 % des
          séances. Un PER à 10 % est donc bas pour ce titre, un rendement à 90 % est élevé pour ce titre.
        </p>
        <p>
          <strong>Rendement.</strong> Seul un dividende de moins de 15 mois est compté. Un rendement très élevé vient
          souvent d'un dividende exceptionnel, qui ne se répétera pas.
        </p>
        <p>
          Un PER bas n'est pas forcément une bonne affaire : le marché peut attendre une baisse des bénéfices, et le PER
          officiel repose sur le dernier exercice publié. Le secteur est résumé par sa médiane (3 titres au moins).
        </p>
      </InfoPanel>
      <QueryState query={overview} loadingLabel="Chargement des valorisations…" />
      {overview.data && rows.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucun bulletin officiel importé : les PER et rendements ne sont pas encore disponibles.</p>
      )}
      {rows.length > 0 && (
        <>
          <Card title={`PER et rendement face au passé (du ${overview.data!.first_date} au ${overview.data!.last_date})`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                    <SortableTh label="Titre" align="left" {...header('symbol')} />
                    <SortableTh label="Secteur" align="left" {...header('sector')} />
                    <SortableTh label="PER" {...header('per')} />
                    <SortableTh label="PER vs passé" help="Part des séances où le PER de ce titre était plus bas." {...header('per_position')} />
                    <SortableTh label="PER vs secteur" help="Écart avec le PER médian du secteur. Négatif : moins cher que ses pairs." {...header('per_vs_sector')} />
                    <SortableTh label="Rendement net" {...header('yield')} />
                    <SortableTh label="Rendement vs passé" help="Part des séances où le rendement de ce titre était plus bas." {...header('yield_position')} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.company_id} className={`border-t border-gray-100 dark:border-gray-800 ${r.company_id === selected ? 'bg-gray-50 dark:bg-gray-900' : ''}`}>
                      <td className="py-2 pr-3">
                        <button type="button" onClick={() => setCompanyId(r.company_id)} className="text-left hover:underline" title="Voir l'évolution">
                          <span className="font-medium">{r.symbol}</span> <span className="text-gray-500 dark:text-gray-400">{r.name}</span>
                        </button>
                      </td>
                      <td className="py-2 pr-3 text-gray-500 dark:text-gray-400">{r.sector ?? '—'}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmt(r.per)}</td>
                      <td className="py-2 pr-3 text-right"><Position position={r.per_history} /></td>
                      <td className="py-2 pr-3 text-right tabular-nums">{pct(r.per_vs_sector_percent, 0)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{r.yield_percent !== null ? `${fmt(r.yield_percent)}%` : '—'}</td>
                      <td className="py-2 text-right"><Position position={r.yield_history} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <label className="w-80 max-w-full">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Évolution d'un titre</span>
            <SearchableSelect
              value={selected !== null ? String(selected) : ''}
              onChange={(v) => setCompanyId(v ? Number(v) : null)}
              isClearable={false}
              options={[...rows].sort((a, b) => a.symbol.localeCompare(b.symbol)).map((r) => ({ value: String(r.company_id), label: `${r.symbol} — ${r.name}` }))}
            />
          </label>
          {selected !== null && <ValuationHistoryCharts companyId={selected} />}
        </>
      )}
    </>
  )
}

function ValuationHistoryCharts({ companyId }: { companyId: number }) {
  const history = useQuery({
    queryKey: ['valuation-history', companyId],
    queryFn: () => callApi<ValuationHistory>('api_market_insights.php', 'valuation_history', { company_id: companyId }),
  })
  const data = history.data
  return (
    <>
      <QueryState query={history} loadingLabel="Chargement de l'historique…" />
      {data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <HistoryChart title={`${data.symbol} — PER`} data={data} own="per" sector="sector_per" />
          <HistoryChart title={`${data.symbol} — rendement net (%)`} data={data} own="yield_percent" sector="sector_yield_percent" suffix="%" />
        </div>
      )}
    </>
  )
}

function HistoryChart({ title, data, own, sector, suffix = '' }: {
  title: string
  data: ValuationHistory
  own: 'per' | 'yield_percent'
  sector: 'sector_per' | 'sector_yield_percent'
  suffix?: string
}) {
  if (!data.series.some((p) => p[own] !== null)) {
    return <Card title={title}><p className="text-sm text-gray-500 dark:text-gray-400">Non publié dans les bulletins pour ce titre.</p></Card>
  }
  return (
    <Card title={title}>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data.series}>
          <CartesianGrid vertical={false} className="stroke-gray-200 dark:stroke-gray-800" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={40} />
          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={50} />
          <Tooltip formatter={(value, name) => [`${fmt(Number(value))}${suffix}`, name]} />
          <Legend />
          <Line type="linear" dataKey={own} name={data.symbol} stroke="var(--chart-1)" dot={false} strokeWidth={2} />
          <Line type="linear" dataKey={sector} name={`Médiane ${data.sector ?? 'secteur'}`} stroke="var(--chart-muted)" strokeDasharray="4 2" dot={false} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </Card>
  )
}

const DIRECTION_LABELS = { up: '▲ Hausse', down: '▼ Baisse' }

function LimitTab() {
  const [sessions, setSessions] = useState(250)
  const query = useQuery({
    queryKey: ['limit-streaks', sessions],
    queryFn: () => callApi<LimitStreaks>('api_market_insights.php', 'limit_streaks', { sessions }),
  })
  const data = query.data
  const active = data?.streaks.filter((s) => s.active) ?? []
  const past = data?.streaks.filter((s) => !s.active) ?? []

  return (
    <>
      <InfoPanel>
        <p>
          À la BRVM, un cours ne peut pas varier de plus de <strong>7,5 %</strong> par séance. Quand il touche cette
          limite, des ordres restent sans contrepartie : la vraie variation est repoussée aux séances suivantes. Les
          cours étant arrondis au pas de cotation, une séance est comptée à partir de 7 %.
        </p>
        <p>
          <strong>Volume.</strong> 2× veut dire deux fois le volume moyen récent du titre. Une hausse à la limite sur un
          volume infime (0,1×) tient à quelques ordres et se retourne facilement.
        </p>
        <p>
          <strong>Séance d'après.</strong> Moyenne de ce qui a suivi les suites terminées. C'est un constat sur le passé,
          pas une prévision.
        </p>
      </InfoPanel>
      <Card>
        <NumberField label="Nombre de séances étudiées" value={sessions} onChange={setSessions} min={20} max={600} step={1} className="block w-56" />
      </Card>
      <QueryState query={query} loadingLabel="Recherche des séances à la limite…" />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {(['up', 'down'] as const).flatMap((d) => [
              <StatTile key={`${d}-avg`} label={`Séance d'après une ${d === 'up' ? 'hausse' : 'baisse'}`} value={pct(data.summary[d].average_next_percent)} tooltip={`Moyenne sur ${data.summary[d].count} suites terminées`} />,
              <StatTile key={`${d}-pos`} label={`Finie en hausse après une ${d === 'up' ? 'hausse' : 'baisse'}`} value={data.summary[d].positive_next_percent !== null ? `${data.summary[d].positive_next_percent}%` : '—'} tooltip={`Sur ${data.summary[d].count} suites terminées`} />,
            ])}
          </div>
          <Card title={`En cours à la dernière séance (${data.last_session ?? '—'})`}>
            {active.length === 0
              ? <p className="text-sm text-gray-500 dark:text-gray-400">Aucun titre à sa limite.</p>
              : <StreakTable streaks={active} />}
          </Card>
          <Card title={`Suites terminées (${past.length})`}>
            {past.length === 0
              ? <p className="text-sm text-gray-500 dark:text-gray-400">Aucune sur la période.</p>
              : <StreakTable streaks={past} showNext />}
          </Card>
        </>
      )}
    </>
  )
}

function StreakTable({ streaks, showNext = false }: { streaks: LimitStreak[]; showNext?: boolean }) {
  const { sort, header } = useSort<'symbol' | 'direction' | 'end_date' | 'sessions' | 'cumulative_percent' | 'volume_ratio' | 'next_session_percent'>('end_date')
  const rows = [...streaks].sort((a, b) => compareNullable(a[sort.key], b[sort.key], sort.dir))
  return (
    <div className="max-h-[32rem] overflow-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
            <SortableTh label="Titre" align="left" {...header('symbol')} />
            <SortableTh label="Sens" align="left" {...header('direction')} />
            <SortableTh label="Dates" align="left" {...header('end_date')} />
            <SortableTh label="Séances" {...header('sessions')} />
            <SortableTh label="Cumul" {...header('cumulative_percent')} />
            <SortableTh label="Volume vs habitude" {...header('volume_ratio')} />
            {showNext && <SortableTh label="Séance d'après" {...header('next_session_percent')} />}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={`${s.company_id}-${s.start_date}`} className="border-t border-gray-100 dark:border-gray-800">
              <td className="py-2 pr-3"><span className="font-medium">{s.symbol}</span> <span className="text-gray-500 dark:text-gray-400">{s.name}</span></td>
              <td className={`whitespace-nowrap py-2 pr-3 ${s.direction === 'up' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{DIRECTION_LABELS[s.direction]}</td>
              <td className="whitespace-nowrap py-2 pr-3">{s.start_date === s.end_date ? s.end_date : `${s.start_date} → ${s.end_date}`}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{s.sessions}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{pct(s.cumulative_percent)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{s.volume_ratio !== null ? `${fmt(s.volume_ratio, 1)}×` : '—'}</td>
              {showNext && <td className="py-2 text-right tabular-nums">{pct(s.next_session_percent)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function LiquidityTab() {
  const [amount, setAmount] = useState(1_000_000)
  const [participation, setParticipation] = useState(20)
  const { sort, header } = useSort<'symbol' | 'median_turnover' | 'avg_turnover' | 'zero_volume_days' | 'days_to_exit'>('median_turnover')
  const query = useQuery({
    queryKey: ['liquidity-exit', amount, participation],
    queryFn: () => callApi<LiquidityExit>('api_market_insights.php', 'liquidity_exit', { amount, participation_percent: participation }),
  })
  const rows = [...(query.data?.rows ?? [])].sort((a, b) => compareNullable(a[sort.key], b[sort.key], sort.dir))

  return (
    <>
      <InfoPanel>
        <p>
          <strong>Séances pour revendre.</strong> Temps nécessaire pour vendre le montant indiqué en n'absorbant qu'une
          part des échanges d'une séance ordinaire. Vendre plus vite ferait baisser le cours.
        </p>
        <p>
          La séance ordinaire est la <strong>médiane</strong> des montants échangés : une seule grosse transaction gonfle
          la moyenne, pas la médiane. « Illiquide » : moins de 500 000 FCFA par séance, ou plus de 30 % de séances sans
          aucun échange. « Faible » : moins de 5 millions. « Moyenne » : moins de 30 millions.
        </p>
      </InfoPanel>
      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <NumberField label="Montant à revendre (FCFA)" value={amount} onChange={setAmount} min={1} className="w-52" />
          <NumberField label="Part des échanges du jour (%)" value={participation} onChange={setParticipation} min={1} max={100} className="w-52" />
        </div>
      </Card>
      <QueryState query={query} loadingLabel="Calcul de la liquidité…" />
      {rows.length > 0 && (
        <Card title="Temps de revente par titre">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <SortableTh label="Titre" align="left" {...header('symbol')} />
                  <th className="pb-2 pr-3">Liquidité</th>
                  <SortableTh label="Échanges médians" help="FCFA échangés lors d'une séance ordinaire." {...header('median_turnover')} />
                  <SortableTh label="Échanges moyens" help="Moyenne, tirée vers le haut par les grosses transactions isolées." {...header('avg_turnover')} />
                  <SortableTh label="Séances sans échange" {...header('zero_volume_days')} />
                  <SortableTh label="Séances pour revendre" {...header('days_to_exit')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.company_id} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="py-2 pr-3"><span className="font-medium">{r.symbol}</span> <span className="text-gray-500 dark:text-gray-400">{r.name}</span></td>
                    <td className="py-2 pr-3"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${liquidityBadgeClass(r.liquidity)}`}>{r.liquidity}</span></td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtCompact(r.median_turnover)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtCompact(r.avg_turnover)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{r.zero_volume_days} / {r.sessions}</td>
                    <td className="py-2 text-right font-medium tabular-nums">{r.days_to_exit ?? 'Échanges trop rares'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  )
}
