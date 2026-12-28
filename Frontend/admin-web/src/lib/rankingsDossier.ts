import { callApi } from './apiClient'
import { BACKTEST_DEFAULTS } from './companyDossierExtras'
import { rankingsPrompt } from './rankingsPrompt'
import {
  FOLLOW_UP_CASES, LIMIT_MOVE, VOLUME_SPIKE, VOLUME_SPIKE_BASE, VOLUME_SPIKE_LATER,
  amplitude, average, beyondChance, buildSeries, driftOver, exposureReading, factorTrends, followUps, hourShares, marketLink, marketWeekdays,
  median, middleDate, missingSessions, pooledFollowUps, ranksBy, sessionMeans, share, volumeSpikes, weekdayStats,
} from './rankingsStats'
import type { CompanySeries, FactorTrend, RankingsDaily } from './rankingsStats'
import { num, paragraph, pctText, percent, promptBlocks, subtitle, table } from './dossierModel'
import type { CompanyDossier, DossierBlock, DossierSection } from './dossierModel'
import { todayIso } from './format'
import { errorMessage } from './toast'
import type { LiquidityRankingResult, LiquidityRankingRow, PerformanceRankingRow, VolumeRankingRow } from './types'

/**
 * Export de l'écran Classements : les trois classements de la période, puis
 * TOUTES les variations séance par séance, sans plafond, dans un document à
 * donner à analyser (quelles entreprises négocier, et à quel moment).
 * Même modèle que le dossier d'entreprise, donc mêmes rendus Markdown et PDF.
 */

export interface RankingsData {
  daily: RankingsDaily
  volume?: VolumeRankingRow[]
  performance?: PerformanceRankingRow[]
  liquidity?: LiquidityRankingResult
}

