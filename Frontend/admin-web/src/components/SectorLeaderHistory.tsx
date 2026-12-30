import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import { bucketUnit, summarize, toBuckets, type LeaderHistoryData, type SectorHistory } from '../lib/leaderHistory'
import { SHADES, sectorShade } from '../lib/sectorColors'
import { usePeriod } from '../lib/usePeriod'
import { LeaderPeriodFields } from './LeaderPeriodFields'
import { QueryState } from './QueryState'
import { InfoPanel } from './ui'

const OTHERS = 'Autres'
function date(iso: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', options)
}

export function SectorLeaderHistory() {
  const { startDate, endDate } = usePeriod()
  const valid = startDate.length === 10 && endDate.length === 10 && startDate >= '1990' && startDate < endDate
  const query = useQuery({
    queryKey: ['sector-leader-history', startDate, endDate],
    queryFn: () => callApi<LeaderHistoryData>('api_sector_leaders.php', 'history', { start_date: startDate, end_date: endDate }),
    enabled: valid,
    placeholderData: keepPreviousData,
  })
  const data = valid && !query.error ? query.data : undefined
  const sectors = useMemo(() => (data?.dates.length ? summarize(data) : []), [data])

  return (
    <>
      <InfoPanel>
        <p>
          À chaque séance, le <strong>leader</strong> d’un secteur est la société qui a la meilleure note de Bourse (0 à 100). Chaque barre
          représente un mois, ou une semaine si la période est courte. Elle est découpée selon le nombre de séances que chaque société a
          passées en tête : plus un morceau est grand, plus la société a dominé.
        </p>
        <p>
          Chaque secteur a sa couleur. La nuance la plus marquée revient à la société le plus souvent en tête sur la période, puis elle
          s’atténue jusqu’à la {SHADES}<sup>e</sup>. Les suivantes sont regroupées dans la nuance la plus discrète. Le tableau les compte toutes. Le premier et le dernier mois peuvent être incomplets, donc plus courts.
        </p>
        <p>
          Le passé est reconstitué avec les cours enregistrés et la règle d’aujourd’hui. Les titres actuellement suspendus n’y figurent pas.
          Dans un secteur d’une seule société, elle est toujours en tête.
        </p>
      </InfoPanel>

      <div className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg border border-line bg-surface p-4 shadow-sm">
        <LeaderPeriodFields />
        <p className="basis-full text-sm text-ink-3" role="status">
          {!valid
            ? 'Choisis une date de début antérieure à la date de fin.'
            : data &&
              (data.dates.length === 0
                ? `Aucune note sur cette période.${data.first_available ? ` L’historique commence le ${date(data.first_available)}.` : ''}`
                : `${data.dates.length} séance${data.dates.length > 1 ? 's' : ''}, du ${date(data.dates[0])} au ${date(data.dates.at(-1)!)}.${
                    data.first_available && startDate < data.first_available ? ` L’historique commence le ${date(data.first_available)}.` : ''
                  }`)}
        </p>
      </div>

      {valid && <QueryState query={query} title="Historique des leaders" loadingLabel="Chargement de l’historique…" />}

      <div className="grid gap-4 min-[1400px]:grid-cols-2">
        {data && sectors.map((sector) => <SectorHistoryCard key={sector.name} sector={sector} dates={data.dates} />)}
      </div>
    </>
  )
}

