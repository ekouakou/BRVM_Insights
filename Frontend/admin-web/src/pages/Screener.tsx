import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { Company, CompositeScoreRow, ScreenerRow } from '../lib/types'
import { Card, ErrorState, HelpTooltip, InfoPanel, Input, LoadingState, SearchableSelect, Select, Tabs } from '../components/ui'
import { ChartAiAnalysis } from '../components/ChartAiAnalysis'
import { fmt as fmtDecimal, todayIso, daysAgoIso } from '../lib/format'

const LIQUIDITY_LEVELS = ['Élevée', 'Moyenne', 'Faible', 'Illiquide'] as const
const LIQUIDITY_RANK: Record<string, number> = { Illiquide: 0, Faible: 1, Moyenne: 2, Élevée: 3 }

type SortDir = 'asc' | 'desc'
type ScreenerSortKey = 'symbol' | 'sector' | 'sector_rank' | 'period_performance_percent' | 'close_price' | 'variation_percent' | 'volume' | 'rsi_14' | 'liquidity' | 'score'
type CompositeSortKey = 'symbol' | 'sector' | 'composite_score' | 'coverage_percent' | 'fundamental' | 'technical' | 'momentum' | 'liquidity' | 'sector_sub' | 'market'

/** Comparateur générique : les valeurs manquantes (null/undefined) finissent toujours en dernier, quel que soit le sens du tri — sinon elles « gagneraient » le tri décroissant par simple absence de donnée. */
function compareNullable(a: number | string | null | undefined, b: number | string | null | undefined, dir: SortDir): number {
  const aNull = a === null || a === undefined
  const bNull = b === null || b === undefined
  if (aNull && bNull) return 0
  if (aNull) return 1
  if (bNull) return -1
  const cmp = typeof a === 'string' || typeof b === 'string' ? String(a).localeCompare(String(b)) : (a as number) - (b as number)
  return dir === 'asc' ? cmp : -cmp
}

/** En-tête de colonne cliquable (tri asc/desc) avec bulle d'aide optionnelle. */
function SortableTh({
  label,
  help,
  align = 'right',
  active,
  dir,
  onClick,
}: {
  label: string
  help?: string
  align?: 'left' | 'right'
  active: boolean
  dir: SortDir
  onClick: () => void
}) {
  return (
    <th className={`pb-2 pr-3 ${align === 'right' ? 'text-right' : ''}`}>
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        {help && <HelpTooltip text={help} />}
        <button
          type="button"
          onClick={onClick}
          title={`Trier par ${label}`}
          className={`inline-flex items-center gap-1 normal-case tracking-normal hover:text-gray-700 dark:hover:text-gray-200 ${active ? 'text-gray-700 dark:text-gray-200' : ''}`}
        >
          {label}
          <span aria-hidden="true" className="text-[9px]">{active ? (dir === 'desc' ? '▼' : '▲') : '⇅'}</span>
        </button>
      </span>
    </th>
  )
}

function signalBadgeClass(score: number | null) {
  if (score === null) return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  if (score >= 2) return 'bg-emerald-600 text-white'
  if (score === 1) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
  if (score === 0) return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  if (score === -1) return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  return 'bg-red-600 text-white'
}

function liquidityBadgeClass(liquidity: string | null) {
  switch (liquidity) {
    case 'Élevée':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
    case 'Moyenne':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    case 'Faible':
      return 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
    case 'Illiquide':
      return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
    default:
      return 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
  }
}

function compositeScoreClass(score: number | null) {
  if (score === null) return 'text-gray-400 dark:text-gray-500'
  if (score >= 70) return 'text-emerald-600 dark:text-emerald-400'
  if (score >= 50) return 'text-amber-600 dark:text-amber-400'
  return 'text-red-600 dark:text-red-400'
}

// Cet écran affiche surtout des volumes : 0 décimale par défaut, à la
// différence du défaut (2) de fmt() — voir lib/format.ts.
function fmt(n: string | number | null | undefined, digits = 0): string {
  return fmtDecimal(n, digits)
}

function fmtSub(n: number | null): string {
  return n !== null ? n.toFixed(0) : '—'
}

