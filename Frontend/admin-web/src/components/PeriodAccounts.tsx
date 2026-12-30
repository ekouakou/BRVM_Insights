import { formatChange, formatValue, shortReportTitle } from '../lib/accountLines'
import type { AccountPeriod } from '../lib/leaderAccounts'
import { HighlightList } from './HighlightList'

/** Les comptes d'une période : points à retenir, puis lignes et ratios face à la même période un an plus tôt. */
export function PeriodAccounts({ title, period, onOpen, note }: { title: string; period: AccountPeriod; onOpen: (id: number) => void; note?: string }) {
  const year = Number(period.end.slice(0, 4))
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {note && <p className="text-xs text-ink-3">{note}</p>}
        {period.report && (
          <button type="button" onClick={() => onOpen(period.report!.id)} className="text-left text-sm text-signal underline-offset-2 hover:underline">
            Lire le rapport : {shortReportTitle(period.report.title)}
          </button>
        )}
      </div>
      <HighlightList items={period.highlights} className="flex flex-col gap-3" />
      <div className="overflow-x-auto">
        <table className="w-full text-right text-[13px]">
          <thead>
            <tr className="border-b border-line text-xs text-ink-3">
              <th className="py-2 pr-3 text-left font-medium">Ligne ou ratio</th>
              <th className="px-1.5 py-2 font-medium">{year}</th>
              <th className="px-1.5 py-2 font-medium">{year - 1}</th>
              <th className="px-1.5 py-2 font-medium">Évolution</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {period.rows.map((row) => (
              <tr key={`${row.kind}-${row.label}`}>
                <td className="py-1.5 pr-3 text-left">{row.label}</td>
                <td className="whitespace-nowrap px-1.5 py-1.5 font-semibold">{formatValue(row.kind, row.current)}</td>
                <td className="whitespace-nowrap px-1.5 py-1.5 text-ink-2">{formatValue(row.kind, row.previous)}</td>
                <td className={`whitespace-nowrap px-1.5 py-1.5 ${row.trend === 'bon' ? 'text-emerald-600 dark:text-emerald-400' : row.trend === 'vigilance' ? 'text-red-600 dark:text-red-400' : 'text-ink-2'}`}>
                  {formatChange(row.kind, row.change)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