function SectorHistoryCard({ sector, dates }: { sector: SectorHistory; dates: string[] }) {
  const [open, setOpen] = useState(false)
  // Le dégradé suit le classement : la plus souvent en tête a la nuance la plus marquée, en bas de la barre.
  const colored = sector.companies.filter((c) => c.led > 0).slice(0, SHADES)
  const colors = new Map(colored.map((c, rank) => [c.company_id, sectorShade(sector.name, rank).fill]))
  const others = sectorShade(sector.name, SHADES)
  const unit = bucketUnit(dates)
  const buckets = useMemo(() => toBuckets(dates, sector.spells, unit), [dates, sector, unit])
  const bars = buckets.map((bucket) => {
    const own = colored.map((c) => [c.symbol, bucket.led.get(c.company_id) ?? 0] as const)
    const all = [...bucket.led.values()].reduce((a, b) => a + b, 0)
    return { ...Object.fromEntries(own), [OTHERS]: all - own.reduce((sum, [, led]) => sum + led, 0), start: bucket.start }
  })
  const series = [...colored.map((c, rank) => ({ name: c.symbol, ...sectorShade(sector.name, rank) })), { name: OTHERS, ...others }].filter(
    ({ name }) => bars.some((bar) => (bar as Record<string, unknown>)[name]),
  )
  const alone = sector.companies.length === 1
  const leaders = sector.companies.filter((c) => c.led > 0)
  const shown = open ? leaders : leaders.slice(0, SHADES)
  const changes = sector.spells.length - 1

  return (
    <section aria-label={sector.name} className="min-w-0 rounded-lg border border-line bg-surface p-4 shadow-sm md:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{sector.name}</h3>
        <span className="text-xs text-ink-3">
          {alone ? 'Une seule société : rien à comparer' : `${changes} changement${changes > 1 ? 's' : ''} de leader${sector.current ? ` · en tête à la fin : ${sector.current.symbol}` : ''}`}
        </span>
      </div>

      <div role="img" aria-label={`Séances passées en tête du secteur ${sector.name}, par ${unit === 'month' ? 'mois' : 'semaine'}`}>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={bars} margin={{ top: 5, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid stroke="var(--chart-muted)" strokeOpacity={0.2} vertical={false} />
            <XAxis
              dataKey="start"
              tick={{ fontSize: 11 }}
              tickLine={false}
              minTickGap={8}
              tickFormatter={(start: string) => date(start, unit === 'month' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })}
            />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={28} />
            <Tooltip
              cursor={{ fill: 'var(--chart-muted)', fillOpacity: 0.12 }}
              isAnimationActive={false}
              content={({ active, label }) => {
                const bucket = buckets.find((b) => b.start === label)
                if (!active || !bucket) return null
                return (
                  <div className="rounded-md border border-line bg-surface p-2.5 text-xs text-ink shadow-lg">
                    <div className="mb-1 font-semibold">
                      {bucket.start === bucket.end ? date(bucket.start) : `Du ${date(bucket.start, { day: 'numeric', month: 'long' })} au ${date(bucket.end)}`}
                    </div>
                    {sector.companies
                      .filter((c) => bucket.led.has(c.company_id))
                      .sort((a, b) => bucket.led.get(b.company_id)! - bucket.led.get(a.company_id)!)
                      .map((c) => (
                        <div key={c.company_id} className="flex items-center gap-2">
                          <Swatch color={colors.get(c.company_id) ?? others.fill} />
                          {c.symbol}
                          <span className="ml-auto pl-3 tabular-nums">
                            {bucket.led.get(c.company_id)} / {bucket.sessions} séance{bucket.sessions > 1 ? 's' : ''}
                          </span>
                        </div>
                      ))}
                  </div>
                )
              }}
            />
            {series.map(({ name, fill, ink }) => (
              <Bar key={name} dataKey={name} stackId="leaders" fill={fill} stroke="var(--surface)" strokeWidth={1.5} maxBarSize={64} isAnimationActive={false}>
                {name !== OTHERS && <LabelList dataKey={name} content={(box) => <SegmentLabel {...box} name={name} ink={ink} />} />}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <p className="mt-1 text-xs text-ink-3">
        Nombre de séances en tête, par {unit === 'month' ? 'mois' : 'semaine'}
        {leaders.length > SHADES ? ` (nuance la plus discrète : ${leaders.length - SHADES} autre${leaders.length > SHADES + 1 ? 's' : ''} société${leaders.length > SHADES + 1 ? 's' : ''})` : ''}.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-right text-[13px]">
          <thead>
            <tr className="border-b border-line text-xs text-ink-3">
              <th className="py-2 pr-3 text-left font-medium">Société</th>
              <th className="whitespace-nowrap px-1.5 py-2 font-medium">Séances en tête</th>
              <th className="whitespace-nowrap px-1.5 py-2 font-medium" title="Plus longue suite de séances en tête">Plus longue série</th>
              <th className="whitespace-nowrap py-2 pl-1.5 pr-1 font-medium">Note moyenne</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((c) => (
              <tr key={c.company_id}>
                <td className="whitespace-nowrap py-2 pr-3 text-left">
                  <span className="inline-flex items-center gap-2">
                    <Swatch color={colors.get(c.company_id) ?? others.fill} />
                    <Link to={`/company?symbol=${c.symbol}`} title={c.name} className="font-semibold text-ink underline-offset-2 hover:underline">
                      {c.symbol}
                    </Link>
                  </span>
                </td>
                <td className="whitespace-nowrap px-1.5 py-2">
                  {c.led} <span className="text-ink-3">({fmt(c.share, 0)} %)</span>
                </td>
                <td className="px-1.5 py-2">{c.longest}</td>
                <td className="py-2 pl-1.5 pr-1">{fmt(c.average, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {leaders.length > SHADES && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-3 text-sm font-medium text-signal underline-offset-2 hover:underline">
          {open ? 'Réduire' : `Voir les ${leaders.length} sociétés passées en tête`}
        </button>
      )}
    </section>
  )
}

/** Nom de la société dans son morceau de barre, seulement s'il y tient. */
function SegmentLabel({ x, y, width, height, name, ink }: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; name: string; ink: string }) {
  const [w, h] = [Number(width), Number(height)]
  if (!(w >= 36 && h >= 16)) return null
  return (
    <text x={Number(x) + w / 2} y={Number(y) + h / 2} textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={600} fill={ink} pointerEvents="none">
      {name}
    </text>
  )
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
}
