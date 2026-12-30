import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import {
  fanSeries,
  featureTexts,
  HORIZONS,
  rangeWidth,
  shortReason,
  shownTrend,
  signedPercent,
  VERDICTS,
  type ForecastCompany,
  type ForecastDetail,
  type ForecastDirection,
  type ForecastOverview,
  type HorizonCode,
} from '../lib/forecasts'
import type { FactorExposure, ValuationOverview } from '../lib/types'
import { QueryState } from '../components/QueryState'
import { Card, InfoPanel, Input, Modal, Select } from '../components/ui'

type Sort = 'symbol' | 'range' | 'up' | 'reliability'
const frenchDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const price = (value: number) => fmt(value, value >= 100 ? 0 : 2)

const TREND_CLASS: Record<ForecastDirection, string> = {
  hausse: 'text-emerald-700 dark:text-emerald-400',
  baisse: 'text-red-700 dark:text-red-400',
  neutre: 'text-ink-2',
}
const TREND_MARK: Record<ForecastDirection, string> = { hausse: '▲', baisse: '▼', neutre: '=' }

function VerdictBadge({ company, horizon }: { company: ForecastCompany; horizon: HorizonCode }) {
  const backtest = company.horizons[horizon]?.backtest
  if (!backtest) return <span>—</span>
  const verdict = VERDICTS[backtest.verdict]
  return (
    <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${verdict.className}`} title={verdict.help}>
      {verdict.label}
      {backtest.hit_rate !== null && backtest.verdict !== 'insuffisant' && ` · ${fmt(backtest.hit_rate, 0)} %`}
    </span>
  )
}

function Detail({ companyId, horizon, onClose }: { companyId: number; horizon: HorizonCode; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['forecast-detail', companyId], queryFn: () => callApi<ForecastDetail>('api_forecasts.php', 'detail', { company_id: companyId }), staleTime: 300_000 })
  const valuation = useQuery({ queryKey: ['valuation-overview'], queryFn: () => callApi<ValuationOverview>('api_market_insights.php', 'valuation_overview', {}), meta: { silentError: true } })
  const factors = useQuery({ queryKey: ['market-factors-overview'], queryFn: () => callApi<{ exposures: FactorExposure[] }>('api_market_factors.php', 'overview', {}), meta: { silentError: true } })
  const data = detail.data
  const company = data?.company
  const entry = company?.horizons[horizon]
  const forecast = entry?.forecast
  const points = useMemo(() => (data ? fanSeries(data) : []), [data])
  const horizonLabel = HORIZONS.find((h) => h.code === horizon)!

  // Ce que l'application sait d'autre sur la société : affiché à côté, sans entrer dans le calcul.
  const context: string[] = []
  const row = valuation.data?.rows?.find((r) => r.company_id === companyId)
  if (row?.per != null && row.per_history) context.push(`PER de ${fmt(row.per, 1)} : plus bas que ${fmt(100 - row.per_history.percentile, 0)} % de son propre historique${row.sector_per != null ? `, pour ${fmt(row.sector_per, 1)} dans son secteur` : ''}.`)
  if (row?.yield_percent != null) context.push(`Rendement du dividende : ${fmt(row.yield_percent, 1)} %.`)
  for (const exposure of factors.data?.exposures?.filter((e) => e.company_id === companyId) ?? []) {
    if (exposure.pressure === 'favorable' || exposure.pressure === 'defavorable') context.push(`${exposure.factor_name} : ${exposure.pressure === 'favorable' ? 'vent porteur' : 'vent contraire'} sur trois mois.`)
  }
  if (company?.illiquid) context.push(`Peu échangée : aucune transaction dans ${fmt(company.idle_percent ?? 0, 0)} % des 60 dernières séances. Le cours peut rester figé, puis sauter.`)

  return (
    <Modal title={company ? `${company.symbol} — ${company.name}` : 'Prévision'} onClose={onClose}>
      <QueryState query={detail} title="Prévision" />
      {company?.missing && <p className="text-sm text-ink-2">{company.missing}.</p>}
      {company && data && !company.missing && (
        <div className="flex flex-col gap-5">
          {forecast && entry && (
            <section aria-label="Prévision" className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border border-line p-3">
                <p className="text-xs text-ink-3">Fourchette probable {horizonLabel.long}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {price(forecast.low)} à {price(forecast.high)}
                </p>
                <p className="text-xs text-ink-2">
                  {signedPercent(forecast.low_percent)} à {signedPercent(forecast.high_percent)} · cours central {price(forecast.mid)}
                </p>
              </div>
              <div className="rounded-md border border-line p-3">
                <p className="text-xs text-ink-3">Dans {forecast.cases} cas {forecast.similar ? 'semblables' : 'passés (trop peu de cas semblables)'}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {fmt(forecast.up_percent, 0)} % de hausses · {fmt(forecast.down_percent, 0)} % de baisses
                </p>
                <p className={`text-xs ${TREND_CLASS[shownTrend(entry).direction]}`}>{shownTrend(entry).text}</p>
              </div>
              <div className="rounded-md border border-line p-3">
                <p className="text-xs text-ink-3">Fiabilité mesurée sur le passé</p>
                <p className="mt-1">
                  <VerdictBadge company={company} horizon={horizon} />
                </p>
                <p className="mt-1 text-xs text-ink-2">
                  {entry.backtest.calls > 0 && entry.backtest.hit_rate !== null
                    ? `Sens juste ${fmt(entry.backtest.hit_rate, 0)} % du temps sur ${entry.backtest.calls} annonces (sens habituel : ${fmt(entry.backtest.naive_rate ?? 0, 0)} %).`
                    : 'Aucune annonce de hausse ou de baisse dans le passé.'}{' '}
                  {entry.backtest.coverage !== null && `Cours dans la fourchette ${fmt(entry.backtest.coverage, 0)} % du temps.`}
                </p>
              </div>
            </section>
          )}

          <section aria-label="Cours et fourchettes">
            <h3 className="text-sm font-semibold">Cours récent et fourchettes à 1 semaine, 1 mois et 3 mois</h3>
            <div className="mt-2 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--chart-muted)" strokeOpacity={0.25} vertical={false} />
                  <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(t: number) => new Date(t).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })} tick={{ fontSize: 11 }} />
                  <YAxis domain={['auto', 'auto']} tickFormatter={(v: number) => fmt(v, 0)} tick={{ fontSize: 11 }} width={64} />
                  <Tooltip
                    labelFormatter={(t) => new Date(Number(t)).toLocaleDateString('fr-FR')}
                    formatter={(value, name) => [Array.isArray(value) ? `${price(Number(value[0]))} à ${price(Number(value[1]))}` : price(Number(value)), String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area dataKey="range" name="Fourchette probable" stroke="none" fill="var(--chart-2)" fillOpacity={0.18} connectNulls isAnimationActive={false} />
                  <Line dataKey="close" name="Cours de clôture" stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="mid" name="Cours central" stroke="var(--chart-2)" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <table className="mt-3 w-full text-right text-sm">
              <caption className="sr-only">Les trois fourchettes en chiffres</caption>
              <thead>
                <tr className="border-b border-line text-xs text-ink-3">
                  <th className="py-1.5 text-left font-medium">Horizon</th>
                  <th className="px-2 py-1.5 font-medium">Bas</th>
                  <th className="px-2 py-1.5 font-medium">Central</th>
                  <th className="px-2 py-1.5 font-medium">Haut</th>
                  <th className="px-2 py-1.5 font-medium">Hausses</th>
                  <th className="py-1.5 font-medium">Fiabilité du sens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {HORIZONS.map((h) => {
                  const f = company.horizons[h.code]?.forecast
                  return (
                    <tr key={h.code} className={h.code === horizon ? 'font-semibold' : ''}>
                      <td className="py-1.5 text-left">{h.label}</td>
                      <td className="px-2 py-1.5 tabular-nums">{f ? price(f.low) : '—'}</td>
                      <td className="px-2 py-1.5 tabular-nums">{f ? price(f.mid) : '—'}</td>
                      <td className="px-2 py-1.5 tabular-nums">{f ? price(f.high) : '—'}</td>
                      <td className="px-2 py-1.5 tabular-nums">{f ? `${fmt(f.up_percent, 0)} %` : '—'}</td>
                      <td className="py-1.5">
                        <VerdictBadge company={company} horizon={h.code} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>

          <section aria-label="Repères" className="grid gap-4 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Ce qui entre dans le calcul</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                {featureTexts(company.features).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-ink-3">
                Historique utilisé : {company.sessions} séances depuis le {company.history_start ? frenchDate(company.history_start) : '—'}.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold">À savoir aussi (hors calcul)</h3>
              {context.length === 0 ? (
                <p className="mt-1 text-sm text-ink-2">Rien de particulier dans la valorisation ni les facteurs de marché.</p>
              ) : (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                  {context.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
              <Link to={`/company?symbol=${company.symbol}&tab=etude`} className="mt-2 inline-block text-sm font-medium text-signal underline-offset-2 hover:underline">
                Voir l’étude de {company.symbol}
              </Link>
            </div>
          </section>

          {entry?.past && entry.past.length > 0 && (
            <section aria-label="Prévisions passées">
              <h3 className="text-sm font-semibold">
                Les {entry.past.length} dernières prévisions à {horizonLabel.label}, face à ce qui s’est passé
              </h3>
              <div className="mt-2 max-h-72 overflow-auto">
                <table className="w-full text-right text-[13px]">
                  <thead className="sticky top-0 bg-surface">
                    <tr className="border-b border-line text-xs text-ink-3">
                      <th className="py-1.5 text-left font-medium">Prévue le</th>
                      <th className="px-2 py-1.5 font-medium">Cours</th>
                      <th className="px-2 py-1.5 text-left font-medium">Sens annoncé</th>
                      <th className="px-2 py-1.5 font-medium">Fourchette</th>
                      <th className="px-2 py-1.5 font-medium">Cours atteint</th>
                      <th className="px-2 py-1.5 text-left font-medium">Sens</th>
                      <th className="py-1.5 text-left font-medium">Fourchette</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[...entry.past].reverse().map((p) => (
                      <tr key={p.date}>
                        <td className="py-1.5 text-left">{frenchDate(p.date)}</td>
                        <td className="px-2 py-1.5 tabular-nums">{price(p.close)}</td>
                        <td className="px-2 py-1.5 text-left">{p.direction === 'neutre' ? 'Aucun' : p.direction === 'hausse' ? 'Hausse' : 'Baisse'}</td>
                        <td className="px-2 py-1.5 tabular-nums">
                          {price(p.low)} à {price(p.high)}
                        </td>
                        <td className="px-2 py-1.5 tabular-nums">
                          {price(p.actual)} ({signedPercent(p.actual_percent)})
                        </td>
                        <td className="px-2 py-1.5 text-left">{p.hit === null ? '—' : p.hit ? '✓ Juste' : '✗ Faux'}</td>
                        <td className="py-1.5 text-left">{p.inside ? '✓ Dedans' : '✗ Dehors'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}

/** Prévisions de cours : fourchette probable de chaque société, sens quand il est fiable, et fiabilité mesurée sur le passé. */
export function Forecasts() {
  const overview = useQuery({ queryKey: ['forecast-overview'], queryFn: () => callApi<ForecastOverview>('api_forecasts.php', 'overview', {}), staleTime: 300_000 })
  const [horizon, setHorizon] = useState<HorizonCode>('1m')
  const [sort, setSort] = useState<Sort>('symbol')
  const [search, setSearch] = useState('')
  const [reliableOnly, setReliableOnly] = useState(false)
  const [opened, setOpened] = useState<number | null>(null)
  const data = overview.data
  const method = data?.method

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const list = (data?.companies ?? []).filter((c) => {
      if (needle && !c.symbol.toLowerCase().includes(needle) && !c.name.toLowerCase().includes(needle)) return false
      if (reliableOnly) {
        const trend = shownTrend(c.horizons[horizon])
        return trend.reliable && trend.direction !== 'neutre'
      }
      return true
    })
    const key = (c: ForecastCompany): number => {
      const entry = c.horizons[horizon]
      if (!entry?.forecast) return -Infinity
      if (sort === 'range') return rangeWidth(entry.forecast)
      if (sort === 'up') return entry.forecast.up_percent
      return entry.backtest.verdict === 'insuffisant' ? -1 : (entry.backtest.hit_rate ?? -1)
    }
    return sort === 'symbol' ? list : [...list].sort((a, b) => key(b) - key(a))
  }, [data, search, reliableOnly, horizon, sort])

  const summary = useMemo(() => {
    const entries = (data?.companies ?? []).flatMap((c) => (c.horizons[horizon]?.forecast ? [c.horizons[horizon]!] : []))
    const judged = entries.filter((e) => e.backtest.verdict !== 'insuffisant')
    const coverage = entries.flatMap((e) => (e.backtest.coverage === null ? [] : [e.backtest.coverage]))
    return {
      companies: entries.length,
      useful: judged.filter((e) => e.backtest.verdict === 'utile').length,
      average: judged.filter((e) => e.backtest.verdict === 'moyenne').length,
      weak: judged.filter((e) => e.backtest.verdict === 'faible').length,
      coverage: coverage.length > 0 ? coverage.reduce((a, b) => a + b, 0) / coverage.length : null,
    }
  }, [data, horizon])

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Prévisions de cours</h2>
        <p className="mt-1 text-sm text-ink-2">
          Pour chaque société : la fourchette où le cours a le plus de chances de se trouver à l’horizon choisi, et le sens probable quand il a fait ses preuves.
          {data?.session_date && ` Calculé sur les cours jusqu’au ${frenchDate(data.session_date)}.`}
        </p>
      </div>

      <InfoPanel>
        <p>
          <strong>La fourchette</strong> vient de l’agitation récente du cours. Elle est réglée pour contenir le cours {method ? fmt(method.range_coverage_percent, 0) : 60} % du temps :
          une fois sur trois environ, le cours en sort. Plus elle est large, plus le titre est risqué sur la durée choisie.
        </p>
        <p>
          <strong>Le sens</strong> (hausse ou baisse) vient des « cas semblables » : les séances passées de la même société où le cours avait la même place face à sa moyenne, le même
          élan et le même RSI. Il n’est annoncé que si au moins {method ? fmt(method.call_share_percent, 0) : 55} % de ces cas sont allés dans le même sens.
        </p>
        <p>
          <strong>La fiabilité</strong> est mesurée, pas supposée : la méthode est rejouée sur chaque séance passée avec les seules données connues ce jour-là, puis comparée à ce qui
          s’est produit. Le pourcentage est la part des annonces de sens qui se sont réalisées. « Faible » veut dire que l’annonce ne vaut pas mieux qu’un pile ou face : le sens
          n’est alors pas affiché.
        </p>
        <p>
          Les nouvelles imprévues (résultats, sanctions, décisions publiques) ne sont pas prévisibles. Ces chiffres aident à anticiper l’ampleur d’un mouvement ; ce n’est pas un
          conseil d’achat ou de vente.
        </p>
      </InfoPanel>

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div role="group" aria-label="Choisir un horizon" className="flex gap-2">
            {HORIZONS.map((h) => (
              <button
                key={h.code}
                type="button"
                aria-pressed={horizon === h.code}
                onClick={() => setHorizon(h.code)}
                className={`rounded-md border px-3 py-1.5 text-sm ${horizon === h.code ? 'border-gray-900 font-semibold dark:border-gray-100' : 'border-line text-ink-2 hover:bg-surface-2'}`}
              >
                {h.label}
              </button>
            ))}
          </div>
          <label className="w-48">
            <span className="mb-1 block text-xs font-medium text-ink-2">Société</span>
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Symbole ou nom" />
          </label>
          <label className="w-56">
            <span className="mb-1 block text-xs font-medium text-ink-2">Trier par</span>
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="symbol">Symbole</option>
              <option value="range">Fourchette la plus large</option>
              <option value="up">Part de hausses la plus forte</option>
              <option value="reliability">Fiabilité du sens</option>
            </Select>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" checked={reliableOnly} onChange={(e) => setReliableOnly(e.target.checked)} />
            Seulement les sens fiables
          </label>
        </div>

        {data && (
          <p className="mt-3 text-sm text-ink-2" role="status">
            À {HORIZONS.find((h) => h.code === horizon)!.label}, sur {summary.companies} sociétés : sens du cours fiable pour {summary.useful}, sans avantage sur le sens habituel pour{' '}
            {summary.average}, non fiable pour {summary.weak}.
            {summary.coverage !== null && ` En moyenne, le cours a fini dans la fourchette ${fmt(summary.coverage, 0)} % du temps.`}
          </p>
        )}

        <div className="mt-3">
          <QueryState query={overview} title="Prévisions" loadingLabel="Calcul des prévisions sur tout l’historique…" />
        </div>
        {data && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-right text-sm" aria-label="Prévisions par société">
              <thead>
                <tr className="border-b border-line text-xs text-ink-3">
                  <th className="py-2 pr-3 text-left font-medium">Société</th>
                  <th className="px-2 py-2 font-medium">Cours</th>
                  <th className="px-2 py-2 text-left font-medium">Sens probable</th>
                  <th className="px-2 py-2 font-medium">Fourchette probable</th>
                  <th className="px-2 py-2 font-medium">Ampleur</th>
                  <th className="px-2 py-2 font-medium">Hausses</th>
                  <th className="px-2 py-2 text-left font-medium">Fiabilité du sens</th>
                  <th className="py-2 pl-2 text-left font-medium">Repères du cours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => {
                  const entry = c.horizons[horizon]
                  const forecast = entry?.forecast
                  const trend = shownTrend(entry)
                  return (
                    <tr key={c.company_id}>
                      <td className="py-2 pr-3 text-left">
                        <button type="button" onClick={() => setOpened(c.company_id)} className="font-semibold text-signal underline-offset-2 hover:underline" title={`Détail de la prévision de ${c.name}`}>
                          {c.symbol}
                        </button>
                        <span className="block max-w-[14rem] truncate text-xs text-ink-3">{c.name}</span>
                      </td>
                      {!forecast || c.close === null ? (
                        <td colSpan={7} className="px-2 py-2 text-left text-ink-2">
                          {c.missing ?? 'Pas assez de cas passés pour prévoir à cet horizon'}.
                        </td>
                      ) : (
                        <>
                          <td className="px-2 py-2 tabular-nums">{price(c.close)}</td>
                          <td className={`px-2 py-2 text-left font-medium ${TREND_CLASS[trend.direction]}`}>
                            <span aria-hidden>{TREND_MARK[trend.direction]} </span>
                            {trend.text}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                            {price(forecast.low)} à {price(forecast.high)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 tabular-nums text-ink-2">
                            {signedPercent(forecast.low_percent)} à {signedPercent(forecast.high_percent)}
                          </td>
                          <td className="px-2 py-2 tabular-nums">{fmt(forecast.up_percent, 0)} %</td>
                          <td className="px-2 py-2 text-left">
                            <VerdictBadge company={c} horizon={horizon} />
                          </td>
                          <td className="py-2 pl-2 text-left text-xs text-ink-2">{shortReason(c)}</td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {rows.length === 0 && <p className="py-4 text-sm text-ink-2">Aucune société ne correspond.</p>}
          </div>
        )}
      </Card>

      {opened !== null && <Detail companyId={opened} horizon={horizon} onClose={() => setOpened(null)} />}
    </div>
  )
}