const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi']
/** Colonnes d'entreprises par tableau croisé : au-delà, la page paysage du PDF ne suffit plus. */
const MATRIX_COLUMNS = 16
const dense = (headers: string[], rows: string[][]): DossierBlock => ({ type: 'table', headers, rows, dense: true })
/** Arrondi avant l'affichage : une variation de -0,003 % s'écrirait « -0 % ». */
const signed = (v: number | null | undefined): string => pctText(v === null || v === undefined ? null : Math.round(v * 100) / 100 + 0)
const frDate = (iso: string): string => iso.slice(2).split('-').reverse().join('/')
/** Seuil des « forts mouvements » rapprochés de l'actualité, en %. */
const STRONG_MOVE = 5
const SOURCES: Record<string, string> = { sika_finance: 'Sika Finance', sika_communique: 'Communiqué (Sika Finance)', financial_afrik: 'Financial Afrik' }
const ROLES: Record<string, string> = { revenu: 'Prix de vente', cout: 'Coût', economie: 'Environnement' }
const CATEGORIES: Record<string, string> = { matiere_premiere: 'Matière première', change: 'Change', taux: 'Taux' }
const shiftDays = (iso: string, days: number): string => {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const weekdayOf = (iso: string): number => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7

export async function loadRankingsDossier(startDate: string, endDate: string): Promise<CompanyDossier> {
  const period = { start_date: startDate, end_date: endDate }
  const warnings: string[] = []
  const optional = async <T>(label: string, request: Promise<T>): Promise<T | undefined> => {
    try {
      return await request
    } catch (e) {
      warnings.push(`${label} : ${errorMessage(e)}`)
      return undefined
    }
  }
  // Le détail par séance est l'objet de l'export : s'il manque, l'export échoue. Le reste est signalé dans le document.
  const [daily, volume, performance, liquidity] = await Promise.all([
    callApi<RankingsDaily>('api_rankings_daily.php', 'daily', period),
    optional('Classement par volume', callApi<VolumeRankingRow[]>('api_quotes.php', 'volume_ranking', period)),
    optional('Classement par performance', callApi<PerformanceRankingRow[]>('api_quotes.php', 'performance_ranking', period)),
    optional('Liquidité et pression', callApi<LiquidityRankingResult>('api_order_book.php', 'ranking', period)),
  ])
  if (daily.quotes.length === 0) throw new Error('aucune séance cotée sur cette période.')
  return buildRankingsDossier({ daily, volume, performance, liquidity }, startDate, endDate, warnings)
}

export function rankingsFileName(startDate: string, endDate: string, extension: 'md' | 'pdf'): string {
  return `classements_BRVM_${startDate}_${endDate}.${extension}`
}

export function buildRankingsDossier(data: RankingsData, startDate: string, endDate: string, warnings: string[] = []): CompanyDossier {
  const { daily } = data
  const names = new Map(daily.companies.map((c) => [c.company_id, c]))
  const symbol = (id: number): string => names.get(id)?.symbol ?? `n° ${id}`
  const sessions = [...new Set(daily.quotes.map((q) => q.date))].sort()
  const series = buildSeries(daily).sort((a, b) => symbol(a.companyId).localeCompare(symbol(b.companyId)))

  const flowDates = [...new Set(daily.flow.map((f) => f.date))].sort()
  const bookDates = [...new Set(daily.book.map((b) => b.date))].sort()
  const coverage = (dates: string[]): string => (dates.length === 0 ? 'aucune séance' : `${dates.length} séance(s) sur ${sessions.length}, du ${dates[0]} au ${dates[dates.length - 1]}`)

  const trends = factorTrends(daily, startDate)
  const sections: (DossierSection | null)[] = [
    { title: 'Consigne d’analyse (prompt)', blocks: [paragraph('À donner tel quel à l’assistant qui analysera ce document. Les lignes entre crochets sont à adapter.'), ...promptBlocks(rankingsPrompt(startDate, endDate))] },
    guideSection(),
    contextSection(daily, series, trends, symbol),
    profileSection(data, series, symbol),
    costSection(data, series, symbol),
    driversSection(daily, data, series, trends, symbol),
    volumeSection(data.volume),
    performanceSection(data.performance),
    liquiditySection(data.liquidity),
    timingSection(daily, series, sessions, symbol),
    spikesSection(series, symbol),
    strongMovesSection(daily, series, symbol),
    eventsSection(daily, symbol),
    newsSection(daily, symbol),
    marketSection(daily, sessions),
    matrixSection(series, sessions, symbol),
    dailySection(series, sessions, symbol),
    limitsSection(daily, series, sessions, symbol, coverage(flowDates), coverage(bookDates), endDate, warnings),
  ]

  return {
    symbol: 'Classements BRVM',
    name: 'Volume, performance, liquidité et pression, séance par séance',
    startDate,
    endDate,
    generatedOn: todayIso(),
    meta: [
      `Période : du ${startDate} au ${endDate}`,
      `${sessions.length} séances cotées, de la séance du ${sessions[0]} à celle du ${sessions[sessions.length - 1]}`,
      `${series.length} entreprises cotées, ${num(daily.quotes.length, 0)} lignes de cotation`,
      `Échanges relevés en séance (pression, heures) : ${coverage(flowDates)}`,
      `Carnet d'ordres de fin de séance : ${coverage(bookDates)}`,
      `Document produit par BRVM Insights le ${todayIso()}`,
    ],
    sections: sections.filter((s): s is DossierSection => s !== null),
    closes: daily.indices.map((i) => ({ date: i.date, close: i.value })),
    closesTitle: 'Indice BRVM Composite sur la période (points)',
    landscape: true,
    warnings,
  }
}

function guideSection(): DossierSection {
  return {
    title: 'Objet du document et lecture des chiffres',
    blocks: [
      paragraph('Ce document rassemble les classements de la BRVM et toutes les variations quotidiennes de la période. Il doit permettre de répondre à deux questions : quelles entreprises se prêtent au trading, et à quel moment y entrer et en sortir.'),
      subtitle('Comment lire les chiffres'),
      {
        type: 'list',
        items: [
          'Variation : écart entre la clôture de la séance et la clôture précédente, publié par la BRVM. Performance : écart entre la première et la dernière clôture de la période.',
          'Part acheteuse et part vendeuse : sens ESTIMÉ d’après le prix (il monte pendant le relevé : achat ; il baisse : vente), mesuré en valeur échangée. Les échanges à prix inchangé ne sont pas classés. Ce n’est pas un décompte d’ordres réels.',
          'Un astérisque (*) marque un écart qui dépasse ce que le hasard produit seul (plus de deux erreurs-types). Sans astérisque, ne rien conclure.',
          'Titres en attente et spread : carnet résiduel de fin de séance publié au Bulletin Officiel de la Cote.',
          'Prix extrêmes relevés : plus bas et plus haut vus dans les relevés pris toutes les dix minutes environ. Les vrais extrêmes de séance ne sont pas publiés.',
          'Les cours et volumes antérieurs à une division d’action sont ajustés.',
          '« — » veut dire donnée absente, jamais zéro.',
        ],
      },
    ],
  }
}

function profileSection(data: RankingsData, series: CompanySeries[], symbol: (id: number) => string): DossierSection {
  const performance = new Map((data.performance ?? []).map((r) => [r.company_id, r]))
  const liquidity = new Map((data.liquidity?.rows ?? []).map((r) => [r.company_id, r]))
  const rows = [...series].sort((a, b) => b.medianTurnover - a.medianTurnover).map((s) => {
    const l = liquidity.get(s.companyId)
    return [
      symbol(s.companyId),
      num(s.medianTurnover, 0),
      `${s.idle} / ${s.days.length}`,
      l?.liquidity_score != null ? num(l.liquidity_score, 0) : '—',
      percent(l?.avg_spread_percent),
      signed(performance.get(s.companyId)?.variation_percent ?? null),
      percent(s.volatility),
      percent(s.averageMove),
      `${s.up} / ${s.down} / ${s.flat}`,
      `${s.limitUp} / ${s.limitDown}`,
      s.best ? `${signed(s.best.variation)} (${frDate(s.best.date)})` : '—',
      s.worst ? `${signed(s.worst.variation)} (${frDate(s.worst.date)})` : '—',
      s.streak === 0 ? '—' : `${Math.abs(s.streak)} ${s.streak > 0 ? 'hausse(s)' : 'baisse(s)'}`,
    ]
  })
  return {
    title: 'Profil de trading de chaque entreprise',
    blocks: [
      paragraph('Une ligne par entreprise, de la plus échangée à la moins échangée (valeur médiane par séance). La valeur médiane dit combien il s’échange un jour ordinaire ; le mouvement moyen, sans tenir compte du sens, dit ce qu’une séance peut rapporter ou coûter.'),
      dense(
        ['Symbole', 'Valeur médiane / séance (FCFA)', 'Séances sans échange', 'Facilité de vente /100', 'Spread moyen', 'Performance', 'Écart-type quotidien', 'Mouvement moyen', 'Hausses / baisses / stables', `Séances à +${LIMIT_MOVE} % / -${LIMIT_MOVE} %`, 'Meilleure séance', 'Pire séance', 'Série en cours'],
        rows,
      ),
    ],
  }
}

function contextSection(daily: RankingsDaily, series: CompanySeries[], trends: Map<number, FactorTrend>, symbol: (id: number) => string): DossierSection {
  const blocks: DossierBlock[] = [paragraph('Ce qui entoure les cours : la tendance de la bourse et de ses secteurs, la valorisation, et les grandeurs extérieures dont dépendent les résultats des sociétés cotées.')]

  // Indices de la BRVM.
  const indices = new Map<string, RankingsDaily['index_series']>()
  for (const point of daily.index_series) indices.set(point.code, [...(indices.get(point.code) ?? []), point])
  if (indices.size > 0) {
    const extreme = (points: RankingsDaily['index_series'], pick: (a: number, b: number) => boolean) => points.reduce((a, b) => (pick(b.value, a.value) ? b : a))
    blocks.push(
      subtitle('Indices de la BRVM'),
      table(
        ['Indice', 'Début', 'Fin', 'Variation', 'Plus haut', 'Plus bas', 'Séances'],
        [...indices.values()].map((points) => {
          const [first, last] = [points[0], points[points.length - 1]]
          const [high, low] = [extreme(points, (a, b) => a > b), extreme(points, (a, b) => a < b)]
          return [first.name, num(first.value), num(last.value), signed(first.value > 0 ? (last.value / first.value - 1) * 100 : null), `${num(high.value)} (${frDate(high.date)})`, `${num(low.value)} (${frDate(low.date)})`, String(points.length)]
        }),
      ),
    )
    const months = [...new Set(daily.index_series.map((p) => p.date.slice(0, 7)))].sort()
    blocks.push(
      subtitle('Indices : variation mois par mois (%)'),
      paragraph('Du dernier cours du mois précédent au dernier cours du mois ; pour le premier mois, depuis la première séance de la période.'),
      dense(
        ['Mois', ...[...indices.values()].map((points) => points[0].name.replace(/^BRVM\s+[-–]\s+/, ''))],
        months.map((month) => [
          month,
          ...[...indices.values()].map((points) => {
            const inMonth = points.filter((p) => p.date.startsWith(month))
            const before = points.filter((p) => p.date < `${month}-01`).pop() ?? inMonth[0]
            const last = inMonth[inMonth.length - 1]
            return last && before && before.value > 0 ? signed((last.value / before.value - 1) * 100).replace(' %', '') : '—'
          }),
        ]),
      ),
    )
  }

  // Secteurs, tels que classés dans l'application.
  const bySector = new Map<string, CompanySeries[]>()
  const sectorOf = new Map(daily.companies.map((c) => [c.company_id, c.sector ?? 'Non classé']))
  for (const s of series) bySector.set(sectorOf.get(s.companyId) ?? 'Non classé', [...(bySector.get(sectorOf.get(s.companyId) ?? 'Non classé') ?? []), s])
  blocks.push(
    subtitle('Secteurs'),
    paragraph('Performance des titres de chaque secteur sur la période (moyenne simple, non pondérée par la taille).'),
    table(
      ['Secteur', 'Titres', 'Performance moyenne', 'Performance médiane', 'Meilleur titre', 'Moins bon titre', 'Valeur échangée (FCFA)'],
      [...bySector]
        .map(([sector, list]) => {
          const performances = list.map((s) => ({ id: s.companyId, value: performanceOf(s) })).filter((p): p is { id: number; value: number } => p.value !== null).sort((a, b) => b.value - a.value)
          return { sector, list, performances, mean: average(performances.map((p) => p.value)) }
        })
        .sort((a, b) => (b.mean ?? -Infinity) - (a.mean ?? -Infinity))
        .map(({ sector, list, performances, mean }) => [
          sector,
          String(list.length),
          signed(mean),
          signed(performances.length > 0 ? median(performances.map((p) => p.value)) : null),
          performances.length > 0 ? `${symbol(performances[0].id)} ${signed(performances[0].value)}` : '—',
          performances.length > 0 ? `${symbol(performances[performances.length - 1].id)} ${signed(performances[performances.length - 1].value)}` : '—',
          num(list.reduce((sum, s) => sum + s.days.reduce((acc, d) => acc + d.turnover, 0), 0), 0),
        ]),
    ),
  )

  // Valorisation officielle (bulletin) : médiane de la cote au début et à la fin.
  const valuation = valuationByCompany(daily)
  const pers = (pick: 'first' | 'last'): number[] => [...valuation.values()].flatMap((v) => (v[pick].per !== null && v[pick].per! > 0 ? [v[pick].per!] : []))
  const yields = (pick: 'first' | 'last'): number[] => [...valuation.values()].flatMap((v) => (v[pick].yield_net_percent !== null && v[pick].yield_net_percent! > 0 ? [v[pick].yield_net_percent!] : []))
  if (valuation.size > 0) {
    const dates = [...valuation.values()]
    blocks.push(
      subtitle('Valorisation de la cote'),
      paragraph('PER et rendement net officiels du bulletin de la cote. Médiane des sociétés bénéficiaires (PER) et de celles qui versent un dividende (rendement).'),
      table(
        ['Relevé', 'Date', 'PER médian', 'Sociétés avec PER', 'Rendement net médian', 'Sociétés avec rendement'],
        (['first', 'last'] as const).map((pick) => [pick === 'first' ? 'Début de période' : 'Fin de période', dates[0][pick].date, pers(pick).length > 0 ? num(median(pers(pick)), 1) : '—', String(pers(pick).length), yields(pick).length > 0 ? percent(median(yields(pick))) : '—', String(yields(pick).length)]),
      ),
    )
  }

  // Facteurs extérieurs.
  if (daily.factors.length > 0) {
    blocks.push(
      subtitle('Matières premières, dollar et taux'),
      paragraph('Évolutions dans l’unité de chaque série. Les matières premières sont en dollars : pour une société qui vend ou achète en FCFA, ajouter l’évolution du dollar. Séries mensuelles : moyenne du mois, publiée avec retard. Taux : niveau en points, et date de la dernière décision.'),
      table(
        ['Facteur', 'Nature', 'Unité', 'Au début de la période', 'Dernière valeur', 'Date', 'Sur la période', 'Sur 3 mois', 'Sur 12 mois', 'Source'],
        daily.factors.map((f) => {
          const t = trends.get(f.factor_id)
          const rate = f.category === 'taux'
          return [f.name, CATEGORIES[f.category] ?? f.category, f.unit, num(t?.atStart?.value), num(t?.last?.value), t?.last?.date ?? '—', rate ? '—' : signed(t?.overPeriod), rate ? '—' : signed(t?.over3Months), rate ? '—' : signed(t?.over12Months), f.source_name]
        }),
      ),
    )
    const monthly = daily.factors.filter((f) => f.category !== 'taux')
    const months = [...new Set(daily.factor_values.map((v) => v.date.slice(0, 7)))].sort()
    const monthValue = (factorId: number, month: string): number | null => average(daily.factor_values.filter((v) => v.factor_id === factorId && v.date.startsWith(month)).map((v) => v.value))
    blocks.push(
      subtitle('Facteurs : niveau mois par mois'),
      paragraph('Moyenne du mois, depuis treize mois avant le début de la période.'),
      dense(['Mois', ...monthly.map((f) => f.name)], months.map((month) => [month, ...monthly.map((f) => num(monthValue(f.factor_id, month)))])),
    )
  }
  return { title: 'Contexte de marché : indices, secteurs, valorisation, matières premières, dollar, taux', blocks }
}

const performanceOf = (s: CompanySeries): number | null => s.days[s.days.length - 1]?.sinceStart ?? null

function valuationByCompany(daily: RankingsDaily): Map<number, { first: RankingsDaily['valuation'][number]; last: RankingsDaily['valuation'][number] }> {
  const result = new Map<number, { first: RankingsDaily['valuation'][number]; last: RankingsDaily['valuation'][number] }>()
  for (const v of daily.valuation) {
    const known = result.get(v.company_id)
    result.set(v.company_id, known ? { first: known.first, last: v } : { first: v, last: v })
  }
  return result
}

/** Coût d'un aller-retour : frais d'achat et de vente, plus le spread moyen quand il est connu. */
function costSection(data: RankingsData, series: CompanySeries[], symbol: (id: number) => string): DossierSection {
  const fee = BACKTEST_DEFAULTS.fee_percent
  const spreads = new Map((data.liquidity?.rows ?? []).map((r) => [r.company_id, r.avg_spread_percent]))
  const rows = [...series].sort((a, b) => b.medianTurnover - a.medianTurnover).map((s) => {
    const spread = spreads.get(s.companyId) ?? null
    const cost = 2 * fee + (spread ?? 0)
    const a = amplitude(s, cost)
    return [symbol(s.companyId), num(s.medianTurnover, 0), percent(spread), `${percent(cost)}${spread === null ? ' (hors spread)' : ''}`, percent(a.one), percent(a.five), percent(a.twenty), percent(a.fiveBeyondCost, 0), percent(a.twentyBeyondCost, 0)]
  })
  return {
    title: 'Amplitude des mouvements face aux frais',
    blocks: [
      paragraph(`Un aller-retour coûte les frais d’achat, les frais de vente et le spread. Hypothèse : ${num(fee)} % de frais par ordre (réglage de l’écran Backtesting), soit ${num(2 * fee)} % plus le spread moyen du titre. Un mouvement plus petit que ce coût ne rapporte rien, même bien anticipé.`),
      paragraph('Mouvement médian : de combien la clôture s’écarte, dans un sens ou dans l’autre, en 1, 5 et 20 séances. Dernières colonnes : part des périodes de 5 et de 20 séances où ce mouvement dépasse le coût. Ce n’est pas une probabilité de gain : il faut encore avoir prévu le sens.'),
      dense(['Symbole', 'Valeur médiane / séance (FCFA)', 'Spread moyen', 'Coût d’un aller-retour', 'Mouvement médian 1 séance', '5 séances', '20 séances', '5 séances au-delà du coût', '20 séances au-delà du coût'], rows),
    ],
  }
}

function driversSection(daily: RankingsDaily, data: RankingsData, series: CompanySeries[], trends: Map<number, FactorTrend>, symbol: (id: number) => string): DossierSection {
  const composite = new Map(daily.indices.flatMap((i) => (i.variation_percent === null ? [] : [[i.date, i.variation_percent] as [string, number]])))
  const company = new Map(daily.companies.map((c) => [c.company_id, c]))
  const sectorMean = new Map<string, number | null>()
  for (const sector of new Set(daily.companies.map((c) => c.sector ?? 'Non classé'))) {
    sectorMean.set(sector, average(series.filter((s) => (company.get(s.companyId)?.sector ?? 'Non classé') === sector).flatMap((s) => (performanceOf(s) === null ? [] : [performanceOf(s)!]))))
  }
  const valuation = valuationByCompany(daily)
  const newsCount = new Map<number, number>()
  for (const n of daily.news) for (const id of (n.company_ids ?? '').split(',').filter(Boolean)) newsCount.set(Number(id), (newsCount.get(Number(id)) ?? 0) + 1)
  const factor = new Map(daily.factors.map((f) => [f.factor_id, f]))
  const usd = trends.get(daily.factors.find((f) => f.code === 'USD_XOF')?.factor_id ?? -1)?.over3Months ?? null
  // Évolution sur 3 mois ramenée en FCFA pour les séries en dollars : c'est en FCFA qu'elle touche les comptes.
  const change3m = (factorId: number): number | null => {
    const change = trends.get(factorId)?.over3Months ?? null
    if (change === null || !factor.get(factorId)?.unit.startsWith('USD')) return change
    return usd === null ? change : ((1 + change / 100) * (1 + usd / 100) - 1) * 100
  }
  const exposureRow = (who: string, e: RankingsDaily['company_factors'][number] | RankingsDaily['sector_factors'][number]): string[] => {
    const f = factor.get(e.factor_id)
    const rate = f?.category === 'taux'
    return [who, f?.name ?? `n° ${e.factor_id}`, ROLES[e.role] ?? e.role, e.direction > 0 ? 'Favorable' : e.direction < 0 ? 'Défavorable' : 'Incertain', rate ? '—' : signed(change3m(e.factor_id)), rate ? '—' : exposureReading(change3m(e.factor_id), e.direction), e.rationale]
  }
  const headers = ['Facteur', 'Rôle', 'Effet d’une hausse du facteur', 'Évolution sur 3 mois (FCFA)', 'Lecture', 'Pourquoi']
  const sectorName = new Map(daily.companies.flatMap((c) => (c.sector_id === null ? [] : [[c.sector_id, c.sector ?? ''] as [number, string]])))
  const performance = new Map((data.performance ?? []).map((r) => [r.company_id, r.total_return_percent]))

  return {
    title: 'Ce qui fait évoluer chaque entreprise',
    blocks: [
      paragraph('Quatre sources de mouvement, de la plus générale à la plus particulière : le marché entier, le secteur, les facteurs extérieurs, et ce qui est propre à la société (résultats, dividende, actualité).'),
      subtitle('Part du marché et du secteur'),
      paragraph('Bêta : de combien le titre bouge quand l’indice BRVM Composite bouge de 1 %. Part expliquée par le marché : carré de la corrélation des variations quotidiennes ; le reste vient du secteur, de la société ou du hasard. Sur un titre peu échangé, ces mesures sont tirées vers zéro par les séances sans cotation nouvelle.'),
      dense(
        ['Symbole', 'Secteur', 'Performance', 'Dividendes compris', 'Moyenne du secteur', 'Écart au secteur', 'Bêta', 'Corrélation au marché', 'Part expliquée par le marché', 'PER début > fin', 'Rendement net', 'Articles de presse'],
        series.map((s) => {
          const sector = company.get(s.companyId)?.sector ?? 'Non classé'
          const own = performanceOf(s)
          const mean = sectorMean.get(sector) ?? null
          const link = marketLink(s, composite)
          const v = valuation.get(s.companyId)
          return [
            symbol(s.companyId),
            sector,
            signed(own),
            signed(performance.get(s.companyId)),
            signed(mean),
            signed(own !== null && mean !== null ? own - mean : null),
            num(link.beta),
            num(link.correlation),
            link.correlation === null ? '—' : percent(link.correlation ** 2 * 100, 0),
            v ? `${num(v.first.per, 1)} > ${num(v.last.per, 1)}` : '—',
            percent(v?.last.yield_net_percent),
            String(newsCount.get(s.companyId) ?? 0),
          ]
        }),
      ),
      ...(daily.company_factors.length > 0
        ? [
            subtitle('Facteurs extérieurs, par entreprise'),
            paragraph('Liens enregistrés dans l’application entre une société et une matière première, le dollar ou un taux. Lecture : sens de la pression qu’exerce l’évolution des trois derniers mois. C’est un raisonnement économique, pas une corrélation mesurée.'),
            dense(['Symbole', ...headers], [...daily.company_factors].sort((a, b) => symbol(a.company_id).localeCompare(symbol(b.company_id))).map((e) => exposureRow(symbol(e.company_id), e))),
          ]
        : []),
      ...(daily.sector_factors.length > 0
        ? [
            subtitle('Facteurs extérieurs, par secteur'),
            paragraph('Valables pour toutes les sociétés du secteur, en plus de leurs facteurs propres.'),
            dense(['Secteur', ...headers], [...daily.sector_factors].sort((a, b) => (sectorName.get(a.sector_id) ?? '').localeCompare(sectorName.get(b.sector_id) ?? '')).map((e) => exposureRow(sectorName.get(e.sector_id) ?? `n° ${e.sector_id}`, e))),
          ]
        : []),
    ],
  }
}

/** Les séances à forte variation, avec ce qui s'est passé autour : marché, volume, presse, événements. */
function strongMovesSection(daily: RankingsDaily, series: CompanySeries[], symbol: (id: number) => string): DossierSection {
  const composite = new Map(daily.indices.map((i) => [i.date, i.variation_percent]))
  const newsOf = new Map<number, RankingsDaily['news']>()
  for (const n of daily.news) for (const id of (n.company_ids ?? '').split(',').filter(Boolean)) newsOf.set(Number(id), [...(newsOf.get(Number(id)) ?? []), n])
  const events = [
    ...daily.dividends.map((d) => ({ id: d.company_id, date: d.date, label: `dividende de ${num(d.net_amount)} FCFA payé le ${d.date}` })),
    ...daily.splits.map((d) => ({ id: d.company_id, date: d.date, label: `division de l’action le ${d.date}` })),
    ...daily.meetings.map((d) => ({ id: d.company_id, date: d.date, label: `assemblée générale le ${d.date}` })),
  ]
  const rows = series
    .flatMap((s) => {
      const usual = median(s.days.map((d) => d.volume))
      return s.days.flatMap((d, i) => {
        if (d.variation === null || Math.abs(d.variation) < STRONG_MOVE) return []
        // Presse : de la séance précédente à cette séance (un article du week-end est lu le lundi).
        const since = s.days[i - 1]?.date ?? shiftDays(d.date, -3)
        const press = (newsOf.get(s.companyId) ?? []).filter((n) => n.date > since && n.date <= d.date)
        const near = events.filter((e) => e.id === s.companyId && e.date >= shiftDays(d.date, -5) && e.date <= shiftDays(d.date, 5))
        const market = composite.get(d.date) ?? null
        return [{
          date: d.date,
          variation: d.variation,
          cells: [d.date, symbol(s.companyId), signed(d.variation), signed(market), usual > 0 ? `x ${num(d.volume / usual, 1)}` : '—', press.length > 0 ? [...new Set(press.map((n) => n.title))].join(' ; ') : '—', near.length > 0 ? near.map((e) => e.label).join(' ; ') : '—'],
          explained: press.length > 0 || near.length > 0,
        }]
      })
    })
    .sort((a, b) => b.date.localeCompare(a.date) || Math.abs(b.variation) - Math.abs(a.variation))
  return {
    title: 'Forts mouvements et ce qui les entoure',
    blocks: [
      paragraph(`Séances où un titre a varié d’au moins ${STRONG_MOVE} %. En face : la variation de l’indice ce jour-là, le volume rapporté au volume médian du titre, les articles parus depuis la séance précédente et les événements à cinq jours près. La proximité de dates ne prouve pas la cause. ${rows.filter((r) => r.explained).length} mouvement(s) sur ${rows.length} ont un article ou un événement en face ; les autres restent sans explication dans les données de l’application.`),
      ...(rows.length > 0 ? [dense(['Date', 'Symbole', 'Variation', 'BRVM Composite', 'Volume / médiane', 'Presse', 'Événement proche'], rows.map((r) => r.cells))] : [paragraph('Aucune séance de ce type sur la période.')]),
    ],
  }
}

function newsSection(daily: RankingsDaily, symbol: (id: number) => string): DossierSection | null {
  if (daily.news.length === 0) return null
  return {
    title: `Presse financière de la période (${daily.news.length} articles)`,
    blocks: [
      paragraph('Titres relevés par l’application, du plus récent au plus ancien, avec les sociétés citées. « Marché » : article général, sans société rattachée.'),
      dense(
        ['Date', 'Source', 'Sociétés', 'Titre', 'Lien'],
        daily.news.map((n) => [n.date, SOURCES[n.source] ?? n.source, n.company_ids ? n.company_ids.split(',').map((id) => symbol(Number(id))).join(', ') : 'Marché', n.title, n.url]),
      ),
    ],
  }
}

function volumeSection(rows: VolumeRankingRow[] | undefined): DossierSection | null {
  if (!rows?.length) return null
  return {
    title: 'Classement par volume',
    blocks: [
      dense(
        ['Rang', 'Symbole', 'Entreprise', 'Secteur', 'Volume échangé', 'Valeur échangée (FCFA)', 'Actions en circulation', 'Rotation', 'Restant (estimation)', 'Séances cotées'],
        rows.map((r, i) => [String(i + 1), r.symbol, r.name, r.sector ?? '—', num(r.total_volume, 0), num(r.total_turnover, 0), num(r.shares_outstanding, 0), percent(r.turnover_percent), num(r.shares_remaining_estimate, 0), String(r.trading_days)]),
      ),
      paragraph('Rotation : volume échangé divisé par les actions en circulation. Restant : actions en circulation moins volume échangé, jamais négatif ; une même action peut changer de mains plusieurs fois.'),
    ],
  }
}

function performanceSection(rows: PerformanceRankingRow[] | undefined): DossierSection | null {
  if (!rows?.length) return null
  return {
    title: 'Classement par performance',
    blocks: [
      dense(
        ['Rang', 'Symbole', 'Entreprise', 'Secteur', 'Première clôture', 'Dernière clôture', 'Performance', 'Dividendes compris', 'Séances cotées'],
        rows.map((r, i) => [r.variation_percent === null ? '—' : String(i + 1), r.symbol, r.name, r.sector ?? '—', num(r.first_close_price), num(r.last_close_price), signed(r.variation_percent), signed(r.total_return_percent), String(r.trading_days)]),
      ),
    ],
  }
}

function liquiditySection(result: LiquidityRankingResult | undefined): DossierSection | null {
  if (!result?.rows.length) return null
  // Les sept critères de l'onglet « Liquidité & pression », chacun avec son rang.
  const criteria: [string, (r: LiquidityRankingRow) => number | null, (v: number) => string, boolean?][] = [
    ['Facilité de vente /100', (r) => r.liquidity_score, (v) => num(v, 1)],
    ['Pression vendeuse', (r) => r.sell_pressure_percent, (v) => percent(v, 1)],
    ['Pression acheteuse', (r) => r.buy_pressure_percent, (v) => percent(v, 1)],
    ['En attente à la vente', (r) => r.avg_ask_qty, (v) => num(v, 0)],
    ['En attente à l’achat', (r) => r.avg_bid_qty, (v) => num(v, 0)],
    ['Titres échangés', (r) => (r.executed_volume > 0 ? r.executed_volume : null), (v) => num(v, 0)],
    ['Spread moyen', (r) => r.avg_spread_percent, (v) => percent(v), true],
  ]
  const ranks = criteria.map(([, value, , ascending]) => ranksBy(result.rows, value, ascending))
  const rows = [...result.rows].sort((a, b) => (b.liquidity_score ?? -1) - (a.liquidity_score ?? -1))
  return {
    title: 'Classement par liquidité et pression',
    blocks: [
      paragraph('Le rang sur chaque critère est entre parenthèses, dans l’ordre de l’écran Classements : valeurs les plus fortes en premier, sauf le spread, où le plus bas est premier.'),
      dense(
        ['Symbole', 'Entreprise', ...criteria.map(([label]) => label), 'Séances relevées'],
        rows.map((r) => [
          r.symbol,
          r.name,
          ...criteria.map(([, value, format], i) => {
            const v = value(r)
            return v === null ? '—' : `${format(v)} (${ranks[i].get(r.company_id)})`
          }),
          String(r.active_days),
        ]),
      ),
      paragraph(result.note),
    ],
  }
}

function timingSection(daily: RankingsDaily, series: CompanySeries[], sessions: string[], symbol: (id: number) => string): DossierSection {
  const means = sessionMeans(series)
  const market = marketWeekdays(means, weekdayOf)
  const middle = middleDate(sessions)
  const pooled = pooledFollowUps(series, middle)
  const star = (text: string, notable: boolean): string => (notable ? `${text} *` : text)
  const companyCells = series.flatMap((s) => weekdayStats(s.days, weekdayOf).filter((d) => d.count >= 5))
  const blocks: DossierBlock[] = [
    paragraph(`Régularités observées sur la période. Elles décrivent le passé et ne garantissent rien. Trois garde-fous sont donnés : l’astérisque (écart au-delà du hasard), les deux moitiés de la période (avant et à partir du ${middle}) et la référence (moyenne de toutes les séances). Une régularité qui change de signe d’une moitié à l’autre n’en est pas une.`),
    subtitle('Jour de la semaine, marché entier'),
    paragraph(`Une observation par séance (moyenne des variations des entreprises ce jour-là) : les titres montent et baissent ensemble, les compter un par un ferait croire à des milliers d’observations. Référence : ${signed(average(means.map((m) => m.mean)))} par séance, tous jours confondus.`),
    table(
      ['Jour', 'Variation moyenne', 'Séances', 'Part moyenne de titres en hausse', 'Première moitié', 'Seconde moitié'],
      WEEKDAYS.map((day, i) => [day, star(signed(market[i].average), market[i].notable), String(market[i].count), percent(market[i].upShare, 1), signed(market[i].firstHalf), signed(market[i].secondHalf)]).filter((_, i) => market[i].count > 0),
    ),
    subtitle('Jour de la semaine, par entreprise'),
    paragraph(`Variation moyenne, puis entre parenthèses la part de séances en hausse et le nombre de séances. ${companyCells.filter((d) => d.notable).length} case(s) sur ${companyCells.length} portent un astérisque ; le hasard seul en produit environ ${Math.round(companyCells.length * 0.05)}. Si les deux nombres sont proches, ce tableau ne montre aucun effet exploitable.`),
    dense(
      ['Symbole', ...WEEKDAYS],
      series.map((s) => [symbol(s.companyId), ...weekdayStats(s.days, weekdayOf).map((d) => (d.count === 0 ? '—' : star(`${signed(d.average)} (${num(d.upShare, 0)} %, ${d.count})`, d.notable)))]),
    ),
    subtitle('Séance suivante, toutes entreprises confondues'),
    paragraph(`Référence : ${signed(pooled.reference)} en moyenne pour une séance quelconque. Ces écarts sont à comparer au coût d’un aller-retour (${num(2 * BACKTEST_DEFAULTS.fee_percent)} % de frais plus le spread, voir « Amplitude des mouvements face aux frais ») : un effet de quelques dixièmes de point ne se négocie pas seul, il peut seulement aider à choisir le jour d’un ordre déjà décidé. Après une séance au plafond, l’achat à la clôture est rarement possible : il n’y a souvent plus de vendeurs, et le gain affiché n’est alors pas accessible.`),
    table(
      ['Situation', 'Variation moyenne le lendemain', 'Part de hausses', 'Cas', 'Première moitié', 'Seconde moitié'],
      FOLLOW_UP_CASES.map(({ label }, i) => [label, star(signed(pooled.rows[i].average), pooled.rows[i].notable), percent(pooled.rows[i].upShare, 0), num(pooled.rows[i].count, 0), signed(pooled.rows[i].firstHalf), signed(pooled.rows[i].secondHalf)]),
    ),
    subtitle('Séance suivante, par entreprise'),
    paragraph('Variation moyenne du lendemain, puis part de séances en hausse et nombre de cas. La première colonne donne la référence de l’entreprise : sa variation moyenne, toutes séances confondues.'),
    dense(
      ['Symbole', 'Toutes séances', ...FOLLOW_UP_CASES.map((c) => c.label)],
      series.map((s) => [symbol(s.companyId), signed(average(s.days.flatMap((d) => (d.variation === null ? [] : [d.variation])))), ...followUps(s).map((f) => (f.count === 0 ? '—' : `${signed(f.average)} (${num(f.upShare, 0)} %, ${f.count})`))]),
    ),
  ]
  if (daily.hourly.length > 0) {
    const hours = hourShares(daily.hourly)
    const label = (h: number | null): string => (h === null ? 'Fixing de clôture' : `${h} h à ${h + 1} h`)
    blocks.push(
      subtitle('Heure de la journée, toutes entreprises confondues'),
      paragraph('Heure du relevé, en valeur échangée (FCFA) : compter les titres ne décrirait que les actions à quelques dizaines de francs. La part acheteuse est calculée sur les seuls échanges dont le sens a pu être estimé.'),
      table(['Heure', 'Valeur échangée (FCFA)', 'Part du total', 'Part acheteuse'], hours.market.map((h) => [label(h.hour), num(h.value, 0), percent(h.share, 1), percent(h.buyShare, 1)])),
      subtitle('Heure de la journée, par entreprise'),
      paragraph('Part de la valeur échangée dans chaque tranche, puis entre parenthèses la part acheteuse.'),
      dense(
        ['Symbole', ...hours.market.map((h) => label(h.hour))],
        series.filter((s) => hours.byCompany.has(s.companyId)).map((s) => [
          symbol(s.companyId),
          ...hours.market.map((h) => {
            const cell = hours.byCompany.get(s.companyId)?.find((c) => c.hour === h.hour)
            return cell ? `${percent(cell.share, 0)} (${percent(cell.buyShare, 0)})` : '—'
          }),
        ]),
      ),
    )
  }
  return { title: 'À quel moment : régularités par jour, par heure et d’une séance à l’autre', blocks }
}

function spikesSection(series: CompanySeries[], symbol: (id: number) => string): DossierSection {
  const spikes = series.flatMap((s) => volumeSpikes(s)).sort((a, b) => b.date.localeCompare(a.date) || b.multiple - a.multiple)
  const referenceNext = average(series.flatMap((s) => s.days.slice(1).flatMap((d) => (d.variation === null ? [] : [d.variation]))))
  const referenceLater = driftOver(series, VOLUME_SPIKE_LATER)
  const groups: [string, typeof spikes][] = [
    ['Tous les cas', spikes],
    ['Volume inhabituel un jour de hausse', spikes.filter((s) => (s.variation ?? 0) > 0)],
    ['Volume inhabituel un jour de baisse', spikes.filter((s) => (s.variation ?? 0) < 0)],
    ['Volume inhabituel, cours inchangé', spikes.filter((s) => s.variation === 0)],
  ]
  const row = (label: string, list: typeof spikes): string[] => {
    const next = list.flatMap((s) => (s.next === null ? [] : [s.next]))
    const later = list.flatMap((s) => (s.later === null ? [] : [s.later]))
    const star = (values: number[], reference: number | null): string => `${signed(average(values))}${reference !== null && beyondChance(values, reference) ? ' *' : ''}`
    return [label, String(list.length), star(next, referenceNext), percent(share(next, (v) => v > 0), 0), star(later, referenceLater), percent(share(later, (v) => v > 0), 0)]
  }
  return {
    title: 'Séances à volume inhabituel et leur suite',
    blocks: [
      paragraph(`Séances où le volume a atteint au moins ${VOLUME_SPIKE} fois la médiane des ${VOLUME_SPIKE_BASE} séances précédentes de l’entreprise. Les ${VOLUME_SPIKE_BASE} premières séances de la période servent de référence et ne sont pas testées.`),
      ...(spikes.length === 0
        ? [paragraph('Aucune séance de ce type sur la période.')]
        : [
            paragraph('À comparer à la dernière ligne : ce que fait une séance quelconque. L’astérisque marque un écart avec cette référence qui dépasse le hasard ; sans astérisque, l’écart n’est pas établi. Les cas d’une même séance ne sont pas indépendants : l’astérisque est donc plutôt trop généreux.'),
            table(
              ['Situation', 'Cas', 'Séance suivante', 'Part de hausses', `Après ${VOLUME_SPIKE_LATER} séances`, 'Part de hausses'],
              [...groups.filter(([, list]) => list.length > 0).map(([label, list]) => row(label, list)), ['Référence : séance quelconque', '—', signed(referenceNext), '—', signed(referenceLater), '—']],
            ),
            dense(
              ['Date', 'Symbole', 'Volume', 'Multiple de la médiane', 'Variation du jour', 'Séance suivante', `Après ${VOLUME_SPIKE_LATER} séances`],
              spikes.map((s) => [s.date, symbol(s.companyId), num(s.volume, 0), `x ${num(s.multiple, 1)}`, signed(s.variation), signed(s.next), signed(s.later)]),
            ),
          ]),
    ],
  }
}

function eventsSection(daily: RankingsDaily, symbol: (id: number) => string): DossierSection | null {
  const events = [
    ...daily.dividends.map((d) => ({ date: d.date, id: d.company_id, kind: 'Paiement de dividende', detail: `${num(d.net_amount)} FCFA nets par action` })),
    ...daily.splits.map((s) => ({ date: s.date, id: s.company_id, kind: 'Division de l’action', detail: `1 action ancienne pour ${num(s.ratio, 4)} nouvelles` })),
    ...daily.meetings.map((m) => ({ date: m.date, id: m.company_id, kind: 'Assemblée générale', detail: '—' })),
  ].sort((a, b) => b.date.localeCompare(a.date))
  if (events.length === 0) return null
  return {
    title: 'Événements pouvant expliquer un mouvement',
    blocks: [
      paragraph('Le cours baisse normalement du montant du dividende à son détachement, qui a lieu avant le paiement : la date de détachement n’est pas publiée dans les données de l’application.'),
      dense(['Date', 'Symbole', 'Événement', 'Détail'], events.map((e) => [e.date, symbol(e.id), e.kind, e.detail])),
    ],
  }
}

function marketSection(daily: RankingsDaily, sessions: string[]): DossierSection {
  const byDate = new Map(sessions.map((date) => [date, [] as RankingsDaily['quotes']]))
  for (const q of daily.quotes) byDate.get(q.date)!.push(q)
  const index = new Map(daily.indices.map((i) => [i.date, i]))
  const flow = new Map<string, { executed: number; buy: number; sell: number }>()
  for (const f of daily.flow) {
    const day = flow.get(f.date) ?? { executed: 0, buy: 0, sell: 0 }
    flow.set(f.date, { executed: day.executed + f.executed_volume, buy: day.buy + f.buy_value, sell: day.sell + f.sell_value })
  }
  return {
    title: 'Marché séance par séance',
    blocks: [
      paragraph('Part acheteuse : en valeur échangée. Volumes relevés : part du volume officiel de la séance vue dans les relevés de la journée. En dessous de 90 %, la part acheteuse et les heures d’échange de cette séance reposent sur des relevés incomplets.'),
      dense(
        ['Date', 'Jour', 'BRVM Composite', 'Variation', 'Hausses', 'Baisses', 'Stables', 'Variation moyenne', 'Volume', 'Valeur (FCFA)', 'Part acheteuse', 'Volumes relevés'],
        [...sessions].reverse().map((date) => {
          const quotes = byDate.get(date)!
          const volume = quotes.reduce((sum, q) => sum + (q.volume ?? 0), 0)
          const known = quotes.filter((q) => q.variation_percent !== null).map((q) => q.variation_percent!)
          const f = flow.get(date)
          return [
            date,
            WEEKDAYS[weekdayOf(date)] ?? '—',
            num(index.get(date)?.value),
            signed(index.get(date)?.variation_percent),
            String(known.filter((v) => v > 0).length),
            String(known.filter((v) => v < 0).length),
            String(known.filter((v) => v === 0).length),
            signed(average(known)),
            num(volume, 0),
            num(quotes.reduce((sum, q) => sum + (q.turnover ?? 0), 0), 0),
            f && f.buy + f.sell > 0 ? percent((f.buy / (f.buy + f.sell)) * 100, 1) : '—',
            f && volume > 0 ? percent((f.executed / volume) * 100, 0) : '—',
          ]
        }),
      ),
    ],
  }
}

function matrixSection(series: CompanySeries[], sessions: string[], symbol: (id: number) => string): DossierSection {
  const blocks: DossierBlock[] = [paragraph('Variation de chaque entreprise à chaque séance, en %. Une colonne par entreprise : la lecture de haut en bas donne son évolution, de la séance la plus récente à la plus ancienne.')]
  const byDate = series.map((s) => new Map(s.days.map((d) => [d.date, d.variation])))
  for (let from = 0; from < series.length; from += MATRIX_COLUMNS) {
    const slice = series.slice(from, from + MATRIX_COLUMNS)
    blocks.push(
      subtitle(`De ${symbol(slice[0].companyId)} à ${symbol(slice[slice.length - 1].companyId)}`),
      dense(['Date', ...slice.map((s) => symbol(s.companyId))], [...sessions].reverse().map((date) => [date, ...slice.map((_, i) => signed(byDate[from + i].get(date)).replace(' %', ''))])),
    )
  }
  return { title: 'Variations quotidiennes : tableau croisé', blocks }
}

function dailySection(series: CompanySeries[], sessions: string[], symbol: (id: number) => string): DossierSection {
  const byDate = new Map<string, { id: number; day: CompanySeries['days'][number] }[]>(sessions.map((date) => [date, []]))
  for (const s of series) for (const day of s.days) byDate.get(day.date)!.push({ id: s.companyId, day })
  const blocks: DossierBlock[] = [
    paragraph('Les trois classements refaits à chaque séance, de la plus récente à la plus ancienne. Les entreprises sont dans l’ordre des performances du jour ; leur rang par volume est dans la deuxième colonne. « Depuis le début » : évolution de la clôture depuis la première séance de la période.'),
  ]
  for (const date of [...sessions].reverse()) {
    const rows = byDate.get(date)!
    const byVolume = ranksBy(rows.map((r) => ({ company_id: r.id, volume: r.day.volume })), (r) => (r.volume > 0 ? r.volume : null))
    rows.sort((a, b) => (b.day.variation ?? -Infinity) - (a.day.variation ?? -Infinity) || b.day.turnover - a.day.turnover)
    blocks.push(
      { type: 'subtitle', text: `${WEEKDAYS[weekdayOf(date)] ?? ''} ${date}`.trim(), newPage: true },
      dense(
        ['Rang', 'Rang vol.', 'Symbole', 'Ouverture', 'Clôture', 'Variation', 'Depuis le début', 'Bas relevé', 'Haut relevé', 'Volume', 'Valeur (FCFA)', 'Part achat', 'Part vente', 'Attente vente', 'Attente achat', 'Spread'],
        rows.map(({ id, day: d }, i) => [
          String(i + 1),
          d.volume > 0 ? String(byVolume.get(id)) : '—',
          symbol(id),
          num(d.open),
          num(d.close),
          signed(d.variation),
          signed(d.sinceStart),
          num(d.lowSeen),
          num(d.highSeen),
          num(d.volume, 0),
          num(d.turnover, 0),
          percent(d.buyShare, 0),
          percent(d.buyShare === null ? null : 100 - d.buyShare, 0),
          num(d.askQty, 0),
          num(d.bidQty, 0),
          percent(d.spread),
        ]),
      ),
    )
  }
  return { title: 'Classements séance par séance', blocks }
}

function limitsSection(daily: RankingsDaily, series: CompanySeries[], sessions: string[], symbol: (id: number) => string, flowCoverage: string, bookCoverage: string, endDate: string, warnings: string[]): DossierSection {
  // Variation publiée différente de l'écart entre les deux clôtures enregistrées : l'une des deux est fausse, ou une séance manque.
  const mismatches = series.flatMap((s) =>
    s.days.flatMap((d, i) => {
      const previous = s.days[i - 1]
      if (!previous || d.variation === null || previous.close <= 0) return []
      const computed = (d.close / previous.close - 1) * 100
      return Math.abs(computed - d.variation) > 0.5 ? [[d.date, symbol(s.companyId), num(previous.close), num(d.close), signed(d.variation), signed(computed)]] : []
    }),
  )
  const missing = series.filter((s) => s.days.length < sessions.length).map((s) => `${symbol(s.companyId)} (${sessions.length - s.days.length})`)
  const last = sessions[sessions.length - 1]
  const gaps = missingSessions(sessions, daily.holidays)
  return {
    title: 'Limites de ce document',
    blocks: [
      {
        type: 'list',
        items: [
          `Échanges relevés en séance : ${flowCoverage}. Avant cette date, pression et heures d’échange n’existent pas.`,
          `Carnet d’ordres de fin de séance : ${bookCoverage}. Il n’est disponible que pour les bulletins déjà lus par l’application.`,
          'Le score de facilité de vente porte sur l’historique récent (45 à 90 jours avant l’export), quelle que soit la période choisie.',
          'Les frais de courtage ne sont comptés que dans la rubrique « Amplitude des mouvements face aux frais », sur une hypothèse de taux. L’impôt et l’effet d’un ordre important sur le cours ne sont comptés nulle part.',
          'Matières premières : séries mensuelles publiées avec un à deux mois de retard. Taux de la BCEAO : seules les décisions enregistrées dans l’application sont connues.',
          'Presse : titres relevés automatiquement sur deux sites ; une actualité absente de cette liste a pu exister.',
          ...(last === todayIso() && endDate >= last ? [`La séance du ${last} est celle du jour de l’export : ses chiffres peuvent être provisoires.`] : []),
          ...(gaps.length > 0 ? [`Séances absentes de la base (jours ouvrés sans cotation, hors fermetures connues de la bourse) : ${gaps.join(', ')}. La séance suivante cumule alors plusieurs jours de mouvement, et les calculs « séance suivante » sautent ces dates.`] : []),
          ...(missing.length > 0 ? [`Entreprises absentes de certaines séances (nombre de séances manquantes) : ${missing.join(', ')}.`] : []),
          ...(daily.indices.length === 0 ? ['L’indice BRVM Composite n’est pas disponible sur la période.'] : []),
          ...warnings.map((w) => `Rubrique non chargée. ${w}`),
        ],
      },
      ...(mismatches.length > 0
        ? [
            subtitle(`Variations à vérifier (${mismatches.length})`),
            paragraph('La variation publiée s’écarte de plus d’un demi-point du calcul entre les deux clôtures enregistrées. Causes possibles : une séance absente juste avant, ou un cours de référence ajusté par la bourse (détachement de dividende).'),
            dense(['Date', 'Symbole', 'Clôture précédente', 'Clôture', 'Variation publiée', 'Variation recalculée'], mismatches),
          ]
        : []),
    ],
  }
}

