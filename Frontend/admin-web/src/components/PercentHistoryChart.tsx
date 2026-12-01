import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

/**
 * Petit graphe en ligne pour une série historique en pourcentage (ex. taux
 * de distribution, rendement du dividende) — un seul point n'affiche rien
 * d'utile en courbe, le composant appelant doit filtrer sur data.length >= 2.
 */
export function PercentHistoryChart({
  data,
  color,
}: {
  data: { record_date: string; percent_value: number }[]
  color: string
}) {
  const sorted = [...data].sort((a, b) => a.record_date.localeCompare(b.record_date))

  return (
    <ResponsiveContainer width="100%" height={160}>
      <LineChart data={sorted} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-muted)" strokeOpacity={0.3} />
        <XAxis dataKey="record_date" tick={{ fontSize: 10 }} tickFormatter={(d: string) => d.slice(0, 7)} />
        <YAxis tick={{ fontSize: 10 }} width={40} domain={['auto', 'auto']} tickFormatter={(v) => `${v}%`} />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null
            return (
              <div className="rounded-md border border-gray-200 bg-white p-2 text-xs shadow dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100">
                <div className="font-medium">{label}</div>
                <div style={{ color }}>{payload[0].value}%</div>
              </div>
            )
          }}
        />
        <Line dataKey="percent_value" stroke={color} dot={{ r: 2 }} strokeWidth={1.5} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  )
}
