import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QueryState } from '../components/QueryState'
import { ChartAiAnalysis } from '../components/ChartAiAnalysis'
import { ExceptionalMark, LeaderCheckup, LeaderFilterBar, SignalMark } from '../components/SectorLeaderParts'
import { LeaderAccountsModal } from '../components/LeaderAccountsModal'
import { LeadersExport } from '../components/LeadersExport'
import { SectorLeaderHistory } from '../components/SectorLeaderHistory'
import { Card, InfoPanel, Input, Table, Tabs } from '../components/ui'
import { callApi } from '../lib/apiClient'
import { fmt, fmtCompact, todayIso } from '../lib/format'
import { withAccounts, type AccountsOverview } from '../lib/leaderAccounts'
import { columnsFor, display, exitText, percent } from '../lib/leaderColumns'
import { EXCEPTIONAL_YIELD, LIMIT_WINDOW, PARTICIPATION_PERCENT, withInsights } from '../lib/leaderInsights'
import { NO_FILTERS, applyFilters, withScreening } from '../lib/leaderScreening'
import type { CompositeScoreRow, LimitStreaks, LiquidityExit, ScreenerRow, ValuationOverview } from '../lib/types'
import { usePeriod } from '../lib/usePeriod'
import {
  CRITERIA,
  criterionValue,
  groupBySector,
  isScore,
  isThinlyTraded,
  leaderAnalysisParameters,
  rankCompanies,
  sectorLeaderIds,
  withoutFundamentals,
  withPeriod,
  type LeaderCompany,
  type LeaderCriterion,
  type PeriodPerformance,
  type SectorGroup,
  type SectorLeadersOverview,
} from '../lib/sectorLeaders'

/** L'écran relit le classement chaque minute ; les cours, eux, arrivent à chaque passage de la tâche planifiée. */
const REFRESH_MS = 60_000

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

function dateTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}

/** Repère discret, expliqué par la légende au-dessus des secteurs. */
function ThinMark() {
  return (
    <span
      role="img"
      aria-label="Peu échangé"
      title="Peu échangé : le cours bouge sur très peu de transactions, et le titre peut être difficile à acheter ou à revendre."
      className="inline-grid h-4 w-4 place-items-center rounded-full bg-amber-100 text-[11px] font-bold leading-none text-amber-800 dark:bg-amber-950 dark:text-amber-300"
    >
      !
    </span>
  )
}

function CompanyLink({ company }: { company: LeaderCompany }) {
  return (
    <Link to={`/company?symbol=${company.symbol}`} title={company.name} className="font-semibold text-ink underline-offset-2 hover:underline">
      {company.symbol}
    </Link>
  )
}

