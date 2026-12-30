import { exceptionalText } from '../lib/leaderAccounts'
import { NO_FILTERS, checkLeader, type LeaderFilters } from '../lib/leaderScreening'
import type { LeaderCompany } from '../lib/sectorLeaders'
import { NumberField } from './NumberField'
import { Select } from './ui'

/** Filtres du Screener appliqués au classement des leaders. */
export function LeaderFilterBar({
  filters,
  onChange,
  sectors,
  technicalReady,
  amount,
  onAmountChange,
  kept,
  total,
}: {
  filters: LeaderFilters
  onChange: (filters: LeaderFilters) => void
  sectors: string[]
  /** Faux tant que le signal et le RSI ne sont pas arrivés : filtrer dessus viderait la liste. */
  technicalReady: boolean
  /** Montant à placer, en FCFA : sert à estimer le temps de revente. */
  amount: number
  onAmountChange: (amount: number) => void
  kept: number
  total: number
}) {
  const set = (change: Partial<LeaderFilters>) => onChange({ ...filters, ...change })
  const active = Object.values(filters).some(Boolean)
  return (
    <section aria-label="Filtres" className="rounded-lg border border-line bg-surface p-4 shadow-sm">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Secteur">
          <Select value={filters.sector} onChange={(e) => set({ sector: e.target.value })}>
            <option value="">Tous les secteurs</option>
            {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="Signal technique">
          <Select value={filters.signal} disabled={!technicalReady} onChange={(e) => set({ signal: e.target.value as LeaderFilters['signal'] })}>
            <option value="">Tous les signaux</option>
            <option value="buy">Achat</option>
            <option value="not_sell">Achat ou neutre</option>
            <option value="sell">Vente</option>
          </Select>
        </Field>
        <Field label="RSI">
          <Select value={filters.rsi} disabled={!technicalReady} onChange={(e) => set({ rsi: e.target.value as LeaderFilters['rsi'] })}>
            <option value="">Tous les niveaux</option>
            <option value="low">Beaucoup baissé (moins de 30)</option>
            <option value="normal">Zone normale (30 à 70)</option>
            <option value="high">Beaucoup monté (plus de 70)</option>
          </Select>
        </Field>
        <Field label="Liquidité">
          <Select value={filters.liquidity} onChange={(e) => set({ liquidity: e.target.value as LeaderFilters['liquidity'] })}>
            <option value="">Toutes</option>
            <option value="Faible">Au moins faible</option>
            <option value="Moyenne">Au moins moyenne</option>
            <option value="Élevée">Élevée seulement</option>
          </Select>
        </Field>
        <NumberField label="Montant que tu veux placer (FCFA)" value={amount} onChange={onAmountChange} min={1} className="min-w-0 [&>span]:text-sm" />
        <Field label="Temps pour revendre ce montant">
          <Select value={filters.exit} onChange={(e) => set({ exit: e.target.value as LeaderFilters['exit'] })}>
            <option value="">Peu importe</option>
            <option value="1">Une séance</option>
            <option value="5">5 séances au plus</option>
            <option value="20">20 séances au plus</option>
          </Select>
        </Field>
      </div>
      {active && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-ink-2" role="status">
          {kept} société{kept > 1 ? 's' : ''} sur {total} {kept > 1 ? 'correspondent' : 'correspond'} aux filtres.
          <button type="button" onClick={() => onChange(NO_FILTERS)} className="font-medium text-signal underline-offset-2 hover:underline">
            Tout réafficher
          </button>
        </p>
      )}
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="min-w-0">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
    </label>
  )
}

/** Signal technique en un seul caractère, pour tenir à côté du symbole. */
export function SignalMark({ company }: { company: LeaderCompany }) {
  const signal = company.screening?.signal
  if (signal === null || signal === undefined) return null
  const label = `Signal : ${company.screening!.signal_label}`
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`text-[10px] ${signal > 0 ? 'text-emerald-600 dark:text-emerald-400' : signal < 0 ? 'text-red-600 dark:text-red-400' : 'text-ink-3'}`}
    >
      {signal > 0 ? '▲' : signal < 0 ? '▼' : '■'}
    </span>
  )
}

/** Bénéfice flatté par un gain exceptionnel : la note des fondamentaux est à lire avec prudence. */
export function ExceptionalMark({ company }: { company: LeaderCompany }) {
  const text = exceptionalText(company)
  if (!text) return null
  return (
    <span title={`${text[0].toUpperCase()}${text.slice(1)} : il ne se répétera pas forcément, la note est à lire avec prudence.`} className="rounded bg-surface-2 px-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
      ! exceptionnel
    </span>
  )
}

/** Points des comptes montrés d'emblée ; les autres s'ouvrent d'un clic. */
const HIGHLIGHTS = 3

/** Mener un classement ne suffit pas : ce qui conforte la première place, et ce qui doit alerter. */
export function LeaderCheckup({ company, onOpenAccounts }: { company: LeaderCompany; onOpenAccounts: () => void }) {
  const { strengths, warnings } = checkLeader(company)
  const accounts = company.accounts
  // Les points de vigilance viennent en premier dans la liste.
  const highlights = accounts?.annual.highlights.slice(0, HIGHLIGHTS) ?? []
  if (!strengths.length && !warnings.length && !accounts) return null
  return (
    <div className="mb-3 rounded-md bg-surface-2 px-3 py-2 text-[13px] leading-relaxed" role="group" aria-label={`Points à vérifier pour ${company.symbol}`}>
      {strengths.length > 0 && (
        <p>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ {company.symbol}, points forts :</span> {strengths.join(', ')}.
        </p>
      )}
      {warnings.length > 0 && (
        <p>
          <span className="font-semibold text-amber-600 dark:text-amber-400">! {strengths.length ? 'À' : `${company.symbol}, à`} surveiller :</span> {warnings.join(', ')}.
        </p>
      )}
      {accounts && (
        <div className={strengths.length || warnings.length ? 'mt-1.5 border-t border-line pt-1.5' : ''}>
          {highlights.length > 0 && (
            <ul aria-label={`À retenir des comptes ${accounts.annual.label} de ${company.symbol}`}>
              {highlights.map((h) => (
                <li key={h.text} className="flex gap-1.5">
                  <span aria-hidden className={`w-3 shrink-0 text-center ${h.tone === 'bon' ? 'text-emerald-600 dark:text-emerald-400' : h.tone === 'vigilance' ? 'text-amber-600 dark:text-amber-400' : 'text-ink-3'}`}>
                    {h.tone === 'bon' ? '✓' : h.tone === 'vigilance' ? '!' : 'i'}
                  </span>
                  <span>{h.text}</span>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={onOpenAccounts} className="font-medium text-signal underline-offset-2 hover:underline">
            Voir les comptes {accounts.annual.label}{accounts.interim ? ` et ${accounts.interim.label}` : ''}
          </button>
        </div>
      )}
    </div>
  )
}
