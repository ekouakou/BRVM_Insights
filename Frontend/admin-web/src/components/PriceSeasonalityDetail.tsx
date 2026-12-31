import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmt } from '../lib/format'
import { SeasonAdviceBox } from './SeasonAdviceBox'
import { cellClass, LABELS, MONTHS, MONTHS_SHORT, monthList, signed, yearRows, type SeasonDetail } from '../lib/priceSeasonality'

const frenchDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const price = (value: number) => fmt(value, value >= 100 ? 0 : 2)

/** La saisonnalité d'une société : historique mois par mois, lecture de chaque mois, année type et extrêmes de chaque année. */
export function PriceSeasonalityDetail({ detail }: { detail: SeasonDetail }) {
  const { company, market, rules } = detail
  const rows = yearRows(company.returns ?? {})
  const dividends = new Set(company.dividend_months)
  const profile = company.profile
  const bars = profile ? MONTHS_SHORT.map((label, i) => ({ label, value: profile.seasonal[String(i + 1)] ?? 0 })) : []

  if (company.missing && rows.length === 0)
    return (
      <div className="flex flex-col gap-4">
        <SeasonAdviceBox company={company} test={detail.advice_test} target={detail.target} />
        <p className="text-sm text-ink-2">{company.missing}.</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-6">
      <SeasonAdviceBox company={company} test={detail.advice_test} target={detail.target} />
      {company.missing && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{company.missing}. L’historique ci-dessous est donné tel quel.</p>}

      <section aria-label="Historique mois par mois">
        <h3 className="text-sm font-semibold">Historique mois par mois</h3>
        <p className="mt-0.5 text-xs text-ink-3">
          Variation du cours entre la fin d’un mois et la fin du suivant. Une case vide : la fin du mois n’est pas connue (bulletins manquants).
          {company.dividend_months.length > 0 && ' « D » : mois où un dividende a été payé ; le cours baisse mécaniquement du montant détaché juste avant.'}
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-separate border-spacing-0.5 text-center text-xs tabular-nums">
            <thead>
              <tr className="text-ink-3">
                <th className="px-1 py-1 text-left font-medium">Année</th>
                {MONTHS_SHORT.map((m, i) => (
                  <th key={m} className="px-1 py-1 font-medium" title={dividends.has(i + 1) ? `${MONTHS[i]} : dividende payé certaines années` : MONTHS[i]}>
                    {m}
                    {dividends.has(i + 1) && <span className="ml-0.5 rounded bg-amber-100 px-0.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-900 dark:text-amber-100">D</span>}
                  </th>
                ))}
                <th className="px-1 py-1 font-medium">Année</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.year}>
                  <th className="px-1 py-1 text-left font-medium">{row.year}</th>
                  {row.months.map((value, i) => (
                    <td key={i} className={`rounded px-1 py-1 ${cellClass(value)}`}>
                      {value === undefined ? '' : signed(value)}
                    </td>
                  ))}
                  <td className={`rounded px-1 py-1 font-semibold ${cellClass(row.total ?? undefined)}`}>{signed(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Lecture de chaque mois">
        <h3 className="text-sm font-semibold">Chaque mois, d’une année sur l’autre</h3>
        <p className="mt-0.5 text-xs text-ink-3">
          « Fort » : en hausse au moins {rules.agreement_percent} % des années, médiane positive ; « Faible » : l’inverse ; il faut {rules.min_years} années au moins. La colonne
          « Marché » donne la médiane de la moyenne de toutes les sociétés : un mois fort partout ne dit rien de propre à la société.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-right text-[13px]">
            <thead>
              <tr className="border-b border-line text-xs text-ink-3">
                <th className="py-1.5 text-left font-medium">Mois</th>
                <th className="px-2 py-1.5 font-medium">En hausse</th>
                <th className="px-2 py-1.5 font-medium">Médiane</th>
                <th className="px-2 py-1.5 font-medium">Pire</th>
                <th className="px-2 py-1.5 font-medium">Meilleur</th>
                <th className="px-2 py-1.5 font-medium">Marché</th>
                <th className="py-1.5 pl-2 text-left font-medium">Lecture</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {company.months.map((m) => {
                const marketMonth = market.months[m.month - 1]
                return (
                  <tr key={m.month}>
                    <td className="py-1.5 text-left">
                      {MONTHS[m.month - 1]}
                      {dividends.has(m.month) && <span className="ml-1 text-xs text-ink-3">(dividende)</span>}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">{m.years > 0 ? `${m.up} an${m.up > 1 ? 's' : ''} sur ${m.years}` : '—'}</td>
                    <td className="px-2 py-1.5 tabular-nums">{signed(m.median)}</td>
                    <td className="px-2 py-1.5 tabular-nums text-ink-2">{signed(m.worst)}</td>
                    <td className="px-2 py-1.5 tabular-nums text-ink-2">{signed(m.best)}</td>
                    <td className="px-2 py-1.5 tabular-nums text-ink-2">{signed(marketMonth?.median)}</td>
                    <td className="py-1.5 pl-2 text-left">
                      <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${LABELS[m.label].className}`}>{LABELS[m.label].text}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {profile && (
        <section aria-label="Année type">
          <h3 className="text-sm font-semibold">L’année type, tendance de fond retirée</h3>
          <p className="mt-0.5 text-sm">
            Dans les années passées, le cours a été en moyenne <strong>le plus bas fin {MONTHS[profile.buy - 1].toLowerCase()}</strong> et{' '}
            <strong>le plus haut fin {MONTHS[profile.sell - 1].toLowerCase()}</strong>, avec un écart saisonnier de {fmt(profile.gain, 1)} points.
            {' '}Tendance de fond : {signed(profile.drift)} par mois en moyenne.
          </p>
          <p className="mt-0.5 text-xs text-ink-3">
            Chaque barre : la variation moyenne du mois moins la tendance de fond. Sans ce retrait, une année de forte hausse mettrait toujours le plus bas en janvier. Un mois
            connu sur moins de {rules.min_years_in_profile} années compte pour zéro.
          </p>
          <div className="mt-2 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--chart-muted)" strokeOpacity={0.25} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v: number) => `${fmt(v, 0)} %`} tick={{ fontSize: 11 }} width={48} />
                <ReferenceLine y={0} stroke="var(--chart-muted)" />
                <Tooltip formatter={(value) => [signed(Number(value)), 'Écart à la tendance']} />
                <Bar dataKey="value" name="Écart à la tendance" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {bars.map((b) => (
                    <Cell key={b.label} fill={b.value >= 0 ? 'var(--chart-positive)' : 'var(--chart-negative)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {company.window_test_excess && company.window_test_excess.years > 0 && (
            <p className="mt-1 text-xs text-ink-2">
              Rejouée sur le passé (fenêtre tirée des seules années d’avant, mouvement du marché retiré) : répétée {company.window_test_excess.repeated} année
              {company.window_test_excess.years > 1 ? 's' : ''} sur {company.window_test_excess.years}. Trop peu d’années pour s’y fier à elle seule.
            </p>
          )}
        </section>
      )}

      {company.extremes && company.extremes.length > 0 && (
        <section aria-label="Plus bas et plus haut de chaque année">
          <h3 className="text-sm font-semibold">Plus bas et plus haut de chaque année</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-right text-[13px]">
              <thead>
                <tr className="border-b border-line text-xs text-ink-3">
                  <th className="py-1.5 text-left font-medium">Année</th>
                  <th className="px-2 py-1.5 font-medium">Plus bas</th>
                  <th className="px-2 py-1.5 font-medium">Plus haut</th>
                  <th className="px-2 py-1.5 font-medium">Du plus bas au plus haut</th>
                  <th className="py-1.5 pl-2 font-medium">Sur l’année</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...company.extremes].reverse().map((e) => (
                  <tr key={e.year}>
                    <td className="py-1.5 text-left">{e.year}</td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {price(e.low)} <span className="text-xs text-ink-3">le {frenchDate(e.low_date)}</span>
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {price(e.high)} <span className="text-xs text-ink-3">le {frenchDate(e.high_date)}</span>
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {signed(e.rise_percent)}
                      {!e.low_first && <span className="block text-xs text-ink-3">plus haut atteint avant le plus bas</span>}
                    </td>
                    <td className="py-1.5 pl-2 tabular-nums">{signed(e.change_percent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-ink-3">
            Mois forts : {monthList(company.strong)} · mois faibles : {monthList(company.weak)}. Une année sans {rules.min_months_in_year} mois de cours n’est pas comptée.
          </p>
        </section>
      )}
    </div>
  )
}