export function SectorLeaders() {
  const [view, setView] = useState('now')
  const [criterion, setCriterion] = useState<LeaderCriterion>('score')
  const [filters, setFilters] = useState(NO_FILTERS)
  const [amount, setAmount] = useState(1_000_000)
  const query = useQuery({
    queryKey: ['sector-leaders'],
    queryFn: () => callApi<SectorLeadersOverview>('api_sector_leaders.php', 'overview'),
    refetchInterval: REFRESH_MS,
  })

  // Période commune à toute l'application (mémorisée d'un écran à l'autre).
  const { startDate, setStartDate, endDate, setEndDate } = usePeriod()
  const validPeriod = startDate.length === 10 && endDate.length === 10 && startDate >= '1990' && startDate < endDate
  const custom = criterion === 'custom'
  // Mêmes calculs que l'écran Screener : un titre y a exactement le même signal et le même score.
  const screeningOptions = { enabled: view === 'now' && validPeriod, refetchInterval: REFRESH_MS, placeholderData: keepPreviousData }
  const screenerQuery = useQuery({
    queryKey: ['sector-leaders-screener', startDate, endDate],
    queryFn: () => callApi<ScreenerRow[]>('api_screener.php', 'screen', { start_date: startDate, end_date: endDate }),
    ...screeningOptions,
  })
  const compositeQuery = useQuery({
    queryKey: ['sector-leaders-composite', startDate, endDate],
    queryFn: () => callApi<CompositeScoreRow[]>('api_composite_score.php', 'compute', { start_date: startDate, end_date: endDate }),
    ...screeningOptions,
  })
  const composite = criterion === 'composite'
  // Mêmes calculs que l'écran « Analyses BRVM ».
  const insightOptions = { enabled: view === 'now', refetchInterval: REFRESH_MS, placeholderData: keepPreviousData }
  const valuationQuery = useQuery({
    queryKey: ['valuation-overview'],
    queryFn: () => callApi<ValuationOverview>('api_market_insights.php', 'valuation_overview', {}),
    enabled: view === 'now',
  })
  const limitsQuery = useQuery({
    queryKey: ['limit-streaks', LIMIT_WINDOW],
    queryFn: () => callApi<LimitStreaks>('api_market_insights.php', 'limit_streaks', { sessions: LIMIT_WINDOW }),
    ...insightOptions,
  })
  const exitQuery = useQuery({
    queryKey: ['liquidity-exit', amount, PARTICIPATION_PERCENT],
    queryFn: () => callApi<LiquidityExit>('api_market_insights.php', 'liquidity_exit', { amount, participation_percent: PARTICIPATION_PERCENT }),
    ...insightOptions,
  })
  // Mêmes comptes que l'onglet « Fondamentaux » du tableau de bord ; relus à chaque retour sur l'écran.
  const accountsQuery = useQuery({
    queryKey: ['sector-leaders-accounts'],
    queryFn: () => callApi<AccountsOverview>('api_sector_leaders.php', 'accounts'),
    enabled: view === 'now',
    staleTime: 0,
    placeholderData: keepPreviousData,
  })
  const price = criterion === 'price'
  // Une seule erreur affichée à la fois : les autres blocs restent utilisables sans ces données.
  const failedInsight = [valuationQuery, limitsQuery, exitQuery].find((q) => q.error)
  const periodQuery = useQuery({
    queryKey: ['sector-leaders-period', startDate, endDate],
    queryFn: () => callApi<PeriodPerformance>('api_sector_leaders.php', 'period', { start_date: startDate, end_date: endDate }),
    enabled: custom && validPeriod,
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  })
  // Rien à montrer tant que la période saisie n'est pas mesurable : garder l'ancien classement tromperait.
  const period = custom && validPeriod && !periodQuery.error ? periodQuery.data : undefined

  const data = query.data
  const rated = useMemo(() => withAccounts(data?.companies ?? [], accountsQuery.data), [data, accountsQuery.data])
  const companies = withInsights(
    withScreening(withPeriod(rated, period), screenerQuery.data, compositeQuery.data),
    valuationQuery.data,
    limitsQuery.data,
    exitQuery.data,
  )
  const blocked = companies.filter((c) => c.insights?.limit)
  const kept = applyFilters(companies, filters)
  // Le score composite dépend de la période : sans période valable, ne rien classer plutôt que garder l'ancien.
  const ranked = composite && !validPeriod ? [] : rankCompanies(kept, criterion)
  const sectors = groupBySector(ranked, criterion)
  const filtered = Object.values(filters).some(Boolean)
  const best = ranked[0]
  const leaderIds = sectorLeaderIds(sectors)
  const leaderScores = (compositeQuery.data ?? []).filter((r) => leaderIds.includes(r.company_id))
  const usesFundamentals = criterion === 'fundamentals' || criterion === 'combined'
  const unrated = usesFundamentals ? withoutFundamentals(kept) : []
  const criterionLabel = CRITERIA.find((c) => c.value === criterion)!.label

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold">Leaders par secteur</h2>
        <p className="text-sm text-ink-3">
          La société la plus performante de chaque secteur, recalculée à chaque synchronisation des cours.
          {data?.computed_at && ` Dernier calcul : ${dateTime(data.computed_at)}.`}
        </p>
      </div>

      <LeadersExport criterion={criterion} filters={filters} amount={amount} />

      <Tabs tabs={[{ id: 'now', label: 'Classement actuel' }, { id: 'history', label: 'Historique' }]} active={view} onChange={setView} />

      {view === 'history' ? <SectorLeaderHistory /> : (
      <>
      <InfoPanel>
        <p>
          <strong>Note de Bourse</strong> : la part des autres titres de la cote que la société bat, de 0 à 100. Elle mélange quatre
          durées : la séance (20 %), 5 séances (20 %), 1 mois (30 %) et 3 mois (30 %). Une hausse d’un seul jour ne suffit donc pas pour mener.
        </p>
        <p>
          Les performances comprennent les dividendes nets versés. La note se calcule sur toute la cote : elle se compare d’un secteur à
          l’autre. Les titres suspendus ne sont pas classés, et une société cotée depuis moins d’un mois n’a pas de note.
        </p>
        <p>
          <strong>Fondamentaux</strong> : la santé de l’entreprise, d’après ses derniers comptes annuels et le bulletin officiel. La note mélange
          la rentabilité ou ROE (25 %), l’évolution du bénéfice (20 %) et du chiffre d’affaires (10 %), le PER (15 %), le rendement du dividende
          (10 %) et la solidité (20 %) : dette nette (10 %), autonomie (5 %) et liquidité (5 %). Un PER bas et une dette nette faible sont mieux
          notés. La solidité d’une banque n’est pas notée : son bilan est fait de dépôts et de crédits. Quand un élément manque, les autres prennent sa part.
          Après une année de perte, l’évolution du bénéfice n’a pas de sens en % : un bénéfice retrouvé compte comme une évolution moyenne, une
          nouvelle perte comme la pire. Une société en perte n’a pas de PER : elle reçoit la plus mauvaise valeur sur ce critère.
          « ! exceptionnel » signale un gain exceptionnel qui dépasse le quart du résultat net : la note n’est pas corrigée, lis-la avec prudence. Des comptes de plus de 18 mois ne sont pas notés.
        </p>
        <p>
          <strong>Mêmes comptes que le tableau de bord</strong> : les chiffres sont ceux de l’onglet « Fondamentaux » de chaque société, avec les
          lignes ajoutées et tes corrections. Les résultats parus depuis le dernier exercice sont affichés pour t’aider à décider, mais ne
          comptent pas dans la note. Clique sur l’année, dans la colonne « Comptes », pour voir les ratios et le rapport.
        </p>
        <p>
          <strong>Bourse + fondamentaux</strong> : la moyenne des deux notes. Elle fait ressortir les sociétés solides dont le cours monte aussi.
        </p>
        <p>
          <strong>Score composite</strong> : la note de l’écran <Link to="/screener" className="font-medium text-signal underline-offset-2 hover:underline">Screener</Link>, avec les mêmes chiffres.
          Elle réunit six dimensions : fondamental (30 %), technique (25 %), momentum (15 %), liquidité, prix par rapport au secteur et
          stabilité (10 % chacune). Vérifie la couverture : un score calculé sur 60 % des données est moins fiable qu’un score complet.
        </p>
        <p>
          <strong>Prix attractif</strong> : 100 = bon marché, 0 = cher. C’est la moyenne du PER et du rendement comparés au passé du titre, et
          du prix comparé au secteur, d’après le bulletin officiel{valuationQuery.data?.last_date && ` du ${longDate(valuationQuery.data.last_date)}`}. Un rendement de plus de {EXCEPTIONAL_YIELD} % est ignoré : il vient d’un
          dividende exceptionnel. Un prix bas n’est pas toujours une bonne affaire, le marché attend peut-être une baisse des bénéfices.
        </p>
        <p>
          <strong>Temps pour revendre</strong> : le nombre de séances pour revendre ton montant en ne prenant que {PARTICIPATION_PERCENT} % des échanges d’une
          séance ordinaire. <strong>Limite de ±7,5 %</strong> : un cours ne peut pas bouger plus en une séance ; quand il la touche, le
          mouvement n’est peut-être pas fini. Le détail est dans l’écran{' '}
          <Link to="/market-insights" className="font-medium text-signal underline-offset-2 hover:underline">Analyses BRVM</Link>.
        </p>
        <p>
          <strong>Points forts et points à surveiller</strong> : sous chaque secteur, ce qui conforte la première place et ce qui doit
          alerter. Une société peut mener son secteur et être chère, peu échangée ou avoir déjà beaucoup monté.
        </p>
        <p>
          <strong>Filtres</strong> : ils se cumulent, et les rangs sont refaits entre les sociétés restantes. Le leader affiché est alors le
          meilleur parmi celles qui passent les filtres. Les notes, elles, ne changent pas.
        </p>
        <p>
          <strong>Entre deux dates</strong> : mesure la performance sur la période de ton choix. Si une date tombe un jour sans bourse, la
          séance utilisée est affichée. Une société sans cours sur toute la période n’est pas classée.
        </p>
        <p>Une bonne performance passée ne dit pas ce que fera le cours demain : c’est un point de départ pour étudier la société.</p>
      </InfoPanel>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div role="group" aria-label="Classer selon" className="flex flex-wrap gap-1.5">
          {CRITERIA.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={criterion === c.value}
              onClick={() => setCriterion(c.value)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                criterion === c.value ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface text-ink-2 hover:text-ink'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <LeaderFilterBar
        filters={filters}
        onChange={setFilters}
        sectors={[...new Set(companies.map((c) => c.sector).filter((s) => s !== null))].sort((a, b) => a.localeCompare(b))}
        technicalReady={!!screenerQuery.data && !!compositeQuery.data}
        amount={amount}
        onAmountChange={setAmount}
        kept={kept.length}
        total={companies.length}
      />

      {(custom || composite) && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg border border-line bg-surface p-4 shadow-sm">
          <label className="w-40">
            <span className="mb-1 block text-sm font-medium">Du</span>
            <Input type="date" value={startDate} max={endDate || todayIso()} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="w-40">
            <span className="mb-1 block text-sm font-medium">Au</span>
            <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <p className="min-w-60 flex-1 text-sm text-ink-3" role="status">
            {!validPeriod
              ? 'Choisis une date de début antérieure à la date de fin.'
              : composite
                ? 'Le score composite compare la performance du titre à celle de l’indice sur cette période.'
                : period &&
                `Mesuré de la clôture du ${longDate(period.start_session)} à celle du ${longDate(period.end_session)}, dividendes inclus.${
                  period.not_listed.length ? ` Pas de cours sur toute la période, donc non classé : ${period.not_listed.join(', ')}.` : ''
                }`}
          </p>
        </div>
      )}

      <QueryState query={query} title="Leaders par secteur" loadingLabel="Chargement du classement…" />
      {custom && validPeriod && <QueryState query={periodQuery} title="Période" loadingLabel="Calcul de la période…" />}
      {(composite || screenerQuery.error || compositeQuery.error) && validPeriod && (
        <QueryState query={compositeQuery.error || composite ? compositeQuery : screenerQuery} title="Signal et score composite" loadingLabel="Calcul du score composite…" />
      )}
      {accountsQuery.error && <QueryState query={accountsQuery} title="Comptes des sociétés" loadingLabel="Chargement des comptes…" />}
      {failedInsight && <QueryState query={failedInsight} title="Prix, limites et revente" loadingLabel="Chargement des analyses BRVM…" />}
      {price && valuationQuery.isLoading && <QueryState query={valuationQuery} title="Prix" loadingLabel="Chargement des valorisations…" />}
      {data && !best && !(price && valuationQuery.isLoading) && !(composite && (!validPeriod || compositeQuery.isLoading || compositeQuery.error)) && !(custom && (!validPeriod || periodQuery.isLoading || periodQuery.error)) && <p className="text-sm text-ink-3">Aucune société à classer avec ces critères.</p>}

      {best && (
        <section aria-label="Meilleure société de la cote" className="hero px-6 py-7 md:px-9">
          <p className="text-xs font-semibold text-[#ecece8]/75">{price ? 'Le prix le plus attractif' : usesFundamentals || composite ? 'La mieux notée' : 'La plus performante'} {filtered ? 'parmi les sociétés filtrées' : 'de la cote'} · {period ? `du ${longDate(period.start_session)} au ${longDate(period.end_session)}` : criterionLabel}</p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
            <div>
              <Link to={`/company?symbol=${best.symbol}`} className="text-4xl font-bold tracking-tight text-white underline-offset-4 hover:underline">
                {best.symbol}
              </Link>
              <p className="mt-1 text-[15px] text-[#ecece8]/75">
                {best.name} · {best.sector ?? 'Sans secteur'} · {period && best.period ? `${fmt(best.period.start_price, 0)} → ${fmt(best.period.end_price, 0)} FCFA` : `${fmt(best.close_price, 0)} FCFA`}
              </p>
            </div>
            <div className="text-4xl font-bold tabular-nums tracking-tight text-[#c6f03a]">{display(best, criterion)}</div>
          </div>
          {best.screening && (
            <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-2 border-t border-white/15 pt-4 text-sm">
              {[
                ['Signal', best.screening.signal_label],
                ['RSI', fmt(best.screening.rsi, 0)],
                ['Liquidité', best.liquidity ?? '—'],
                [`Revente de ${fmtCompact(amount)} FCFA`, exitText(best)],
                ...(composite || best.screening.composite === null ? [] : [['Score composite', `${fmt(best.screening.composite, 0)} / 100`]]),
              ].map(([label, value]) => (
                <div key={label} className="flex gap-2">
                  <dt className="text-[#ecece8]/75">{label}</dt>
                  <dd className="font-semibold text-white">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {isThinlyTraded(best) && (
            <p className="mt-4 text-sm text-[#f5b544]">Titre peu échangé : vérifie qu’il y a des acheteurs et des vendeurs avant de t’y fier.</p>
          )}
        </section>
      )}

      {ranked.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-3">
          {ranked.some((c) => c.screening) && (
            <span>
              Signal technique : <span className="text-emerald-600 dark:text-emerald-400">▲</span> achat, ■ neutre, <span className="text-red-600 dark:text-red-400">▼</span> vente.
            </span>
          )}
          {ranked.some(isThinlyTraded) && <span className="inline-flex items-center gap-2"><ThinMark /> Titre peu échangé : son cours bouge sur très peu de transactions.</span>}
        </p>
      )}

      {blocked.length > 0 && (
        <p className="text-sm text-ink-3">
          À la limite de ±7,5 % à la dernière séance :{' '}
          {blocked.map((c, i) => (
            <span key={c.company_id}>
              {i > 0 && ', '}
              <CompanyLink company={c} /> ({c.insights!.limit!.direction === 'up' ? 'hausse' : 'baisse'})
            </span>
          ))}
          . La vraie variation peut continuer à la séance suivante.
        </p>
      )}

      {price && valuationQuery.data && ranked.length < kept.length && (
        <p className="text-sm text-ink-3">
          Non classées, faute de PER (société en perte) ou d’assez d’historique : {kept.filter((c) => criterionValue(c, 'price') === null).map((c) => c.symbol).sort().join(', ')}.
        </p>
      )}

      {unrated.length > 0 && (
        <p className="text-sm text-ink-3">
          Non classées : {unrated.map((u) => `${u.symbol} (${u.reason})`).join(', ')}. Pour les noter, analyse leurs derniers comptes annuels depuis l’écran{' '}
          <Link to="/reports" className="font-medium text-signal underline-offset-2 hover:underline">Rapports</Link>.
        </p>
      )}

      <div className={`grid gap-4 ${criterion === 'fundamentals' || composite || price ? '' : 'min-[1400px]:grid-cols-2'}`}>
        {sectors.map((group) => (
          <SectorCard key={group.name} group={group} criterion={criterion} />
        ))}
      </div>

      {leaderScores.length > 0 && (
        <Card title="Faire analyser les leaders affichés par l’IA">
          <p className="text-sm text-ink-3">
            L’IA reçoit le score composite et ses six dimensions pour {leaderScores.length > 1 ? `les ${leaderScores.length} sociétés` : 'la société'} en tête : {leaderScores.map((r) => r.symbol).join(', ')}.
          </p>
          <ChartAiAnalysis
            chartType="composite_score"
            parameters={leaderAnalysisParameters(startDate, endDate, criterion, leaderIds)}
            data={leaderScores}
            companyIdsForReports={leaderIds}
          />
        </Card>
      )}

      {data && (
        <Card title="Derniers changements de leader (note de Bourse)">
          {data.changes.length === 0 ? (
            <p className="text-sm text-ink-3">Aucun changement depuis le début du suivi.</p>
          ) : (
            <Table headers={['Quand', 'Secteur', 'Nouveau leader', 'Remplace', 'Note']}>
              {data.changes.map((change) => (
                <tr key={change.id}>
                  <td className="whitespace-nowrap px-3 py-2">{dateTime(change.changed_at)}</td>
                  <td className="px-3 py-2">{change.sector ?? 'Toute la cote'}</td>
                  <td className="px-3 py-2 font-semibold">{change.symbol}</td>
                  <td className="px-3 py-2 text-ink-3">{change.previous_symbol}</td>
                  <td className="px-3 py-2">{fmt(change.score, 1)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      </>
      )}
    </div>
  )
}

const COLLAPSED = 3

function SectorCard({ group, criterion }: { group: SectorGroup; criterion: LeaderCriterion }) {
  const [open, setOpen] = useState(false)
  const [accountsId, setAccountsId] = useState<number | null>(null)
  const detailed = group.companies.find((c) => c.company_id === accountsId)
  const columns = columnsFor(criterion)
  const shown = open ? group.companies : group.companies.slice(0, COLLAPSED)
  const median = isScore(criterion) ? fmt(group.median, 1) : percent(group.median)

  return (
    <section aria-label={group.name} className="min-w-0 rounded-lg border border-line bg-surface p-4 shadow-sm md:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{group.name}</h3>
        <span className="text-xs text-ink-3">
          {group.companies.length > 1 ? `${group.companies.length} sociétés · médiane ${median}` : 'Une seule société : rien à comparer'}
        </span>
      </div>
      <LeaderCheckup company={group.companies[0]} onOpenAccounts={() => setAccountsId(group.companies[0].company_id)} />
      <div className="overflow-x-auto">
        <table className="w-full text-right text-[13px]">
          <thead>
            <tr className="border-b border-line text-xs text-ink-3">
              <th className="py-2 pr-3 text-left font-medium">Société</th>
              {columns.map((c) => (
                <th key={c.label} title={c.title} className={`whitespace-nowrap px-1.5 py-2 font-medium last:pr-1 ${c.className ?? ''}`}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((company, index) => (
              <tr key={company.company_id} className={index === 0 ? 'bg-signal-soft' : ''}>
                <td className="whitespace-nowrap py-2 pl-2 pr-3 text-left">
                  <span className="mr-2 inline-block w-4 text-xs text-ink-3">{index + 1}</span>
                  <CompanyLink company={company} />
                  <span className="ml-1.5"><SignalMark company={company} /></span>
                  {isThinlyTraded(company) && <span className="ml-1.5"><ThinMark /></span>}
                  {(criterion === 'fundamentals' || criterion === 'combined') && <span className="ml-1.5"><ExceptionalMark company={company} /></span>}
                </td>
                {columns.map((c) => (
                  <td key={c.label} className={`whitespace-nowrap px-1.5 py-2 last:pr-1 ${c.className ?? ''} ${c.criterion === criterion ? 'font-semibold' : ''} ${c.color?.(company) ?? ''}`}>
                    {c.opensAccounts && company.accounts ? (
                      <button type="button" onClick={() => setAccountsId(company.company_id)} aria-label={`Voir les comptes ${c.value(company)} de ${company.symbol}`} className="font-medium text-signal underline underline-offset-2">
                        {c.value(company)}
                      </button>
                    ) : c.value(company)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {group.companies.length > COLLAPSED && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-3 text-sm font-medium text-signal underline-offset-2 hover:underline">
          {open ? 'Réduire' : `Voir les ${group.companies.length} sociétés`}
        </button>
      )}
      {detailed && <LeaderAccountsModal company={detailed} onClose={() => setAccountsId(null)} />}
    </section>
  )
}