export function Screener() {
  const [activeTab, setActiveTab] = useState<'filters' | 'composite_score'>('filters')
  const [startDate, setStartDate] = useState(daysAgoIso(30))
  const [endDate, setEndDate] = useState(todayIso())
  const [sectorId, setSectorId] = useState('')
  const [minScore, setMinScore] = useState('')
  const [maxScore, setMaxScore] = useState('')
  const [minRsi, setMinRsi] = useState('')
  const [maxRsi, setMaxRsi] = useState('')
  const [minVariation, setMinVariation] = useState('')
  const [maxVariation, setMaxVariation] = useState('')
  const [minVolume, setMinVolume] = useState('')
  const [liquidity, setLiquidity] = useState<string[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [screenerSort, setScreenerSort] = useState<{ key: ScreenerSortKey; dir: SortDir } | null>(null)
  const [compositeSort, setCompositeSort] = useState<{ key: CompositeSortKey; dir: SortDir } | null>(null)

  const companiesQuery = useQuery({
    queryKey: ['companies-list'],
    queryFn: () => callApi<Company[]>('api_companies.php', 'list', { per_page: 200, active: 1 }),
  })

  const sectorOptions = useMemo(() => {
    const byId = new Map<number, string>()
    for (const c of companiesQuery.data ?? []) {
      if (c.sector_id != null && c.sector_name) {
        byId.set(c.sector_id, c.sector_name)
      }
    }
    return Array.from(byId.entries()).sort((a, b) => a[1].localeCompare(b[1]))
  }, [companiesQuery.data])

  const filters = {
    start_date: startDate,
    end_date: endDate,
    sector_id: sectorId || undefined,
    min_score: minScore || undefined,
    max_score: maxScore || undefined,
    min_rsi: minRsi || undefined,
    max_rsi: maxRsi || undefined,
    min_variation_percent: minVariation || undefined,
    max_variation_percent: maxVariation || undefined,
    min_volume: minVolume || undefined,
    liquidity,
  }

  const screenerQuery = useQuery({
    queryKey: ['screener', filters],
    queryFn: () => callApi<ScreenerRow[]>('api_screener.php', 'screen', filters),
    enabled: activeTab === 'filters' && startDate <= endDate,
  })

  const compositeParams = { start_date: startDate, end_date: endDate, sector_id: sectorId || undefined }
  const compositeQuery = useQuery({
    queryKey: ['composite-score', compositeParams],
    queryFn: () => callApi<CompositeScoreRow[]>('api_composite_score.php', 'compute', compositeParams),
    enabled: activeTab === 'composite_score' && startDate <= endDate,
  })

  function toggleLiquidity(level: string) {
    setLiquidity((prev) => (prev.includes(level) ? prev.filter((l) => l !== level) : [...prev, level]))
  }

  function resetFilters() {
    setSectorId('')
    setMinScore('')
    setMaxScore('')
    setMinRsi('')
    setMaxRsi('')
    setMinVariation('')
    setMaxVariation('')
    setMinVolume('')
    setLiquidity([])
  }

  const rows = screenerQuery.data ?? []
  const compositeRows = compositeQuery.data ?? []
  const hasActiveFilters =
    sectorId !== '' || minScore !== '' || maxScore !== '' || minRsi !== '' || maxRsi !== '' ||
    minVariation !== '' || maxVariation !== '' || minVolume !== '' || liquidity.length > 0

  function toggleScreenerSort(key: ScreenerSortKey) {
    setScreenerSort((prev) => (prev?.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))
  }

  function toggleCompositeSort(key: CompositeSortKey) {
    setCompositeSort((prev) => (prev?.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))
  }

  const sortedRows = useMemo(() => {
    const rows = screenerQuery.data ?? []
    if (!screenerSort) return rows
    const { key, dir } = screenerSort
    const valueOf = (r: ScreenerRow): number | string | null => {
      switch (key) {
        case 'symbol': return r.symbol
        case 'sector': return r.sector
        case 'sector_rank': return r.sector_rank
        case 'period_performance_percent': return r.period_performance_percent
        case 'close_price': return r.close_price !== null ? Number(r.close_price) : null
        case 'variation_percent': return r.variation_percent !== null ? Number(r.variation_percent) : null
        case 'volume': return r.volume !== null ? Number(r.volume) : null
        case 'rsi_14': return r.rsi_14 !== null ? Number(r.rsi_14) : null
        case 'liquidity': return r.liquidity ? LIQUIDITY_RANK[r.liquidity] ?? null : null
        case 'score': return r.score
      }
    }
    return [...rows].sort((a, b) => compareNullable(valueOf(a), valueOf(b), dir))
  }, [screenerQuery.data, screenerSort])

  const sortedCompositeRows = useMemo(() => {
    const compositeRows = compositeQuery.data ?? []
    if (!compositeSort) return compositeRows
    const { key, dir } = compositeSort
    const valueOf = (r: CompositeScoreRow): number | string | null => {
      switch (key) {
        case 'symbol': return r.symbol
        case 'sector': return r.sector
        case 'composite_score': return r.composite_score
        case 'coverage_percent': return r.coverage_percent
        case 'fundamental': return r.sub_scores.fundamental
        case 'technical': return r.sub_scores.technical
        case 'momentum': return r.sub_scores.momentum
        case 'liquidity': return r.sub_scores.liquidity
        case 'sector_sub': return r.sub_scores.sector
        case 'market': return r.sub_scores.market
      }
    }
    return [...compositeRows].sort((a, b) => compareNullable(valueOf(a), valueOf(b), dir))
  }, [compositeQuery.data, compositeSort])

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Screener</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Interroge toute la cote BRVM en une fois sur plusieurs critères à la fois — pour transformer une idée
          d'investissement en liste concrète d'entreprises à examiner, au lieu de les comparer une par une.
        </p>
      </div>

      <Tabs
        tabs={[
          { id: 'filters', label: 'Filtres multi-critères' },
          { id: 'composite_score', label: 'Score composite' },
        ]}
        active={activeTab}
        onChange={(id) => setActiveTab(id as 'filters' | 'composite_score')}
      />

      {activeTab === 'filters' && (
        <>
          <InfoPanel>
            <p>
              <strong>Qu'est-ce qu'un screener boursier ?</strong> Un outil qui interroge tout le marché en une
              fois sur PLUSIEURS critères à la fois — technique, performance, volume, liquidité, secteur — pour
              transformer une idée d'investissement en liste concrète d'entreprises à vérifier, au lieu de
              comparer manuellement les ~45 sociétés cotées une par une sur les autres écrans.
            </p>
            <p>
              <strong>Exemple concret.</strong> Tu penses que certains titres ont trop baissé et sont mûrs pour un
              rebond technique : fixe un <em>RSI max</em> à 30 (survente), un <em>Signal min</em> à 0 ou -1 (la
              dégradation ralentit déjà) et une <em>Liquidité</em> Moyenne ou Élevée (pour pouvoir sortir
              facilement si l'idée ne se vérifie pas). Le tableau ne garde que les entreprises qui remplissent les
              trois conditions à la fois.
            </p>
            <p>
              <strong>Les filtres se combinent (ET, pas OU).</strong> Plus tu en ajoutes, plus la liste se réduit —
              laisse un champ vide pour ne pas filtrer dessus. Chaque en-tête de colonne a sa propre bulle d'aide
              (icône <span aria-hidden="true">?</span>) au survol pour comprendre exactement ce qu'elle mesure ; clique sur un en-tête pour trier le
              tableau par cette colonne.
            </p>
            <p>
              <strong>Ce que le screener ne fait PAS.</strong> Il ne prédit rien et ne recommande ni achat ni
              vente — il filtre des indicateurs déjà calculés à partir du passé. Une fois une short-list obtenue,
              coche les entreprises qui t'intéressent et demande une analyse IA (bouton en bas du tableau), ou
              ouvre leur fiche complète (Tableau de bord entreprise) avant toute décision : fondamentaux,
              actualité, carnet d'ordres.
            </p>
          </InfoPanel>

          <Card>
            <div className="flex flex-wrap items-end gap-4">
              <label className="w-40">
                <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début</span>
                <Input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} />
              </label>
              <label className="w-40">
                <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin</span>
                <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
              </label>
              <label className="w-52">
                <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Secteur</span>
                <SearchableSelect
                  value={sectorId}
                  onChange={setSectorId}
                  placeholder="Tous"
                  options={sectorOptions.map(([id, name]) => ({ value: String(id), label: name }))}
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-end gap-4">
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Signal min</span>
                <Select value={minScore} onChange={(e) => setMinScore(e.target.value)}>
                  <option value="">—</option>
                  {[-2, -1, 0, 1, 2].map((s) => <option key={s} value={s}>{s > 0 ? `+${s}` : s}</option>)}
                </Select>
              </label>
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Signal max</span>
                <Select value={maxScore} onChange={(e) => setMaxScore(e.target.value)}>
                  <option value="">—</option>
                  {[-2, -1, 0, 1, 2].map((s) => <option key={s} value={s}>{s > 0 ? `+${s}` : s}</option>)}
                </Select>
              </label>
              <label className="w-28">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">RSI min</span>
                <Input type="number" min={0} max={100} value={minRsi} onChange={(e) => setMinRsi(e.target.value)} />
              </label>
              <label className="w-28">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">RSI max</span>
                <Input type="number" min={0} max={100} value={maxRsi} onChange={(e) => setMaxRsi(e.target.value)} />
              </label>
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Variation min (%)</span>
                <Input type="number" value={minVariation} onChange={(e) => setMinVariation(e.target.value)} />
              </label>
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Variation max (%)</span>
                <Input type="number" value={maxVariation} onChange={(e) => setMaxVariation(e.target.value)} />
              </label>
              <label className="w-32">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Volume min</span>
                <Input type="number" min={0} value={minVolume} onChange={(e) => setMinVolume(e.target.value)} />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4">
              <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Liquidité :</span>
              {LIQUIDITY_LEVELS.map((level) => (
                <label key={level} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
                  <input type="checkbox" checked={liquidity.includes(level)} onChange={() => toggleLiquidity(level)} />
                  {level}
                </label>
              ))}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  Réinitialiser les filtres
                </button>
              )}
            </div>

            {startDate > endDate && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">La date de début doit précéder la date de fin.</p>
            )}
          </Card>

          {screenerQuery.isLoading && <LoadingState label="Chargement du screener…" />}
          {screenerQuery.error && <ErrorState message={(screenerQuery.error as Error).message} />}

          {screenerQuery.data && rows.length === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Aucune entreprise ne correspond à ces critères — élargis les filtres.
            </p>
          )}

          {rows.length > 0 && (
            <Card>
              <div className="mb-3 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                <span>{rows.length} entreprise(s) · {selected.length} sélectionnée(s)</span>
                <button
                  type="button"
                  onClick={() => setSelected(selected.length === rows.length ? [] : rows.map((r) => r.company_id))}
                  className="underline hover:text-gray-700 dark:hover:text-gray-200"
                >
                  {selected.length === rows.length ? 'Tout décocher' : 'Tout sélectionner'}
                </button>
                <span className="ml-auto italic">Clique un en-tête de colonne pour trier.</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      <th className="pb-2 pr-3"></th>
                      <SortableTh label="Symbole" align="left" active={screenerSort?.key === 'symbol'} dir={screenerSort?.dir ?? 'desc'} onClick={() => toggleScreenerSort('symbol')} />
                      <th className="pb-2 pr-3">Entreprise</th>
                      <SortableTh
                        label="Secteur"
                        align="left"
                        help="Secteur d'activité de l'entreprise à la BRVM — utile pour comparer des entreprises comparables entre elles plutôt que tout le marché à la fois."
                        active={screenerSort?.key === 'sector'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('sector')}
                      />
                      <SortableTh
                        label="Rang secteur"
                        help="Position de l'entreprise dans son propre secteur, classée par performance de cours sur la période choisie (1 = la meilleure performance du secteur). Une entreprise à +5 % dans un secteur qui recule en moyenne est plus significative qu'une entreprise à +5 % dans un secteur déjà en forte hausse — ce rang te dit si la performance vient du titre lui-même ou de tout son secteur."
                        active={screenerSort?.key === 'sector_rank'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('sector_rank')}
                      />
                      <SortableTh
                        label="Perf. période"
                        help="Variation du cours entre le premier et le dernier jour de la période sélectionnée en haut de page (pas la veille). Sert à repérer une tendance qui s'installe, pas un mouvement d'un seul jour — élargis ou réduis la période selon l'horizon qui t'intéresse."
                        active={screenerSort?.key === 'period_performance_percent'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('period_performance_percent')}
                      />
                      <SortableTh
                        label="Cours"
                        help="Dernier cours de clôture connu pour cette entreprise, à la date de fin de la période sélectionnée."
                        active={screenerSort?.key === 'close_price'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('close_price')}
                      />
                      <SortableTh
                        label="Variation"
                        help="Variation du cours de clôture par rapport à la séance précédente (le jour même, pas la période) — à ne pas confondre avec « Perf. période » qui porte sur toute la période choisie."
                        active={screenerSort?.key === 'variation_percent'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('variation_percent')}
                      />
                      <SortableTh
                        label="Volume"
                        help="Nombre de titres échangés lors de la dernière séance de la période. Un mouvement de cours sur un volume élevé est plus fiable (beaucoup d'acheteurs/vendeurs sont d'accord) ; un mouvement sur un volume faible est plus fragile et peut s'inverser facilement."
                        active={screenerSort?.key === 'volume'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('volume')}
                      />
                      <SortableTh
                        label="RSI"
                        help="Relative Strength Index (14 séances) : mesure si le titre a été davantage acheté ou vendu récemment, sur une échelle 0-100. Repères usuels : sous 30 = survente (le titre a beaucoup baissé, un rebond technique est possible mais pas garanti) ; au-dessus de 70 = surachat (risque de correction) ; entre 30 et 70 = zone neutre. Un indicateur technique, pas une mesure de qualité de l'entreprise."
                        active={screenerSort?.key === 'rsi_14'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('rsi_14')}
                      />
                      <SortableTh
                        label="Liquidité"
                        align="left"
                        help="Facilité à acheter ou revendre ce titre rapidement sans faire bouger le cours, estimée à partir du volume et du carnet d'ordres récents. Illiquide/Faible = position difficile à sortir vite même avec un bon signal — à manier avec précaution, surtout pour de gros montants."
                        active={screenerSort?.key === 'liquidity'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('liquidity')}
                      />
                      <SortableTh
                        label="Signal"
                        align="left"
                        help="Score technique composite de -2 (franchement baissier) à +2 (franchement haussier), combinant RSI, MACD, tendance de fond et bandes de Bollinger — automatiquement plafonné si le titre est illiquide (un signal n'est pas exploitable si on ne peut pas exécuter l'ordre). Un outil de tri technique, PAS une prédiction ni un conseil d'achat/vente : croise-le toujours avec les fondamentaux et l'actualité de l'entreprise."
                        active={screenerSort?.key === 'score'}
                        dir={screenerSort?.dir ?? 'desc'}
                        onClick={() => toggleScreenerSort('score')}
                      />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRows.map((r) => {
                      const variation = r.variation_percent !== null ? Number(r.variation_percent) : null
                      return (
                        <tr key={r.company_id} className="border-t border-gray-100 dark:border-gray-800">
                          <td className="py-2 pr-3">
                            <input
                              type="checkbox"
                              checked={selected.includes(r.company_id)}
                              onChange={() =>
                                setSelected((prev) =>
                                  prev.includes(r.company_id) ? prev.filter((id) => id !== r.company_id) : [...prev, r.company_id],
                                )
                              }
                            />
                          </td>
                          <td className="py-2 pr-3 font-medium">{r.symbol}</td>
                          <td className="py-2 pr-3 text-gray-600 dark:text-gray-300">{r.name}</td>
                          <td className="py-2 pr-3 text-gray-500 dark:text-gray-400">{r.sector ?? '—'}</td>
                          <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">
                            {r.sector_rank !== null ? `${r.sector_rank}/${r.sector_size}` : '—'}
                          </td>
                          <td
                            className={`py-2 pr-3 text-right tabular-nums ${
                              r.period_performance_percent === null
                                ? 'text-gray-500'
                                : r.period_performance_percent > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : r.period_performance_percent < 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-gray-500'
                            }`}
                          >
                            {r.period_performance_percent !== null
                              ? `${r.period_performance_percent > 0 ? '+' : ''}${r.period_performance_percent.toFixed(2)}%`
                              : '—'}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmt(r.close_price, 2)}</td>
                          <td
                            className={`py-2 pr-3 text-right tabular-nums ${
                              variation === null ? 'text-gray-500' : variation > 0 ? 'text-emerald-600 dark:text-emerald-400' : variation < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'
                            }`}
                          >
                            {variation !== null ? `${variation > 0 ? '+' : ''}${variation.toFixed(2)}%` : '—'}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmt(r.volume)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{r.rsi_14 !== null ? fmt(r.rsi_14, 1) : '—'}</td>
                          <td className="py-2 pr-3">
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${liquidityBadgeClass(r.liquidity)}`}>
                              {r.liquidity ?? '—'}
                            </span>
                          </td>
                          <td className="py-2">
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${signalBadgeClass(r.score)}`}>
                              {r.label}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <ChartAiAnalysis
                chartType="screener"
                parameters={{ ...filters, selected_company_ids: [...selected].sort((a, b) => a - b) }}
                data={rows.filter((r) => selected.length === 0 || selected.includes(r.company_id))}
                companyIdsForReports={selected}
                disabled={rows.length === 0}
              />
            </Card>
          )}
        </>
      )}

      {activeTab === 'composite_score' && (
        <>
          <InfoPanel>
            <p>
              <strong>À quoi sert cet onglet.</strong> Un score de synthèse 0-100 par entreprise, combinant en une
              seule note pondérée les 6 dimensions déjà présentes séparément ailleurs dans l'application :
              Fondamental (30%), Technique (25%), Momentum (15%), Liquidité (10%), Secteur (10%), Marché (10%).
              Ce n'est PAS un signal d'achat/vente ni une prédiction — un outil de tri rapide parmi de nombreuses
              entreprises, pas une recommandation.
            </p>
            <p>
              <strong>Fondamental.</strong> Moyenne de plusieurs ratios déjà extraits par IA des rapports financiers
              (PER, rendement du dividende, ROE, croissance du chiffre d'affaires, marge nette — page Fondamentaux),
              chacun ramené sur une échelle 0-100 par un barème simple. Vide si aucun rapport financier n'a encore
              été traité avec succès pour cette entreprise.
            </p>
            <p>
              <strong>Technique.</strong> Le même score composite -2/+2 que les pages Cotations/Screener (RSI/MACD/
              tendance/Bollinger), simplement ramené sur une échelle 0-100.
            </p>
            <p>
              <strong>Momentum / Marché.</strong> Momentum = performance de cours sur la période sélectionnée.
              Marché = cette même performance comparée à celle de BRVM-COMPOSITE sur la même période
              (surperformance ou sous-performance relative) — deux mesures liées mais différentes : un titre peut
              avoir un bon Momentum (il monte) tout en ayant un Marché faible (il monte moins vite que l'ensemble
              du marché).
            </p>
            <p>
              <strong>Couverture.</strong> Une entreprise sans fondamentaux disponibles n'est pas pénalisée par un
              zéro silencieux sur cette dimension — le score est recalculé sur les seules dimensions disponibles.
              La colonne Couverture indique quelle part des 100% de pondération a réellement pu être utilisée :
              compare toujours ce chiffre avant de comparer deux scores entre eux, une couverture de 45% est moins
              fiable qu'une couverture de 90%.
            </p>
            <p>
              <strong>Comment s'en servir.</strong> Trie par Score (clique l'en-tête) pour voir les mieux notées
              en premier, puis regarde la décomposition par sous-score : deux entreprises avec le même Score
              global peuvent y arriver pour des raisons opposées — l'une portée par ses fondamentaux avec un
              Technique faible, l'autre l'inverse. La bulle d'aide (icône <span aria-hidden="true">?</span>) de
              chaque en-tête détaille le calcul exact de la colonne.
            </p>
          </InfoPanel>

          <Card>
            <div className="flex flex-wrap items-end gap-4">
              <label className="w-40">
                <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début</span>
                <Input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} />
              </label>
              <label className="w-40">
                <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin</span>
                <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
              </label>
              <label className="w-52">
                <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Secteur</span>
                <SearchableSelect
                  value={sectorId}
                  onChange={setSectorId}
                  placeholder="Tous"
                  options={sectorOptions.map(([id, name]) => ({ value: String(id), label: name }))}
                />
              </label>
            </div>
            {startDate > endDate && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">La date de début doit précéder la date de fin.</p>
            )}
          </Card>

          {compositeQuery.isLoading && <LoadingState label="Calcul du score composite…" />}
          {compositeQuery.error && <ErrorState message={(compositeQuery.error as Error).message} />}

          {compositeRows.length > 0 && (
            <Card>
              <div className="mb-3 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                <span>
                  {compositeRows.length} entreprise(s) · pondérations : Fondamental 30% · Technique 25% · Momentum
                  15% · Liquidité 10% · Secteur 10% · Marché 10%
                </span>
                <span className="ml-auto italic">Clique un en-tête de colonne pour trier.</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      <SortableTh label="Symbole" align="left" active={compositeSort?.key === 'symbol'} dir={compositeSort?.dir ?? 'desc'} onClick={() => toggleCompositeSort('symbol')} />
                      <th className="pb-2 pr-3">Entreprise</th>
                      <SortableTh
                        label="Secteur"
                        align="left"
                        help="Secteur d'activité de l'entreprise à la BRVM."
                        active={compositeSort?.key === 'sector'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('sector')}
                      />
                      <SortableTh
                        label="Score"
                        help="Note de synthèse 0-100 combinant les 6 dimensions pondérées ci-dessous. Un outil de tri rapide parmi de nombreuses entreprises — PAS un signal d'achat/vente ni une prédiction de performance future. Vérifie toujours la Couverture à côté : un score élevé sur une faible couverture repose sur peu de dimensions disponibles."
                        active={compositeSort?.key === 'composite_score'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('composite_score')}
                      />
                      <SortableTh
                        label="Couverture"
                        help="Part des 100 % de pondération réellement calculée pour cette entreprise (une entreprise sans fondamentaux publiés voit son score recalculé sur les dimensions restantes, jamais pénalisée par un zéro silencieux). Une couverture de 45 % est moins fiable qu'une couverture de 90 % : compare-la toujours avant de comparer deux scores entre eux."
                        active={compositeSort?.key === 'coverage_percent'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('coverage_percent')}
                      />
                      <SortableTh
                        label="Fondam."
                        help="Moyenne de plusieurs ratios financiers déjà extraits par IA des rapports (PER, rendement du dividende, ROE, croissance du chiffre d'affaires, marge nette — page Fondamentaux), ramenée sur une échelle 0-100. Vide (—) si aucun rapport financier n'a encore été analysé avec succès pour cette entreprise."
                        active={compositeSort?.key === 'fundamental'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('fundamental')}
                      />
                      <SortableTh
                        label="Techn."
                        help="Le même score technique composite que la colonne Signal du screener multi-critères (RSI/MACD/tendance/Bollinger), ramené sur une échelle 0-100 au lieu de -2/+2."
                        active={compositeSort?.key === 'technical'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('technical')}
                      />
                      <SortableTh
                        label="Moment."
                        help="Performance du cours sur la période sélectionnée, ramenée sur une échelle 0-100 — plus le titre a progressé sur la période, plus ce sous-score est élevé."
                        active={compositeSort?.key === 'momentum'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('momentum')}
                      />
                      <SortableTh
                        label="Liquid."
                        help="Facilité à acheter/revendre le titre rapidement, ramenée sur une échelle 0-100 — même notion que la colonne Liquidité du screener multi-critères."
                        active={compositeSort?.key === 'liquidity'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('liquidity')}
                      />
                      <SortableTh
                        label="Rang secteur"
                        help="Rang de l'entreprise dans son secteur par performance de cours sur la période, ramené sur une échelle 0-100 (meilleure performance du secteur = note proche de 100)."
                        active={compositeSort?.key === 'sector_sub'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('sector_sub')}
                      />
                      <SortableTh
                        label="Marché"
                        help="Performance du titre comparée à celle de l'indice BRVM-COMPOSITE sur la même période (surperformance ou sous-performance relative au marché), ramenée sur une échelle 0-100."
                        active={compositeSort?.key === 'market'}
                        dir={compositeSort?.dir ?? 'desc'}
                        onClick={() => toggleCompositeSort('market')}
                      />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedCompositeRows.map((r) => (
                      <tr key={r.company_id} className="border-t border-gray-100 dark:border-gray-800">
                        <td className="py-2 pr-3 font-medium">{r.symbol}</td>
                        <td className="py-2 pr-3 text-gray-600 dark:text-gray-300">{r.name}</td>
                        <td className="py-2 pr-3 text-gray-500 dark:text-gray-400">{r.sector ?? '—'}</td>
                        <td className={`py-2 pr-3 text-right tabular-nums text-base font-bold ${compositeScoreClass(r.composite_score)}`}>
                          {r.composite_score !== null ? r.composite_score.toFixed(0) : '—'}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">{r.coverage_percent}%</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">{fmtSub(r.sub_scores.fundamental)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">{fmtSub(r.sub_scores.technical)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">{fmtSub(r.sub_scores.momentum)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">{fmtSub(r.sub_scores.liquidity)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-gray-500 dark:text-gray-400">{fmtSub(r.sub_scores.sector)}</td>
                        <td className="py-2 text-right tabular-nums text-gray-500 dark:text-gray-400">{fmtSub(r.sub_scores.market)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ChartAiAnalysis
                chartType="composite_score"
                parameters={compositeParams}
                data={compositeRows}
                disabled={compositeRows.length === 0}
              />
            </Card>
          )}
        </>
      )}
    </div>
  )
}
