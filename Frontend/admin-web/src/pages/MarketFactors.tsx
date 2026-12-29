import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import { errorMessage } from '../lib/toast'
import type { FactorExposure, FactorPressure, FactorSeriesStats, MarketFactor, MarketFactorHistory, MarketFactorsOverview, MarketFactorsRefresh, MarketNewsItem } from '../lib/types'
import { useCompanies } from '../lib/useCompanies'
import { pct, toneFor } from '../components/company/dashboardFormat'
import { FactorChart, FactorRole, NewsLink, NewsList, ObservedLink, PressureBadge } from '../components/MarketFactorParts'
import { QueryState } from '../components/QueryState'
import { Button, Card, InfoPanel, SearchableSelect, Select, StatTile, Table, Tabs } from '../components/ui'

const TABS = [
  { id: 'facteurs', label: 'Facteurs' },
  { id: 'societes', label: 'Sociétés exposées' },
  { id: 'historique', label: 'Historique & statistiques' },
  { id: 'actualite', label: 'Actualité' },
]

const REFRESH_LABELS: Record<string, string> = {
  dollar: 'Dollar (BCE)',
  matieres_premieres: 'Matières premières (Banque mondiale)',
  taux_bceao: 'Taux BCEAO',
  sika_finance: 'Sika Finance',
  financial_afrik: 'Financial Afrik',
}

/** Les pressions qui appellent une décision passent avant les situations stables. */
const PRESSURE_ORDER: FactorPressure[] = ['defavorable', 'favorable', 'a_surveiller', 'neutre', 'inconnu']

function frDate(iso: string | null) {
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'
}

