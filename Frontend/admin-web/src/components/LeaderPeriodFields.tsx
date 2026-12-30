import { todayIso } from '../lib/format'
import { usePeriod } from '../lib/usePeriod'
import { Input } from './ui'

const MONTHS = [
  { label: '1 mois', months: 1 },
  { label: '3 mois', months: 3 },
  { label: '6 mois', months: 6 },
  { label: '1 an', months: 12 },
]

function monthsAgo(months: number): string {
  const date = new Date(`${todayIso()}T00:00:00Z`)
  const day = date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth() - months)
  // Le 31 d'un mois plus court déborde sur le suivant : revenir à son dernier jour.
  if (date.getUTCDate() !== day) date.setUTCDate(0)
  return date.toISOString().slice(0, 10)
}

/** Dates de la période commune à toute l'application, et durées toutes prêtes. */
export function LeaderPeriodFields() {
  const { startDate, setStartDate, endDate, setEndDate } = usePeriod()
  return (
    <>
      <label className="w-40">
        <span className="mb-1 block text-sm font-medium">Du</span>
        <Input type="date" value={startDate} max={endDate || todayIso()} onChange={(e) => setStartDate(e.target.value)} />
      </label>
      <label className="w-40">
        <span className="mb-1 block text-sm font-medium">Au</span>
        <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
      </label>
      <div role="group" aria-label="Durée" className="flex flex-wrap gap-1.5">
        {MONTHS.map(({ label, months }) => {
          const active = startDate === monthsAgo(months) && endDate === todayIso()
          return (
            <button
              key={label}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setStartDate(monthsAgo(months))
                setEndDate(todayIso())
              }}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                active ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface text-ink-2 hover:text-ink'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>
    </>
  )
}
