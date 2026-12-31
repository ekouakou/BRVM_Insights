import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import { adviceTrack, LABELS, MONTHS, MONTHS_SHORT, monthList, pct, signed, targetLabel, testReading, type AdviceAction, type SeasonDetail, type SeasonOverview } from '../lib/priceSeasonality'
import { AdviceBadge } from '../components/SeasonAdviceBox'
import { PriceSeasonalityDetail } from '../components/PriceSeasonalityDetail'
import { QueryState } from '../components/QueryState'
import { Card, InfoPanel, Input, Modal } from '../components/ui'

const frenchDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

function CompanyModal({ companyId, title, onClose }: { companyId: number; title: string; onClose: () => void }) {
  const detail = useQuery({
    queryKey: ['price-seasonality-detail', companyId],
    queryFn: () => callApi<SeasonDetail>('api_price_seasonality.php', 'detail', { company_id: companyId }),
    staleTime: 600_000,
  })
  return (
    <Modal title={title} onClose={onClose}>
      <QueryState query={detail} title="Saisonnalité" />
      {detail.data && <PriceSeasonalityDetail detail={detail.data} />}
    </Modal>
  )
}

/** Saisonnalité des cours : les mois où chaque société a généralement monté ou baissé, et si ces saisons se sont répétées. */
export function PriceSeasonality() {
  const overview = useQuery({ queryKey: ['price-seasonality'], queryFn: () => callApi<SeasonOverview>('api_price_seasonality.php', 'overview', {}), staleTime: 600_000 })
  const [search, setSearch] = useState('')
  const [action, setAction] = useState<AdviceAction | 'tous'>('tous')
  const [opened, setOpened] = useState<{ id: number; title: string } | null>(null)
  const data = overview.data
  const reading = data ? testReading(data.test, data.test_excess) : null
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return (data?.companies ?? []).filter(
      (c) => (!needle || c.symbol.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle)) && (action === 'tous' || (c.advice?.action ?? 'attendre') === action),
    )
  }, [data, search, action])
  const byAction = (wanted: AdviceAction) => (data?.companies ?? []).filter((c) => (c.advice?.action ?? 'attendre') === wanted)
  const marketProfile = data?.market.profile

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Saisonnalité des cours</h2>
        <p className="mt-1 text-sm text-ink-2">
          Pour chaque société, l’historique de chaque mois : quand le cours a généralement monté, quand il a baissé, où il a été le plus bas et le plus haut dans l’année.
          {data?.session_date && ` Cours jusqu’au ${frenchDate(data.session_date)}.`}
        </p>
      </div>

      <InfoPanel>
        <p>
          <strong>L’historique</strong> part des clôtures de fin de mois : bulletins officiels depuis 2023, cotations quotidiennes depuis 2025. Il y a donc trois à quatre années
          par mois au plus, et certaines fins de mois manquent (août 2023 par exemple).
        </p>
        <p>
          <strong>Un mois fort</strong> a monté la plupart des années. Avec si peu d’années, un mois peut paraître fort par hasard : c’est pourquoi chaque saison est rejouée sur le
          passé — jugée avec les seules années d’avant, puis comparée à l’année suivante — et comparée au mouvement de tout le marché.
        </p>
        <p>
          <strong>L’année type</strong> retire la tendance de fond : son creux et son sommet disent quand la société a été relativement la moins chère et la plus chère, pas quand
          elle le sera. Ce n’est pas un conseil d’achat ou de vente.
        </p>
      </InfoPanel>

      <QueryState query={overview} title="Saisonnalité" loadingLabel="Calcul de l’historique de chaque mois…" />

      {data && (
        <Card title={`Que faire en ${targetLabel(data.target)} ?`}>
          <div className="grid gap-4 md:grid-cols-2">
            {(['acheter', 'vendre'] as const).map((wanted) => {
              const list = byAction(wanted)
              return (
                <section key={wanted} aria-label={wanted === 'acheter' ? 'À acheter' : 'À vendre'} className="text-sm">
                  <div className="flex items-center gap-2">
                    <AdviceBadge action={wanted} />
                    <span className="text-ink-2">
                      {list.length} société{list.length > 1 ? 's' : ''} — {wanted === 'acheter' ? 'mois généralement fort' : 'mois généralement faible : alléger si tu détiens, sinon attendre pour acheter'}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {list.length === 0 && <span className="text-ink-3">Aucune.</span>}
                    {list.map((c) => (
                      <button
                        key={c.company_id}
                        type="button"
                        onClick={() => setOpened({ id: c.company_id, title: `${c.symbol} — ${c.name}` })}
                        title={`${c.name} : ${MONTHS[data.target.month - 1]} a monté ${c.advice?.up} année(s) sur ${c.advice?.years}`}
                        className="rounded border border-line px-1.5 py-0.5 text-xs font-medium hover:bg-surface-2"
                      >
                        {c.symbol} <span className="text-ink-3">{c.advice?.up}/{c.advice?.years}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-ink-2">{adviceTrack(wanted, data.advice_test)}</p>
                </section>
              )
            })}
          </div>
          <p className="mt-3 text-xs text-ink-3">
            {byAction('attendre').length} société(s) sans conseil : mois ni fort ni faible, ou connu sur moins de {data.rules.min_years} années. Le conseil ne regarde que le calendrier des
            cours passés : ni les comptes, ni la valorisation, ni l’actualité. Le taux de réussite vient de deux années de test seulement ; ce n’est pas un conseil d’un conseiller agréé.
          </p>
        </Card>
      )}

      {data && reading && (
        <Card title="Ces saisons se sont-elles répétées ?">
          <div className="grid gap-4 md:grid-cols-2">
            <section aria-label="Saison du marché" className="text-sm">
              <h3 className="font-semibold">Le mouvement de tout le marché</h3>
              <p className="mt-1">
                Les mois forts d’une société ont monté l’année suivante <strong>{pct(reading.strong)}</strong> du temps, contre {pct(reading.base)} pour l’ensemble des mois ; ses
                mois faibles ont baissé {pct(reading.weak)} du temps.
              </p>
              <p className="mt-1 text-ink-2">
                {reading.market
                  ? 'Un léger avantage, qui vient surtout de la saison commune à toute la cote (ci-dessous).'
                  : 'Pas d’avantage net : les mois forts n’ont pas monté plus souvent que les autres.'}
              </p>
            </section>
            <section aria-label="Saison propre à chaque société" className="text-sm">
              <h3 className="font-semibold">Ce qui est propre à chaque société</h3>
              <p className="mt-1">
                Mouvement du marché retiré, les mois forts d’une société ont fait mieux que le marché l’année suivante <strong>{pct(reading.strongExcess)}</strong> du temps, contre{' '}
                {pct(reading.baseExcess)} pour l’ensemble des mois.
                {reading.window && reading.window.years > 0 && ` Sa fenêtre « plus bas – plus haut » s’est répétée ${reading.window.repeated} fois sur ${reading.window.years}.`}
              </p>
              <p className={`mt-1 font-medium ${reading.own ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                {reading.own
                  ? 'La saison propre aux sociétés s’est répétée : elle peut guider le choix du moment.'
                  : 'La saison propre à chaque société ne s’est pas répétée : à elle seule, elle ne dit pas quand acheter ou vendre.'}
              </p>
            </section>
          </div>
        </Card>
      )}

      {data && (
        <Card title="La saison de tout le marché">
          <p className="mb-3 text-sm text-ink-2">
            Moyenne des variations de toutes les sociétés, mois par mois.
            {marketProfile && ` Année type : plus bas fin ${MONTHS[marketProfile.buy - 1].toLowerCase()}, plus haut fin ${MONTHS[marketProfile.sell - 1].toLowerCase()}.`}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12" aria-label="Mois du marché">
            {data.market.months.map((m) => (
              <div key={m.month} className="rounded-md border border-line p-2 text-center text-xs">
                <p className="font-medium">{MONTHS_SHORT[m.month - 1]}</p>
                <p className="mt-0.5 tabular-nums">{signed(m.median)}</p>
                <p className="text-ink-3">{m.years > 0 ? `${m.up}/${m.years} ans` : '—'}</p>
                <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${LABELS[m.label].className}`}>{m.label === 'insuffisant' ? '—' : LABELS[m.label].text}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {data && (
        <Card title="Chaque société">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block w-56">
              <span className="mb-1 block text-xs font-medium text-ink-2">Société</span>
              <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Symbole ou nom" />
            </label>
            <div role="group" aria-label="Filtrer par conseil" className="flex gap-2">
              {(['tous', 'acheter', 'vendre', 'attendre'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={action === a}
                  onClick={() => setAction(a)}
                  className={`rounded-md border px-3 py-1.5 text-sm ${action === a ? 'border-gray-900 font-semibold dark:border-gray-100' : 'border-line text-ink-2 hover:bg-surface-2'}`}
                >
                  {a === 'tous' ? 'Tous' : a === 'acheter' ? 'Acheter' : a === 'vendre' ? 'Vendre' : 'Attendre'}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-right text-sm" aria-label="Saisonnalité par société">
              <thead>
                <tr className="border-b border-line text-xs text-ink-3">
                  <th className="py-2 pr-3 text-left font-medium">Société</th>
                  <th className="px-2 py-2 text-left font-medium">Conseil pour {MONTHS_SHORT[data.target.month - 1]}</th>
                  <th className="px-2 py-2 font-medium">Années</th>
                  <th className="px-2 py-2 text-left font-medium">Mois forts</th>
                  <th className="px-2 py-2 text-left font-medium">Mois faibles</th>
                  <th className="px-2 py-2 text-left font-medium">Plus bas habituel</th>
                  <th className="px-2 py-2 text-left font-medium">Plus haut habituel</th>
                  <th className="px-2 py-2 font-medium">Écart saisonnier</th>
                  <th className="py-2 pl-2 text-left font-medium">Dividende payé en</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => (
                  <tr key={c.company_id}>
                    <td className="py-2 pr-3 text-left">
                      <button type="button" onClick={() => setOpened({ id: c.company_id, title: `${c.symbol} — ${c.name}` })} className="font-semibold text-signal underline-offset-2 hover:underline">
                        {c.symbol}
                      </button>
                      <span className="block max-w-[14rem] truncate text-xs text-ink-3">{c.name}</span>
                    </td>
                    <td className="px-2 py-2 text-left">
                      <AdviceBadge action={c.advice?.action ?? 'attendre'} />
                    </td>
                    {c.missing ? (
                      <td colSpan={7} className="px-2 py-2 text-left text-ink-2">
                        {c.missing}.
                      </td>
                    ) : (
                      <>
                        <td className="px-2 py-2 tabular-nums">{c.years_covered}</td>
                        <td className="px-2 py-2 text-left text-emerald-700 dark:text-emerald-400">{monthList(c.strong)}</td>
                        <td className="px-2 py-2 text-left text-red-700 dark:text-red-400">{monthList(c.weak)}</td>
                        <td className="px-2 py-2 text-left">{c.profile ? `fin ${MONTHS_SHORT[c.profile.buy - 1]}` : '—'}</td>
                        <td className="px-2 py-2 text-left">{c.profile ? `fin ${MONTHS_SHORT[c.profile.sell - 1]}` : '—'}</td>
                        <td className="px-2 py-2 tabular-nums">{c.profile ? `${fmt(c.profile.gain, 1)} pts` : '—'}</td>
                        <td className="py-2 pl-2 text-left text-ink-2">{monthList(c.dividend_months)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="py-4 text-sm text-ink-2">Aucune société ne correspond.</p>}
          </div>
        </Card>
      )}

      {opened && <CompanyModal companyId={opened.id} title={opened.title} onClose={() => setOpened(null)} />}
    </div>
  )
}
