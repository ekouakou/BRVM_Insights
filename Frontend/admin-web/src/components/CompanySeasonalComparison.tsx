import { useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import type { OhlcPoint } from '../lib/types'
import { Card, ErrorState, InfoPanel, LoadingState, Select } from './ui'

const MONTH_LABELS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const MONTH_SHORT = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc']

/** Couleur par année sélectionnée — ordre fixe, pas lié à useCompanyColors (qui colore par ENTREPRISE, pas par année). */
const YEAR_COLORS = ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#dc2626', '#64748b']

function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

/** "11-05" -> "5 nov" */
function frDayMonth(mmdd: string): string {
  const [m, d] = mmdd.split('-').map(Number)
  return `${Number(d)} ${MONTH_SHORT[m - 1] ?? mmdd}`
}

type DisplayMode = 'percent' | 'price'

/**
 * Compare la même fenêtre calendaire (un mois, ou une plage de mois) d'une
 * entreprise sur plusieurs années superposées — « est-ce que ce titre fait
 * toujours la même chose en novembre, d'une année sur l'autre ? » plutôt
 * que de comparer visuellement plusieurs graphes séparés. Volontairement
 * affiché pour toutes les entreprises (pas seulement celles marquées
 * saisonnières) : un motif récurrent peut exister sans avoir été documenté
 * dans le Calendrier saisonnier ci-dessus.
 */
export function CompanySeasonalComparison({ companyId }: { companyId: number }) {
  const currentYear = new Date().getFullYear()
  const [startMonth, setStartMonth] = useState(11)
  const [endMonth, setEndMonth] = useState(11)
  const [years, setYears] = useState<number[]>([currentYear, currentYear - 1, currentYear - 2])
  const [displayMode, setDisplayMode] = useState<DisplayMode>('percent')

  const availableYears = Array.from({ length: 10 }, (_, i) => currentYear - i)
  const monthRangeValid = startMonth <= endMonth

  function toggleYear(y: number) {
    setYears((prev) => (prev.includes(y) ? prev.filter((x) => x !== y) : [...prev, y]).sort((a, b) => b - a))
  }

  const sortedYears = [...years].sort((a, b) => b - a)

  const queries = useQueries({
    queries: sortedYears.map((year) => ({
      queryKey: ['company-seasonal-ohlc', companyId, year, startMonth, endMonth],
      queryFn: () =>
        callApi<OhlcPoint[]>('api_quotes.php', 'ohlc', {
          company_id: companyId,
          start_date: `${year}-${String(startMonth).padStart(2, '0')}-01`,
          end_date: `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDayOfMonth(year, endMonth)).padStart(2, '0')}`,
        }),
      enabled: monthRangeValid,
    })),
  })

  const isLoading = queries.some((q) => q.isLoading)
  const firstError = queries.find((q) => q.error)?.error as Error | undefined

  const { chartData, summary } = useMemo(() => {
    const byDay = new Map<string, Record<string, number | string>>()
    const summaryRows = sortedYears.map((year, i) => {
      const rows = queries[i]?.data ?? []
      const firstClose = rows.length > 0 ? Number(rows[0].close) : null
      const lastClose = rows.length > 0 ? Number(rows[rows.length - 1].close) : null
      let volume = 0
      for (const p of rows) {
        volume += Number(p.volume) || 0
        const key = p.date.slice(5)
        const row = byDay.get(key) ?? { day: key }
        const close = Number(p.close)
        row[String(year)] = displayMode === 'percent' && firstClose !== null && firstClose !== 0 ? ((close - firstClose) / firstClose) * 100 : close
        byDay.set(key, row)
      }
      return {
        year,
        firstClose,
        lastClose,
        variation: firstClose !== null && lastClose !== null && firstClose !== 0 ? ((lastClose - firstClose) / firstClose) * 100 : null,
        volume,
        tradingDays: rows.length,
      }
    })
    return { chartData: [...byDay.values()].sort((a, b) => String(a.day).localeCompare(String(b.day))), summary: summaryRows }
  }, [sortedYears, queries, displayMode])

  const periodLabel =
    startMonth === endMonth ? MONTH_LABELS[startMonth - 1] : `${MONTH_LABELS[startMonth - 1]} à ${MONTH_LABELS[endMonth - 1]}`

  return (
    <Card title="Comparaison par année">
      <InfoPanel title="Comment utiliser cette comparaison ?">
        <p>
          <strong>À quoi ça sert.</strong> Compare la même fenêtre de l'année (un mois, ou une plage de mois) d'une
          entreprise sur plusieurs années superposées sur un seul graphe — pour repérer un motif qui se répète (ex.
          « ce titre monte-t-il systématiquement en novembre ? ») plutôt que de comparer des graphes séparés à l'œil.
        </p>
        <p>
          <strong>Mode « Variation % ».</strong> Chaque courbe part de 0% au premier jour coté de la fenêtre pour
          son année — utile pour comparer la FORME du mouvement indépendamment du niveau de prix (un titre qui a
          beaucoup progressé sur plusieurs années aurait sinon des cours trop différents pour être comparés sur un
          même graphe). Mode « Cours » : prix réel, en FCFA, sans normalisation.
        </p>
        <p>
          <strong>Limites.</strong> Un motif observé sur quelques années passées ne garantit pas qu'il se reproduira
          — il peut aussi venir du hasard ou d'un évènement propre à une seule de ces années (résultat exceptionnel,
          opération sur titres…). Les jours sans cotation (jour férié, titre suspendu) créent des trous dans la
          courbe de cette année-là plutôt que d'interpoler une valeur inventée.
        </p>
      </InfoPanel>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="w-40">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Du mois de</span>
          <Select value={startMonth} onChange={(e) => setStartMonth(Number(e.target.value))}>
            {MONTH_LABELS.map((label, i) => (
              <option key={label} value={i + 1}>{label}</option>
            ))}
          </Select>
        </label>
        <label className="w-40">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Au mois de</span>
          <Select value={endMonth} onChange={(e) => setEndMonth(Number(e.target.value))}>
            {MONTH_LABELS.map((label, i) => (
              <option key={label} value={i + 1}>{label}</option>
            ))}
          </Select>
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Affichage</span>
          <div className="flex gap-1 rounded-md border border-gray-300 p-0.5 dark:border-gray-700">
            {(
              [
                { value: 'percent', label: 'Variation %' },
                { value: 'price', label: 'Cours' },
              ] as { value: DisplayMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDisplayMode(opt.value)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  displayMode === opt.value
                    ? 'bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white'
                    : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!monthRangeValid && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">
          Le mois de début doit précéder (ou être égal à) le mois de fin — une plage qui chevauche le passage à
          l'année suivante (ex. novembre à février) n'est pas prise en charge ici.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Années :</span>
        {availableYears.map((y) => (
          <label
            key={y}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
              years.includes(y) ? 'text-white' : 'border-gray-300 text-gray-600 dark:border-gray-700 dark:text-gray-300'
            }`}
            style={years.includes(y) ? { backgroundColor: YEAR_COLORS[sortedYears.indexOf(y) % YEAR_COLORS.length], borderColor: YEAR_COLORS[sortedYears.indexOf(y) % YEAR_COLORS.length] } : undefined}
          >
            <input type="checkbox" className="hidden" checked={years.includes(y)} onChange={() => toggleYear(y)} />
            {y}
          </label>
        ))}
      </div>

      {isLoading && <LoadingState label={`Chargement de ${periodLabel}…`} />}
      {firstError && <ErrorState message={firstError.message} />}

      {!isLoading && years.length === 0 && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Coche au moins une année pour afficher le graphe.</p>
      )}

      {!isLoading && years.length > 0 && chartData.length > 0 && (
        <div className="mt-4">
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} tickFormatter={frDayMonth} minTickGap={20} />
              <YAxis
                tick={{ fontSize: 11 }}
                width={55}
                domain={displayMode === 'percent' ? ['auto', 'auto'] : ['auto', 'auto']}
                tickFormatter={(v: number) => (displayMode === 'percent' ? `${v}%` : fmt(v, 0))}
              />
              {displayMode === 'percent' && <ReferenceLine y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />}
              <Tooltip
                labelFormatter={(day) => frDayMonth(String(day))}
                formatter={(value, name) => [
                  displayMode === 'percent' ? `${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(2)}%` : `${fmt(value as number, 2)} FCFA`,
                  name,
                ]}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {sortedYears.map((year, i) => (
                <Line
                  key={year}
                  type="monotone"
                  dataKey={String(year)}
                  name={String(year)}
                  stroke={YEAR_COLORS[i % YEAR_COLORS.length]}
                  dot={false}
                  strokeWidth={2}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <th className="pb-2 pr-3">Année</th>
                  <th className="pb-2 pr-3 text-right">1ère clôture</th>
                  <th className="pb-2 pr-3 text-right">Dernière clôture</th>
                  <th className="pb-2 pr-3 text-right">Variation</th>
                  <th className="pb-2 pr-3 text-right">Volume total</th>
                  <th className="pb-2 text-right">Jours cotés</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((row, i) => (
                  <tr key={row.year} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="py-1.5 pr-3 font-medium" style={{ color: YEAR_COLORS[i % YEAR_COLORS.length] }}>{row.year}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{row.firstClose !== null ? `${fmt(row.firstClose, 2)} FCFA` : '—'}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{row.lastClose !== null ? `${fmt(row.lastClose, 2)} FCFA` : '—'}</td>
                    <td
                      className={`py-1.5 pr-3 text-right tabular-nums font-medium ${
                        row.variation === null ? 'text-gray-500' : row.variation > 0 ? 'text-emerald-600 dark:text-emerald-400' : row.variation < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'
                      }`}
                    >
                      {row.variation !== null ? `${row.variation > 0 ? '+' : ''}${row.variation.toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(row.volume)}</td>
                    <td className="py-1.5 text-right tabular-nums">{row.tradingDays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!isLoading && years.length > 0 && chartData.length === 0 && monthRangeValid && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
          Aucune cotation trouvée pour {periodLabel.toLowerCase()} sur les années cochées.
        </p>
      )}
    </Card>
  )
}
