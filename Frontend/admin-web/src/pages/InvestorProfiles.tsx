import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QueryState } from '../components/QueryState'
import { Card, InfoPanel, Table } from '../components/ui'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import {
  PROFILE_FIGURES,
  otherProfiles,
  type InvestorProfile,
  type InvestorProfilesOverview,
  type ProfileCompanyFigures,
  type ProfileKey,
  type ProfileMatch,
} from '../lib/investorProfiles'

/** L'écran relit les propositions chaque minute ; elles sont recalculées à chaque synchronisation des cours. */
const REFRESH_MS = 60_000
const STORAGE_KEY = 'brvm_investor_profile'

function dateTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}

export function InvestorProfiles() {
  const [chosen, setChosen] = useState(() => localStorage.getItem(STORAGE_KEY))
  const query = useQuery({
    queryKey: ['investor-profiles'],
    queryFn: () => callApi<InvestorProfilesOverview>('api_investor_profiles.php', 'overview'),
    refetchInterval: REFRESH_MS,
  })
  const data = query.data
  const profile = data?.profiles.find((p) => p.key === chosen) ?? data?.profiles[0]

  function choose(key: ProfileKey) {
    setChosen(key)
    localStorage.setItem(STORAGE_KEY, key)
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold">Profils d’investisseur</h2>
        <p className="text-sm text-ink-3">
          Choisis ce que tu recherches : l’application propose les sociétés de la BRVM qui s’en rapprochent le plus.
          {data?.computed_at && ` Dernier calcul : ${dateTime(data.computed_at)}.`}
        </p>
      </div>

      <InfoPanel>
        <p>
          Les chiffres sont ceux de l’écran <Link to="/sector-leaders" className="font-medium text-signal underline-offset-2 hover:underline">Leaders par secteur</Link>.
          Chaque profil leur donne une importance différente : la même société peut convenir à une rente et pas au trading. Tout est recalculé
          à chaque synchronisation des cours.
        </p>
        <p>
          <strong>Conditions</strong> : chaque profil commence par écarter les sociétés qui ne lui conviennent pas, même bien notées. La raison
          est toujours affichée. <strong>Note</strong> : les autres reçoivent une note de 0 à 100, selon les critères du profil.
        </p>
        {data && (
          <p>
            <strong>Proposition</strong> : les {data.limits.picks} meilleures notes au plus, avec {data.limits.per_sector} sociétés par secteur au
            maximum pour ne pas tout miser au même endroit, et une note d’au moins {data.limits.min_score}. Une société déjà proposée ne perd sa
            place que si une autre la dépasse nettement.
          </p>
        )}
        <p>
          <strong>Dividendes</strong> : la régularité est jugée sur 3 ans, car les bulletins enregistrés dans l’application commencent en 2024.
          Pour une rente, vérifie aussi les années précédentes.
        </p>
        <p>C’est une aide au choix, calculée par des règles fixes. Elle ne connaît ni ton budget ni ta situation, et ne remplace pas un conseiller.</p>
      </InfoPanel>

      <QueryState query={query} title="Profils d’investisseur" loadingLabel="Chargement des profils…" />

      {data && profile && (
        <>
          <div role="group" aria-label="Choisir un profil" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.profiles.map((p) => (
              <ProfileButton key={p.key} profile={p} active={p.key === profile.key} symbols={selectedSymbols(p, data.companies)} onClick={() => choose(p.key)} />
            ))}
          </div>
          <ProfileDetail key={profile.key} profile={profile} data={data} />
          <Changes data={data} profile={profile} />
        </>
      )}
    </div>
  )
}

function selectedSymbols(profile: InvestorProfile, companies: ProfileCompanyFigures[]): string[] {
  return profile.companies.filter((m) => m.selected).map((m) => companies.find((c) => c.company_id === m.company_id)!.symbol)
}