function frMonth(iso: string | null) {
  return iso ? `${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'
}

function Change({ value }: { value: number | null }) {
  const tone = toneFor(value)
  const className = tone === 'positive' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'negative' ? 'text-red-600 dark:text-red-400' : ''
  return <span className={`tabular-nums ${className}`}>{pct(value, 1)}</span>
}

/** Ce qui se passe hors de la BRVM et finit dans les cours : matières premières, dollar, taux, presse. */
export function MarketFactors() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const active = TABS.some((t) => t.id === requested) ? requested! : TABS[0].id
  const queryClient = useQueryClient()

  const overview = useQuery({
    queryKey: ['market-factors-overview'],
    queryFn: () => callApi<MarketFactorsOverview>('api_market_factors.php', 'overview', {}),
  })
  const refresh = useMutation({
    mutationFn: () => callApi<MarketFactorsRefresh>('api_market_factors.php', 'refresh', {}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['market-factors-overview'] })
      void queryClient.invalidateQueries({ queryKey: ['market-news'] })
      void queryClient.invalidateQueries({ queryKey: ['market-factor-history'] })
      void queryClient.invalidateQueries({ queryKey: ['company-market-factors'] })
    },
  })

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Facteurs de marché</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Ce qui se décide hors de la BRVM et finit dans les cours : matières premières, dollar, taux de la BCEAO, presse financière.
          </p>
        </div>
        <Button variant="secondary" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
          {refresh.isPending ? 'Relevé en cours…' : 'Actualiser les sources'}
        </Button>
      </div>

      {refresh.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">Relevé impossible : {errorMessage(refresh.error)}</p>
      )}
      {refresh.data && (
        <ul className="rounded-md border border-gray-200 px-4 py-3 text-sm dark:border-gray-800">
          {Object.entries(refresh.data).map(([source, result]) => (
            <li key={source} className={result.ok ? '' : 'text-red-600 dark:text-red-400'}>
              <strong>{REFRESH_LABELS[source] ?? source}</strong> : {result.ok ? '' : 'échec — '}{result.message}
            </li>
          ))}
        </ul>
      )}

      <Tabs tabs={TABS} active={active} onChange={(id) => setSearchParams({ tab: id }, { replace: true })} />
      {active !== 'actualite' && <QueryState query={overview} />}
      {active === 'facteurs' && overview.data && <FactorsTab data={overview.data} />}
      {active === 'societes' && overview.data && <ExposuresTab exposures={overview.data.exposures} />}
      {active === 'historique' && overview.data && <HistoryTab data={overview.data} />}
      {active === 'actualite' && <NewsTab factors={overview.data?.factors ?? []} />}
    </div>
  )
}

function FactorsTab({ data }: { data: MarketFactorsOverview }) {
  const rates = data.factors.filter((f) => f.category === 'taux')
  const dollar = data.factors.find((f) => f.code === 'USD_XOF')
  const commodities = data.factors.filter((f) => f.category === 'matiere_premiere')
  const [selectedCode, setSelectedCode] = useState<string | null>(null)
  const selected = data.factors.find((f) => f.code === selectedCode) ?? commodities[0] ?? dollar ?? null
  const exposedBy = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const e of data.exposures) map.set(e.factor_code, [...(map.get(e.factor_code) ?? []), e.symbol])
    return map
  }, [data.exposures])

  if (data.factors.every((f) => f.last_value === null)) {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Aucune valeur relevée pour l'instant. Clique sur « Actualiser les sources » pour lancer le premier relevé.
        </p>
      </Card>
    )
  }

  return (
    <>
      <InfoPanel>
        <p>
          <strong>Pourquoi ces chiffres.</strong> Une plantation vend son caoutchouc au cours mondial, un câblier achète son
          cuivre en dollars, une banque se refinance au taux de la BCEAO. Ces prix bougent avant les résultats publiés, donc
          avant que le marché ne les lise dans les comptes.
        </p>
        <p>
          <strong>En FCFA.</strong> Les matières premières sont cotées en dollars. Comme le FCFA suit l'euro, une hausse du
          dollar renchérit toute matière première pour la zone, même si son prix en dollars n'a pas bougé. La colonne
          « 3 mois en FCFA » cumule les deux effets : c'est elle qui compte pour une société de l'UEMOA.
        </p>
        <p>
          <strong>Fraîcheur.</strong> Les prix des matières premières sont des moyennes mensuelles, publiées par la Banque
          mondiale au début du mois suivant. Le dollar est relevé chaque jour ouvré, les taux de la BCEAO à chaque décision.
        </p>
      </InfoPanel>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {rates.map((rate) => (
          <StatTile
            key={rate.code}
            label={`${rate.name}${rate.last_date ? ` — depuis le ${frDate(rate.last_date)}` : ''}`}
            value={rate.last_value !== null ? `${fmt(rate.last_value)} %` : '—'}
            tooltip={rate.description ?? undefined}
          />
        ))}
        {dollar && (
          <>
            <StatTile
              label={`Dollar en FCFA — ${frDate(dollar.last_date)}`}
              value={dollar.last_value !== null ? fmt(dollar.last_value) : '—'}
              tooltip={dollar.description ?? undefined}
            />
            <StatTile
              label="Dollar, variation sur 3 mois"
              value={pct(dollar.change_3m_percent, 1)}
              tooltip="Moyenne du mois en cours comparée à celle d'il y a trois mois. Une hausse renchérit les importations et les matières premières, et gonfle les recettes des exportateurs."
            />
          </>
        )}
      </div>

      <p className="-mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {rates.slice(0, 1).map((rate) => (
          <NewsLink key={rate.code} filter="factor" value={rate.code} count={rate.news_count} label="Actualité des taux BCEAO" />
        ))}
        {dollar && <NewsLink filter="factor" value={dollar.code} count={dollar.news_count} label="Actualité du dollar" />}
      </p>

      <Card title="Taux BCEAO & change — sociétés exposées">
        <Table headers={['Facteur', 'Dernier niveau', 'Date', 'Sociétés exposées', 'Presse']}>
          {[...rates, ...(dollar ? [dollar] : [])].map((f) => (
            <tr key={f.code}>
              <td className="px-3 py-2 font-medium">{f.name}</td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                {f.last_value !== null ? `${fmt(f.last_value)} ${f.unit}` : '—'}
              </td>
              <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{frDate(f.last_date)}</td>
              <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{exposedBy.get(f.code)?.join(', ') ?? '—'}</td>
              <td className="px-3 py-2">
                <NewsLink filter="factor" value={f.code} count={f.news_count} />
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title="Matières premières">
        <Table headers={['Matière première', 'Dernier prix', 'Mois', '1 mois', '3 mois', '12 mois', '3 mois en FCFA', 'Sociétés exposées', 'Presse']}>
          {commodities.map((f) => (
            <tr
              key={f.code}
              onClick={() => setSelectedCode(f.code)}
              className={`cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-900 ${selected?.code === f.code ? 'bg-gray-50 dark:bg-gray-900' : ''}`}
            >
              <td className="px-3 py-2">
                <button type="button" className="text-left font-medium underline-offset-2 hover:underline" aria-pressed={selected?.code === f.code}>
                  {f.name}
                </button>
              </td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                {f.last_value !== null ? `${fmt(f.last_value)} ${f.unit}` : '—'}
              </td>
              <td className="px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">{frMonth(f.last_date)}</td>
              <td className="px-3 py-2"><Change value={f.change_1m_percent} /></td>
              <td className="px-3 py-2"><Change value={f.change_3m_percent} /></td>
              <td className="px-3 py-2"><Change value={f.change_12m_percent} /></td>
              <td className="px-3 py-2 font-medium"><Change value={f.change_3m_xof_percent} /></td>
              <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{exposedBy.get(f.code)?.join(', ') ?? '—'}</td>
              <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                <NewsLink filter="factor" value={f.code} count={f.news_count} />
              </td>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
          Source : Banque mondiale, « Pink Sheet » mensuelle. Clique sur une ligne pour voir sa courbe ; les statistiques et
          la comparaison avec un titre sont dans l'onglet « Historique & statistiques ».
        </p>
      </Card>

      {selected && selected.series.length > 1 && <FactorChart factor={selected} />}
    </>
  )
}

function ExposuresTab({ exposures }: { exposures: FactorExposure[] }) {
  const rows = useMemo(
    () =>
      [...exposures].sort(
        (a, b) => PRESSURE_ORDER.indexOf(a.pressure) - PRESSURE_ORDER.indexOf(b.pressure) || a.symbol.localeCompare(b.symbol),
      ),
    [exposures],
  )
  return (
    <>
      <InfoPanel>
        <p>
          <strong>Vent porteur ou contraire.</strong> Le facteur a bougé de plus de 5 % en trois mois, en FCFA, dans un sens
          qui aide ou qui pèse sur la société : la hausse du caoutchouc aide une plantation, la hausse du cuivre pèse sur un
          câblier. « À surveiller » : le facteur a bougé, mais son effet n'a pas de sens stable, comme le pétrole pour un
          distributeur dont les marges sont fixées par l'État.
        </p>
        <p>
          <strong>Observé sur le cours.</strong> L'exposition vient de l'activité de la société ; cette colonne dit si le cours
          l'a confirmée. Elle compare, mois par mois, la variation du titre à celle du facteur, le même mois et jusqu'à trois
          mois après. Avec moins de deux ans d'historique, peu de liens ressortent nettement : « aucun lien net » ne veut pas
          dire que le facteur ne compte pas, seulement que le cours ne l'a pas encore montré.
        </p>
        <p>
          L'exposition combine les facteurs propres à chaque société et ceux de son secteur (banques, télécoms, distribution,
          industrie, énergie, agriculture, services, transport, immobilier).
        </p>
      </InfoPanel>
      <Card>
        <Table headers={['Société', 'Facteur', 'Rôle', '3 mois en FCFA', 'Pression actuelle', 'Observé sur le cours', 'Pourquoi', 'Presse']}>
          {rows.map((e) => (
            <tr key={`${e.company_id}-${e.factor_code}`} className="align-top">
              <td className="px-3 py-2">
                <Link to={`/company?symbol=${e.symbol}&tab=facteurs`} className="font-medium underline-offset-2 hover:underline" title={e.company_name}>
                  {e.symbol}
                </Link>
              </td>
              <td className="whitespace-nowrap px-3 py-2">{e.factor_name}</td>
              <td className="whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-300"><FactorRole role={e.role} /></td>
              <td className="px-3 py-2"><Change value={e.change_3m_percent} /></td>
              <td className="px-3 py-2"><PressureBadge pressure={e.pressure} /></td>
              <td className="px-3 py-2"><ObservedLink exposure={e} /></td>
              <td className="min-w-64 px-3 py-2 text-gray-600 dark:text-gray-300">{e.rationale}</td>
              <td className="px-3 py-2">
                <span className="flex flex-col gap-1">
                  <NewsLink filter="company" value={e.symbol} count={e.company_news_count} label={e.symbol} />
                  <NewsLink filter="factor" value={e.factor_code} count={e.factor_news_count} label={e.factor_name} />
                </span>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  )
}

const PERIODS = [
  { value: '12', label: '12 mois' },
  { value: '24', label: '24 mois' },
  { value: '36', label: '36 mois' },
  { value: '0', label: 'Tout l’historique' },
]

function monthLabel(month: string) {
  return `${month.slice(5, 7)}/${month.slice(0, 4)}`
}

/** Historique d'un facteur : niveaux, statistiques de la période, et comparaison au cours d'une société. */
function HistoryTab({ data }: { data: MarketFactorsOverview }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const factors = data.factors
  const factorCode = factors.some((f) => f.code === searchParams.get('factor')) ? searchParams.get('factor')! : (factors.find((f) => f.category === 'matiere_premiere')?.code ?? factors[0]?.code ?? '')
  const months = PERIODS.some((p) => p.value === searchParams.get('months')) ? searchParams.get('months')! : '24'
  const companies = useCompanies()
  const exposedSymbols = useMemo(
    () => new Set(data.exposures.filter((e) => e.factor_code === factorCode).map((e) => e.symbol)),
    [data.exposures, factorCode],
  )
  // Par défaut, la première société exposée à ce facteur : c'est la comparaison qui a un sens.
  const requestedSymbol = searchParams.get('company')
  const validRequested = requestedSymbol === '' || (requestedSymbol !== null && exposedSymbols.has(requestedSymbol))
  const symbol = validRequested ? requestedSymbol : (data.exposures.find((e) => e.factor_code === factorCode)?.symbol ?? '')
  const company = symbol ? companies.data?.find((c) => c.symbol === symbol) : undefined
  const ready = !symbol || companies.data !== undefined

  const history = useQuery({
    queryKey: ['market-factor-history', factorCode, company?.company_id ?? null, months],
    queryFn: () =>
      callApi<MarketFactorHistory>('api_market_factors.php', 'history', { factor_code: factorCode, company_id: company?.company_id ?? 0, months: Number(months) }),
    enabled: ready && factorCode !== '',
  })
  const setParam = (key: string, value: string) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.set(key, value)
        // La société par défaut dépend du facteur : on la laisse se recalculer.
        if (key === 'factor') next.delete('company')
        return next
      },
      { replace: true },
    )
  const companyOptions = useMemo(
    () =>
      [...(companies.data ?? [])]
        .filter((c) => exposedSymbols.has(c.symbol))
        .sort((a, b) => a.symbol.localeCompare(b.symbol))
        .map((c) => ({ value: c.symbol, label: `${c.symbol} — ${c.name}` })),
    [companies.data, exposedSymbols],
  )
  const h = history.data

  return (
    <>
      <InfoPanel>
        <p>
          <strong>Ce qui est conservé.</strong> Chaque relevé est gardé avec sa date : prix mensuels des matières premières
          depuis 2023, dollar jour par jour, chaque décision de taux de la BCEAO, et les articles de presse à partir du
          premier relevé. Rien n'est écrasé.
        </p>
        <p>
          <strong>Place dans la période.</strong> 90 % veut dire que le niveau actuel dépasse celui de 90 % des mois affichés :
          le facteur est proche de son plus haut. <strong>Volatilité</strong> : ampleur habituelle des variations, ramenée à
          un an. <strong>Plus forte baisse</strong> : le pire recul depuis un sommet, sur la période.
        </p>
        <p>
          <strong>Base 100.</strong> Le facteur et le cours du titre partent tous deux de 100 au premier mois commun : à 120,
          la série a gagné 20 % depuis. Deux courbes qui montent ensemble ne prouvent pas que l'une entraîne l'autre.
        </p>
      </InfoPanel>

      <div className="flex flex-wrap items-end gap-4">
        <label className="block w-full max-w-xs">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Facteur</span>
          <SearchableSelect value={factorCode} onChange={(v) => v && setParam('factor', v)} isClearable={false} options={factors.map((f) => ({ value: f.code, label: f.name }))} />
        </label>
        <label className="block w-full max-w-md">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Comparer au cours de</span>
          <SearchableSelect value={symbol} onChange={(v) => setParam('company', v)} placeholder="Aucune société" options={companyOptions} />
        </label>
        <label className="block w-44">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Période</span>
          <Select value={months} onChange={(e) => setParam('months', e.target.value)}>
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </label>
      </div>

      <QueryState query={history} />
      {h && h.factor.frequency === 'decision' && (
        <Card title={`${h.factor.name} — décisions relevées`}>
          <Table headers={['En vigueur depuis', 'Taux']}>
            {h.decisions.map((d) => (
              <tr key={d.date}>
                <td className="px-3 py-2 tabular-nums">{frDate(d.date)}</td>
                <td className="px-3 py-2 tabular-nums">{fmt(d.value)} %</td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
            La BCEAO ne publie sur sa page que le taux en vigueur : l'historique se construit à chaque nouvelle décision relevée.
          </p>
        </Card>
      )}
      {h && h.factor.frequency !== 'decision' && (
        <>
          {h.stats ? <StatsTiles stats={h.stats} unit={h.stats_unit} /> : <p className="text-sm text-gray-500 dark:text-gray-400">Moins de trois mois de données : pas encore de statistiques.</p>}

          <Card title={`${h.factor.name} — moyenne mensuelle, en ${h.stats_unit}`}>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={h.series.filter((p) => p.value !== null)}>
                <CartesianGrid vertical={false} className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={40} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={70} tickFormatter={(v) => fmt(Number(v), 0)} />
                <Tooltip formatter={(value) => [`${fmt(Number(value))} ${h.stats_unit}`, h.factor.name]} />
                {h.stats && <ReferenceLine y={h.stats.mean} stroke="var(--chart-muted)" strokeDasharray="4 2" label={{ value: 'Moyenne', position: 'insideTopRight', fontSize: 11 }} />}
                <Line type="linear" dataKey={h.factor.category === 'matiere_premiere' ? 'value_xof' : 'value'} name={h.factor.name} stroke="var(--chart-1)" dot={false} strokeWidth={2} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </Card>

          {h.company && (
            <Card title={`${h.factor.name} et cours de ${h.company.symbol} — base 100`}>
              {h.series.some((p) => p.stock_index !== null) ? (
                <>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={h.series.filter((p) => p.factor_index !== null || p.stock_index !== null)}>
                      <CartesianGrid vertical={false} className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={40} />
                      <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={50} />
                      <Tooltip formatter={(value, name) => [fmt(Number(value), 1), name]} />
                      <Legend />
                      <ReferenceLine y={100} stroke="var(--chart-muted)" />
                      <Line type="linear" dataKey="factor_index" name={h.factor.name} stroke="var(--chart-1)" dot={false} strokeWidth={2} />
                      <Line type="linear" dataKey="stock_index" name={`Cours ${h.company.symbol}`} stroke="var(--chart-2)" strokeDasharray="6 3" dot={false} strokeWidth={2} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                  <LagTable history={h} />
                </>
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">Aucun mois commun entre ce facteur et le cours de {h.company.symbol} sur la période.</p>
              )}
            </Card>
          )}
        </>
      )}

      {h && (
        <Card title="Articles de presse sur ce facteur, par mois">
          {h.news_by_month.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Aucun article relevé pour l'instant. Le relevé est quotidien : le graphe se remplira avec le temps.</p>
          ) : (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={h.news_by_month}>
                <CartesianGrid vertical={false} className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={30} />
                <Tooltip formatter={(value) => [String(value), 'Articles']} />
                <Bar dataKey="count" name="Articles" fill="var(--chart-1)" maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          )}
          <p className="mt-3 text-sm">
            <NewsLink filter="factor" value={h.factor.code} count={h.news_by_month.reduce((sum, m) => sum + m.count, 0)} label="Lire les articles" />
          </p>
        </Card>
      )}
    </>
  )
}

function StatsTiles({ stats, unit }: { stats: FactorSeriesStats; unit: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile label={`Dernier niveau — ${monthLabel(stats.last_month)}`} value={`${fmt(stats.last)} ${unit}`} />
      <StatTile label={`Variation depuis ${monthLabel(stats.first_month)}`} value={pct(stats.change_percent, 1)} tone={toneFor(stats.change_percent)} />
      <StatTile
        label="Place dans la période"
        value={`${stats.percentile} %`}
        tooltip="Part des mois affichés où le niveau était plus bas qu'aujourd'hui. 90 % : proche du plus haut ; 10 % : proche du plus bas."
      />
      <StatTile label="Moyenne de la période" value={`${fmt(stats.mean)} ${unit}`} />
      <StatTile label={`Plus haut — ${monthLabel(stats.max.month)}`} value={fmt(stats.max.value)} />
      <StatTile label={`Plus bas — ${monthLabel(stats.min.month)}`} value={fmt(stats.min.value)} />
      <StatTile
        label="Volatilité annualisée"
        value={stats.volatility_percent !== null ? `${fmt(stats.volatility_percent, 1)} %` : '—'}
        tooltip="Écart-type des variations mensuelles, ramené à un an. Il faut au moins six variations."
      />
      <StatTile
        label={stats.max_drawdown ? `Plus forte baisse — ${monthLabel(stats.max_drawdown.peak_month)} à ${monthLabel(stats.max_drawdown.trough_month)}` : 'Plus forte baisse'}
        value={stats.max_drawdown ? pct(stats.max_drawdown.percent, 1) : 'Aucune'}
        tone={stats.max_drawdown ? 'negative' : 'default'}
      />
    </div>
  )
}

/** Corrélation selon le délai : le marché réagit-il le mois même, ou quand les résultats arrivent ? */
function LagTable({ history }: { history: MarketFactorHistory }) {
  const company = history.company!
  const rows = Object.entries(company.lags)
  if (rows.every(([, c]) => c === null)) {
    return <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Moins de douze mois communs : pas encore de corrélation calculable.</p>
  }
  return (
    <div className="mt-4">
      <Table headers={['Délai', 'Corrélation', 'Mois comparés', 'Lecture']}>
        {rows.map(([lag, c]) => (
          <tr key={lag}>
            <td className="px-3 py-2">{lag === '0' ? 'Le même mois' : `${lag} mois après`}</td>
            <td className="px-3 py-2 tabular-nums">{c ? fmt(c.r) : '—'}</td>
            <td className="px-3 py-2 tabular-nums">{c ? c.n : '—'}</td>
            <td className="px-3 py-2 text-gray-600 dark:text-gray-300">
              {!c ? 'Historique trop court' : !c.significant ? 'Pas de lien net' : c.r > 0 ? 'Le cours suit le facteur' : 'Le cours évolue à l’inverse'}
              {Number(lag) === company.best_lag && c?.significant ? ' — lien le plus fort' : ''}
            </td>
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        Corrélation entre la variation mensuelle du cours de {company.symbol} et celle du facteur, sur tout l'historique commun
        (pas seulement la période affichée). De -1 à +1 ; proche de 0 : aucun lien.
      </p>
    </div>
  )
}

/** Les filtres vivent dans l'adresse : un lien « Actualité » posé ailleurs ouvre la liste déjà filtrée. */
function NewsTab({ factors }: { factors: MarketFactor[] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const symbol = searchParams.get('company')
  const factorCode = searchParams.get('factor')
  const companies = useCompanies()
  const company = symbol ? companies.data?.find((c) => c.symbol === symbol) : undefined
  // Société demandée mais liste pas encore chargée : on attend plutôt que d'afficher toute la presse.
  const ready = !symbol || companies.data !== undefined
  const news = useQuery({
    queryKey: ['market-news', company?.company_id ?? null, factorCode],
    queryFn: () =>
      callApi<MarketNewsItem[]>('api_market_factors.php', 'news', { company_id: company?.company_id ?? 0, factor_code: factorCode ?? '', limit: 100 }),
    enabled: ready,
  })
  const setFilter = (key: 'company' | 'factor', value: string) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  const companyOptions = useMemo(
    () =>
      [...(companies.data ?? [])]
        .sort((a, b) => a.symbol.localeCompare(b.symbol))
        .map((c) => ({ value: c.symbol, label: `${c.symbol} — ${c.name}` })),
    [companies.data],
  )
  // Les deux taux de la BCEAO partagent les mêmes articles : un seul choix dans la liste.
  const factorOptions = useMemo(
    () => factors.filter((f) => f.code !== 'BCEAO_TAUX_MARGINAL').map((f) => ({ value: f.code, label: f.category === 'taux' ? 'Taux de la BCEAO' : f.name })),
    [factors],
  )
  const filtered = Boolean(symbol || factorCode)
  return (
    <>
      <div className="flex flex-wrap gap-4">
        <label className="block w-full max-w-md">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Société</span>
          <SearchableSelect value={symbol ?? ''} onChange={(v) => setFilter('company', v)} placeholder="Toutes les sociétés" options={companyOptions} />
        </label>
        <label className="block w-full max-w-xs">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Facteur</span>
          <SearchableSelect value={factorCode ?? ''} onChange={(v) => setFilter('factor', v)} placeholder="Tous les facteurs" options={factorOptions} />
        </label>
      </div>
      <QueryState query={news} />
      {news.data && (
        <Card>
          <NewsList
            items={news.data}
            emptyLabel={filtered ? 'Aucun article relevé pour ce filtre. La presse est relevée chaque jour : la liste se remplit avec le temps.' : 'Aucun article relevé. Clique sur « Actualiser les sources ».'}
          />
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
            Titres relevés chez Sika Finance et Financial Afrik ; le lien ouvre l'article chez l'éditeur. Société et facteur sont
            reconnus dans le titre : un article peut manquer.
          </p>
        </Card>
      )}
    </>
  )
}
