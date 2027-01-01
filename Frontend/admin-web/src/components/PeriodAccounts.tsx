import { formatChange, formatValue, shortReportTitle } from '../lib/accountLines'
import type { AccountPeriod } from '../lib/leaderAccounts'
import { HighlightList } from './HighlightList'

/** Les comptes d'une période : points à retenir, puis lignes et ratios face à la même période un an plus tôt. */
export function PeriodAccounts({ title, period, onOpen, note }: { title: string; period: AccountPeriod; onOpen: (id: number) => void; note?: string }) {
  const year = Number(period.end.slice(0, 4))
  return (
    <section aria-label={title} className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface-2/30 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-line pb-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {note && <p className="text-[11px] text-ink-3">{note}</p>}
        </div>
        {period.report && (
          <button type="button" onClick={() => onOpen(period.report!.id)} className="shrink-0 text-left text-xs font-medium text-signal underline-offset-2 hover:underline">
            Lire le rapport : {shortReportTitle(period.report.title)} →
          </button>
        )}
      </div>
      <HighlightList items={period.highlights} className="flex flex-col gap-1.5 text-xs" />
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead>
            <tr className="border-b border-line text-[11px] text-ink-3">
              <th className="py-1.5 pr-2 text-left font-medium">Ligne ou ratio</th>
              <th className="px-1.5 py-1.5 font-medium tabular-nums">{year}</th>
              <th className="px-1.5 py-1.5 font-medium tabular-nums">{year - 1}</th>
              <th className="pl-1.5 py-1.5 font-medium">Évol.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/80">
            {period.rows.map((row) => (
              <tr key={`${row.kind}-${row.label}`} className="transition-colors hover:bg-surface-2/70">
                <td className="py-1 pr-2 text-left text-ink-2">{row.label}</td>
                <td className="whitespace-nowrap px-1.5 py-1 font-semibold tabular-nums text-ink">{formatValue(row.kind, row.current)}</td>
                <td className="whitespace-nowrap px-1.5 py-1 tabular-nums text-ink-3">{formatValue(row.kind, row.previous)}</td>
                <td className={`whitespace-nowrap pl-1.5 py-1 font-medium tabular-nums ${row.trend === 'bon' ? 'text-emerald-600 dark:text-emerald-400' : row.trend === 'vigilance' ? 'text-red-600 dark:text-red-400' : 'text-ink-2'}`}>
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