function ProfileButton({ profile, active, symbols, onClick }: { profile: InvestorProfile; active: boolean; symbols: string[]; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex flex-col gap-2 rounded-lg border p-4 text-left shadow-sm transition-colors ${
        active ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface hover:border-gray-300 dark:hover:border-gray-700'
      }`}
    >
      <span className="text-base font-semibold">{profile.label}</span>
      <span className={`text-sm ${active ? 'opacity-80' : 'text-ink-2'}`}>{profile.goal}</span>
      <span className={`mt-auto pt-1 text-xs font-medium ${active ? 'opacity-80' : 'text-ink-3'}`}>{symbols.length > 0 ? symbols.join(' · ') : 'Aucune société pour le moment'}</span>
    </button>
  )
}

function ProfileDetail({ profile, data }: { profile: InvestorProfile; data: InvestorProfilesOverview }) {
  const figures = new Map(data.companies.map((c) => [c.company_id, c]))
  const picks = profile.companies.filter((m) => m.selected)
  const others = profile.companies.filter((m) => m.score !== null && !m.selected)
  const refused = profile.companies.filter((m) => m.score === null).sort((a, b) => figures.get(a.company_id)!.symbol.localeCompare(figures.get(b.company_id)!.symbol))
  const weights = Object.entries(profile.weights).sort((a, b) => b[1] - a[1])

  return (
    <>
      <section aria-label={`Profil ${profile.label}`} className="rounded-lg border border-line bg-surface p-4 shadow-sm md:p-5">
        <h3 className="text-lg font-semibold">{profile.label}</h3>
        <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-2"><dt className="text-ink-3">Durée conseillée</dt><dd className="font-medium">{profile.horizon}</dd></div>
          <div className="flex gap-2"><dt className="text-ink-3">Risque</dt><dd className="font-medium">{profile.risk}</dd></div>
        </dl>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <h4 className="mb-1.5 text-sm font-semibold">Conditions pour être accepté</h4>
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
              {profile.rules.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
          </div>
          <div>
            <h4 className="mb-1.5 text-sm font-semibold">Ce qui compte dans la note</h4>
            <ul className="space-y-1 text-sm text-ink-2">
              {weights.map(([key, weight]) => (
                <li key={key} className="flex justify-between gap-4 border-b border-line pb-1 last:border-0">
                  <span>{data.part_labels[key]}</span>
                  <span className="font-medium tabular-nums">{weight} %</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {picks.length === 0 ? (
        <p className="text-sm text-ink-3">Aucune société ne convient assez bien à ce profil aujourd’hui. Mieux vaut attendre que forcer un choix.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {picks.map((match, i) => (
            <PickCard
              key={match.company_id}
              position={i + 1}
              match={match}
              company={figures.get(match.company_id)!}
              profile={profile}
              partLabels={data.part_labels}
              also={otherProfiles(data.profiles, profile.key, match.company_id)}
            />
          ))}
        </div>
      )}

      {others.length > 0 && (
        <Card title={`Autres sociétés acceptées (${others.length})`}>
          <Table headers={['Rang', 'Société', 'Secteur', 'Note', ...PROFILE_FIGURES[profile.key].map((f) => f.label), 'À surveiller']}>
            {others.map((m) => {
              const company = figures.get(m.company_id)!
              return (
                <tr key={m.company_id}>
                  <td className="px-3 py-2 text-ink-3">{m.rank}</td>
                  <td className="px-3 py-2"><CompanyLink company={company} /></td>
                  <td className="whitespace-nowrap px-3 py-2">{company.sector ?? '—'}</td>
                  <td className="px-3 py-2 font-semibold tabular-nums">{fmt(m.score, 0)}</td>
                  {PROFILE_FIGURES[profile.key].map((f) => <td key={f.label} className="whitespace-nowrap px-3 py-2 tabular-nums">{f.value(company)}</td>)}
                  <td className="min-w-56 px-3 py-2 text-ink-3">{m.warnings.join(', ') || '—'}</td>
                </tr>
              )
            })}
          </Table>
        </Card>
      )}

      {refused.length > 0 && (
        <details className="rounded-lg border border-line bg-surface shadow-sm">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold md:px-5">Sociétés écartées pour ce profil, et pourquoi ({refused.length})</summary>
          <ul className="grid gap-x-8 gap-y-1.5 px-4 pb-4 text-sm md:grid-cols-2 md:px-5">
            {refused.map((m) => (
              <li key={m.company_id}>
                <CompanyLink company={figures.get(m.company_id)!} /> <span className="text-ink-3">: {m.excluded_reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

function CompanyLink({ company }: { company: ProfileCompanyFigures }) {
  return (
    <Link to={`/company?symbol=${company.symbol}`} title={company.name} className="font-semibold text-ink underline-offset-2 hover:underline">
      {company.symbol}
    </Link>
  )
}

function PickCard({ position, match, company, profile, partLabels, also }: {
  position: number
  match: ProfileMatch
  company: ProfileCompanyFigures
  profile: InvestorProfile
  partLabels: Record<string, string>
  also: string[]
}) {
  return (
    <section aria-label={company.symbol} className="flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-surface p-4 shadow-sm md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg"><span className="mr-2 text-sm text-ink-3">{position}</span><CompanyLink company={company} /></p>
          <p className="text-sm text-ink-3">{company.name} · {company.sector ?? 'Sans secteur'} · {fmt(company.close_price, 0)} FCFA</p>
        </div>
        <p className="shrink-0 text-2xl font-bold tabular-nums">{fmt(match.score, 0)}<span className="text-sm font-medium text-ink-3"> / 100</span></p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        {PROFILE_FIGURES[profile.key].map((f) => (
          <div key={f.label} title={f.title}>
            <dt className="text-xs text-ink-3">{f.label}</dt>
            <dd className="font-medium tabular-nums">{f.value(company)}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 text-sm">
        {match.strengths.length > 0 && (
          <p><span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ Pourquoi elle :</span> {match.strengths.map((key) => partLabels[key].charAt(0).toLowerCase() + partLabels[key].slice(1)).join(', ')}.</p>
        )}
        {match.warnings.length > 0 && (
          <p><span className="font-semibold text-amber-600 dark:text-amber-400">! À surveiller :</span> {match.warnings.join(', ')}.</p>
        )}
        {also.length > 0 && <p className="text-ink-3">Proposée aussi pour : {also.join(', ')}.</p>}
      </div>
    </section>
  )
}

function Changes({ data, profile }: { data: InvestorProfilesOverview; profile: InvestorProfile }) {
  const changes = data.changes.filter((c) => c.profile === profile.key)
  return (
    <Card title={`Entrées et sorties récentes, profil ${profile.label}`}>
      {changes.length === 0 ? (
        <p className="text-sm text-ink-3">Aucun changement depuis le début du suivi.</p>
      ) : (
        <Table headers={['Quand', 'Société', 'Mouvement', 'Note', 'Raison']}>
          {changes.map((c) => (
            <tr key={c.id}>
              <td className="whitespace-nowrap px-3 py-2">{dateTime(c.changed_at)}</td>
              <td className="px-3 py-2 font-semibold">{c.symbol}</td>
              <td className="px-3 py-2">{c.entered ? 'Entrée' : 'Sortie'}</td>
              <td className="px-3 py-2">{fmt(c.score, 0)}</td>
              <td className="px-3 py-2 text-ink-3">{c.reason ?? '—'}</td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  )
}
