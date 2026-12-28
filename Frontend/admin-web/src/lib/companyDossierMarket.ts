import { callApi } from './apiClient'
import { analysisBlocks, settleRequests } from './companyDossierExtras'
import { dateOnly, fcfa, keyValues, num, numberOrNull, paragraph, pctText, percent, subtitle, table, text } from './dossierModel'
import type { DossierBlock, DossierSection, Value } from './dossierModel'
import { documentBlocks, markdownToBlocks } from './dossierText'
import type {
  BulletinAnalysis,
  BulletinSummary,
  Company,
  CompanySectorFactorsData,
  CompanyDocumentAnalysis,
  CompanyDocumentDetail,
  CompanyDocumentSummary,
  CompanySignal,
  ExternalAnalysisSummary,
  IndexHistoryPoint,
  MarketFactorsOverview,
  MarketNewsItem,
  MarketIndex,
  MarketStatsListResult,
  PriceAlert,
} from './types'

/**
 * Troisième volet du dossier : le marché autour de l'entreprise (indices,
 * tendance des séances, secteurs, signaux de toutes les valeurs, facteurs de
 * marché) et ce que les bulletins officiels de la cote disent d'elle.
 * Lecture seule : aucune extraction ni analyse n'est lancée.
 */

const MAX_BULLETIN_ANALYSES = 10

interface BulletinMetric {
  publish_date: string
  close_price: Value
  per: Value
  yield_net_percent: Value
  bulletin_title: string
}
interface BulletinMetrics {
  metrics: BulletinMetric[]
  pending_count: number
}
interface BulletinStats {
  total_bulletins: number
  analyzed_bulletins: number
  pending_bulletins: number
  sentiment_distribution: { sentiment: string; count: number }[]
  market_trend: { bulletin_id: number; publish_date: string; sentiment: string | null; total_volume: Value; total_turnover: Value; advancers_count: Value; decliners_count: Value; unchanged_count: Value }[]
}
interface BreadthDay {
  date: string
  total: Value
  gainers: Value
  losers: Value
  unchanged: Value
  avg_change: Value
}
interface SectorDay {
  sector_id: number
  sector_name: string
  companies_count: Value
  avg_variation: Value
  total_volume: Value
  total_turnover: Value
  gainers: Value
  losers: Value
}
type SignalRow = CompanySignal & { atr_14?: number | null; atr_relative_percent?: number | null }

export interface MarketData {
  indices?: { index: MarketIndex; points: IndexHistoryPoint[] }[]
  breadth?: BreadthDay[]
  sectors?: SectorDay[]
  signals?: SignalRow[]
  factorsOverview?: MarketFactorsOverview
  bulletins?: BulletinSummary[]
  bulletinMetrics?: BulletinMetrics
  marketStats?: MarketStatsListResult
  bulletinStats?: BulletinStats
  bulletinAnalyses?: (BulletinAnalysis | null)[]
  documents?: CompanyDocumentSummary[]
  documentAnalyses?: CompanyDocumentAnalysis[]
  documentTexts?: CompanyDocumentDetail[]
  alerts?: PriceAlert[]
  externalAnalyses?: ExternalAnalysisSummary[]
  press?: MarketNewsItem[]
  sectorFactors?: CompanySectorFactorsData
}

export const MARKET_LABELS: Record<keyof MarketData, string> = {
  indices: 'Indices boursiers',
  breadth: 'Tendance des séances',
  sectors: 'Secteurs',
  signals: 'Signaux techniques du marché',
  factorsOverview: 'Facteurs de marché',
  bulletins: 'Bulletins officiels de la cote',
  bulletinMetrics: 'Bulletins — chiffres de l’entreprise',
  marketStats: 'Bulletins — statistiques du marché',
  bulletinStats: 'Bulletins — synthèse des analyses',
  bulletinAnalyses: 'Bulletins — analyses enregistrées',
  documents: 'Documents déposés',
  documentAnalyses: 'Analyses des documents déposés',
  documentTexts: 'Texte des documents déposés',
  alerts: 'Alertes de cours',
  externalAnalyses: 'Historique des analyses',
  press: 'Presse financière — texte des articles',
  sectorFactors: 'Facteurs de marché du secteur d’activité',
}

export async function loadDossierMarket(company: Company, startDate: string, endDate: string): Promise<{ data: MarketData; warnings: string[] }> {
  const id = company.company_id
  const period = { start_date: startDate, end_date: endDate }
  // La liste des bulletins sert à deux requêtes : on ne la demande qu'une fois.
  const bulletins = callApi<BulletinSummary[]>('api_bulletins.php', 'list', period)
  const documents = callApi<CompanyDocumentSummary[]>('api_company_documents.php', 'list', { company_id: id })
  return settleRequests<MarketData>(
    {
      indices: async () => {
        const list = (await callApi<MarketIndex[]>('api_market.php', 'indices', { sub_action: 'list' })) ?? []
        return Promise.all(list.map(async (index) => ({ index, points: (await callApi<IndexHistoryPoint[]>('api_market.php', 'indices', { sub_action: 'history', code: index.code, ...period })) ?? [] })))
      },
      breadth: () => callApi('api_market.php', 'market_breadth', period),
      sectors: () => callApi('api_market.php', 'sector_performance', {}),
      signals: () => callApi('api_signals.php', 'list', {}),
      factorsOverview: () => callApi('api_market_factors.php', 'overview', {}),
      bulletins: () => bulletins,
      bulletinMetrics: () => callApi('api_bulletin_stock_metrics.php', 'list', { company_id: id }),
      marketStats: () => callApi('api_bulletin_market_stats.php', 'list', period),
      bulletinStats: () => callApi('api_bulletin_analysis.php', 'stats', period),
      bulletinAnalyses: async () => {
        const analyzed = ((await bulletins) ?? []).filter((b) => b.analyses_count > 0).sort((a, b) => b.publish_date.localeCompare(a.publish_date)).slice(0, MAX_BULLETIN_ANALYSES)
        return Promise.all(analyzed.map((b) => callApi<BulletinAnalysis | null>('api_bulletin_analysis.php', 'get', { bulletin_id: b.id })))
      },
      documents: () => documents,
      documentAnalyses: () => callApi('api_company_document_analysis.php', 'history', { company_id: id }),
      documentTexts: async () => Promise.all(((await documents) ?? []).filter((d) => d.text_extracted).map((d) => callApi<CompanyDocumentDetail>('api_company_documents.php', 'get', { id: d.id }))),
      alerts: () => callApi('api_price_alerts.php', 'list', {}),
      press: () => callApi('api_market_factors.php', 'news', { company_id: id, limit: 1000, with_content: true }),
      sectorFactors: () => callApi('api_market_factors.php', 'sector', { company_id: id, news_limit: 1000, with_content: true }),
      externalAnalyses: () => callApi('api_company_external_analyses.php', 'list', { company_id: id, with_content: true }),
    },
    MARKET_LABELS,
  )
}

const section = (title: string, blocks: DossierBlock[]): DossierSection | null => (blocks.length > 0 ? { title, blocks } : null)

/** Écrans « Indices », « Marché » et « Signaux techniques » : ce que fait le marché pendant que l'action bouge. */
export function marketContextSection(company: Company, m: MarketData, companyReturnPercent: number | null): DossierSection | null {
  const blocks: DossierBlock[] = []
  const indices = (m.indices ?? [])
    .map(({ index, points }) => {
      const closes = [...points].sort((a, b) => a.date.localeCompare(b.date)).map((p) => ({ date: p.date, close: numberOrNull(p.close) })).filter((p): p is { date: string; close: number } => p.close !== null)
      if (closes.length === 0) return null
      const first = closes[0]
      const last = closes[closes.length - 1]
      const values = closes.map((p) => p.close)
      return { name: index.name, first, last, change: first.close !== 0 ? ((last.close - first.close) / first.close) * 100 : null, high: Math.max(...values), low: Math.min(...values), sessions: closes.length }
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
  if (indices.length > 0) {
    blocks.push(
      subtitle('Indices sur la période'),
      table(
        ['Indice', 'Début', 'Fin', 'Variation', 'Plus haut', 'Plus bas', 'Séances', `Écart de ${company.symbol}`],
        indices.map((i) => [i.name, `${num(i.first.close)} (${i.first.date})`, `${num(i.last.close)} (${i.last.date})`, pctText(i.change), num(i.high), num(i.low), String(i.sessions), companyReturnPercent !== null && i.change !== null ? `${pctText(companyReturnPercent - i.change)}` : '—']),
      ),
    )
    if (companyReturnPercent !== null) blocks.push(paragraph(`Sur la même période, ${company.symbol} fait ${pctText(companyReturnPercent)} (cours seul). La dernière colonne est la différence, en points, avec chaque indice.`))
  }

  const breadth = [...(m.breadth ?? [])].sort((a, b) => b.date.localeCompare(a.date))
  if (breadth.length > 0) {
    const up = breadth.filter((d) => (numberOrNull(d.gainers) ?? 0) > (numberOrNull(d.losers) ?? 0)).length
    blocks.push(
      subtitle('Tendance des séances'),
      paragraph(`${breadth.length} séances relevées : les hausses l’emportent sur les baisses lors de ${up} d’entre elles.`),
      table(['Date', 'Valeurs en hausse', 'En baisse', 'Inchangées', 'Variation moyenne'], breadth.map((d) => [d.date, num(d.gainers, 0), num(d.losers, 0), num(d.unchanged, 0), pctText(d.avg_change)])),
    )
  }

  const sectors = [...(m.sectors ?? [])].sort((a, b) => (numberOrNull(b.avg_variation) ?? 0) - (numberOrNull(a.avg_variation) ?? 0))
  if (sectors.length > 0) {
    blocks.push(
      subtitle('Secteurs à la dernière séance'),
      table(['Secteur', 'Valeurs', 'Variation moyenne', 'En hausse', 'En baisse', 'Volume', 'Valeur échangée'], sectors.map((s) => [s.sector_name, num(s.companies_count, 0), pctText(s.avg_variation), num(s.gainers, 0), num(s.losers, 0), num(s.total_volume, 0), num(s.total_turnover, 0)])),
    )
  }

  const signals = m.signals ?? []
  const mine = signals.find((s) => s.company_id === company.company_id)
  if (signals.length > 0) {
    const counts = new Map<string, number>()
    for (const signal of signals) counts.set(signal.label, (counts.get(signal.label) ?? 0) + 1)
    blocks.push(
      subtitle('Signaux techniques de tout le marché'),
      table(['Signal', 'Nombre de valeurs', `Dont ${company.symbol}`], [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]) => [label, String(count), mine?.label === label ? 'Oui' : ''])),
    )
    if (mine) {
      const amplitude = keyValues([
        ['Amplitude moyenne d’une séance (ATR 14)', fcfa(mine.atr_14, 2)],
        ['Amplitude rapportée au cours', percent(mine.atr_relative_percent)],
        ['Signal plafonné parce que le titre est peu liquide', mine.confidence_penalized_by_liquidity ? 'Oui' : 'Non'],
      ])
      blocks.push(amplitude)
      const peers = signals.filter((s) => s.sector !== null && s.sector === mine.sector).sort((a, b) => (b.score ?? -9) - (a.score ?? -9))
      if (peers.length > 1) {
        blocks.push(
          subtitle(`Signaux des valeurs du secteur ${mine.sector}`),
          table(['Valeur', 'Cours', 'Variation du jour', 'Signal', 'Score', 'RSI 14', 'Liquidité'], peers.map((s) => [s.symbol, num(s.close_price), pctText(s.variation_percent), s.label, num(s.score, 0), num(s.details?.rsi?.value, 1), text(s.liquidity)])),
        )
      }
    }
  }
  return section('Contexte de marché — indices, secteurs, signaux', blocks)
}

const CATEGORIES: Record<string, string> = { matiere_premiere: 'Matière première', change: 'Change', taux: 'Taux' }

/** Écran « Facteurs de marché », onglet Facteurs : tous les facteurs suivis, que l'entreprise y soit exposée ou non. */
export function factorsOverviewSection(company: Company, m: MarketData): DossierSection | null {
  const factors = m.factorsOverview?.factors ?? []
  if (factors.length === 0) return null
  const exposed = new Set((m.factorsOverview?.exposures ?? []).filter((e) => e.company_id === company.company_id).map((e) => e.factor_code))
  const blocks: DossierBlock[] = [
    paragraph(exposed.size > 0 ? `${company.symbol} est directement exposée à ${exposed.size} de ces facteurs (colonne « Exposée ») ; le détail figure dans la rubrique « Facteurs externes ».` : `Aucune exposition directe n’est enregistrée pour ${company.symbol} : ces facteurs décrivent l’environnement général (taux, change, matières premières).`),
    table(
      ['Facteur', 'Type', 'Dernière valeur', 'Date', '1 mois', '3 mois', '12 mois', '12 mois en FCFA', 'Source', 'Exposée'],
      factors.map((f) => [f.name, CATEGORIES[f.category] ?? f.category, f.last_value !== null ? `${num(f.last_value)} ${f.unit}` : '—', dateOnly(f.last_date), pctText(f.change_1m_percent, 1), pctText(f.change_3m_percent, 1), pctText(f.change_12m_percent, 1), pctText(f.change_12m_xof_percent, 1), f.source_name, exposed.has(f.code) ? 'Oui' : '']),
    ),
  ]
  const decisions = factors.flatMap((f) => (f.decisions ?? []).map((d) => [d.date, f.name, `${num(d.value)} ${f.unit}`])).sort((a, b) => b[0].localeCompare(a[0]))
  if (decisions.length > 0) blocks.push(subtitle('Décisions de taux de la BCEAO'), table(['Date', 'Taux', 'Niveau'], decisions))
  return section('Facteurs de marché — vue d’ensemble', blocks)
}

const SENTIMENTS: Record<string, string> = { haussier: 'Haussier', baissier: 'Baissier', neutre: 'Neutre', mixte: 'Mixte' }

/** Écran « Bulletins » : ce que les bulletins officiels de la cote contiennent sur l'entreprise et sur le marché. */
export function bulletinsSection(company: Company, m: MarketData, startDate: string, endDate: string): DossierSection | null {
  const blocks: DossierBlock[] = []
  const metrics = [...(m.bulletinMetrics?.metrics ?? [])].sort((a, b) => b.publish_date.localeCompare(a.publish_date))
  if (metrics.length > 0) {
    blocks.push(
      subtitle(`${company.symbol} dans les bulletins officiels (${metrics.length} relevés)`),
      table(['Bulletin du', 'Cours de clôture', 'PER publié', 'Rendement net publié'], metrics.map((x) => [x.publish_date, num(x.close_price), num(x.per), percent(x.yield_net_percent)])),
    )
    if ((m.bulletinMetrics?.pending_count ?? 0) > 0) blocks.push(paragraph(`${m.bulletinMetrics?.pending_count} bulletin(s) n’ont pas encore été dépouillés dans l’application : leurs chiffres manquent ci-dessus.`))
  }

  const days = [...(m.marketStats?.days ?? [])].sort((a, b) => b.publish_date.localeCompare(a.publish_date))
  if (days.length > 0) {
    blocks.push(
      subtitle('Statistiques du marché des actions, bulletin par bulletin'),
      table(
        ['Date', 'Capitalisation', 'Volume', 'Valeur échangée', 'Titres échangés', 'En hausse', 'En baisse', 'Inchangés', 'PER moyen', 'Rendement moyen'],
        days.map((d) => [d.publish_date, num(d.actions_capitalization, 0), num(d.actions_volume, 0), num(d.actions_value_traded, 0), num(d.actions_titles_traded, 0), num(d.actions_titles_up, 0), num(d.actions_titles_down, 0), num(d.actions_titles_unchanged, 0), num(d.per_moyen_marche), percent(d.taux_rendement_moyen)]),
      ),
      table(
        ['Date', 'Rentabilité moyenne', 'Ratio de liquidité', 'Ratio de satisfaction', 'Ratio de tendance', 'Ratio de couverture', 'Rotation moyenne', 'Prime de risque', 'Capitalisation obligataire'],
        days.map((d) => [d.publish_date, percent(d.taux_rentabilite_moyen), num(d.ratio_moyen_liquidite), num(d.ratio_moyen_satisfaction), num(d.ratio_moyen_tendance), num(d.ratio_moyen_couverture), num(d.taux_rotation_moyen), num(d.prime_risque_marche), num(d.obligations_capitalization, 0)]),
      ),
    )
  }

  const stats = m.bulletinStats
  if (stats && stats.analyzed_bulletins > 0) {
    blocks.push(subtitle('Analyses de bulletins enregistrées'), paragraph(`${stats.analyzed_bulletins} bulletin(s) analysé(s) sur ${stats.total_bulletins} pour la période.`))
    if ((stats.sentiment_distribution ?? []).length > 0) blocks.push(table(['Climat de la séance', 'Nombre de bulletins'], stats.sentiment_distribution.map((s) => [SENTIMENTS[s.sentiment] ?? s.sentiment, String(s.count)])))
    if ((stats.market_trend ?? []).length > 0) {
      blocks.push(table(['Date', 'Climat', 'Volume', 'Valeur échangée', 'En hausse', 'En baisse', 'Inchangées'], [...stats.market_trend].sort((a, b) => b.publish_date.localeCompare(a.publish_date)).map((t) => [t.publish_date, t.sentiment ? (SENTIMENTS[t.sentiment] ?? t.sentiment) : '—', num(t.total_volume, 0), num(t.total_turnover, 0), num(t.advancers_count, 0), num(t.decliners_count, 0), num(t.unchanged_count, 0)])))
    }
  }
  for (const item of m.bulletinAnalyses ?? []) {
    const a = item?.analysis
    if (!item || item.status !== 'success' || !a) continue
    blocks.push(subtitle(`Bulletin du ${item.bulletin.publish_date} — analyse ${item.provider === 'manuel' ? 'saisie à la main' : `${item.provider} / ${item.model}`}`))
    const prose: [string, string | null | undefined][] = [
      ['Résumé de la séance', a.session_summary],
      ['Mouvements notables', a.notable_movements],
      ['Secteurs', a.sector_trends],
      ['Anomalies ou alertes', a.anomalies_or_alerts],
      ['Climat', a.sentiment ? `${SENTIMENTS[a.sentiment.verdict] ?? a.sentiment.verdict}. ${a.sentiment.rationale}` : null],
    ]
    for (const [label, value] of prose) if (value && value.trim() !== '') blocks.push(paragraph(`${label}. ${value.trim()}`))
  }

  const bulletins = [...(m.bulletins ?? [])].sort((a, b) => b.publish_date.localeCompare(a.publish_date))
  if (bulletins.length > 0) {
    blocks.push(
      subtitle(`Bulletins officiels du ${startDate} au ${endDate} (${bulletins.length})`),
      table(['Date', 'Titre', 'Texte lu par l’application', 'Analyses', 'Lien'], bulletins.map((b) => [b.publish_date, b.title, b.text_extracted ? 'Oui' : 'Non', String(b.analyses_count), b.file_url])),
    )
  }
  return section('Bulletins officiels de la cote', blocks)
}

/** Documents déposés à la main sur la fiche de l'entreprise, leurs analyses et leur texte. */
export function documentsSection(m: MarketData): DossierSection | null {
  const documents = m.documents ?? []
  if (documents.length === 0) return null
  const blocks: DossierBlock[] = [
    table(['Déposé le', 'Titre', 'Fichier', 'Texte lu', 'Analyses'], [...documents].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)).map((d) => [dateOnly(d.uploaded_at), d.title, d.original_filename, d.text_extracted ? 'Oui' : 'Non', String(d.analyses_count)])),
  ]
  for (const item of (m.documentAnalyses ?? []).filter((a) => a.status === 'success' && a.analysis)) {
    blocks.push(...analysisBlocks(`Analyse — ${item.document.title} (déposé le ${dateOnly(item.document.uploaded_at)})`, item))
  }
  return section('Documents déposés sur la fiche', blocks)
}

/** Texte des documents déposés, à joindre à l'annexe des textes intégraux. */
export function documentTextBlocks(m: MarketData): DossierBlock[] {
  return (m.documentTexts ?? []).flatMap((d) => {
    const { blocks } = documentBlocks(d ?? {})
    return blocks.length > 0 ? [subtitle(`Document déposé — ${d.title} (${dateOnly(d.uploaded_at)})`), ...blocks] : []
  })
}

const ALERT_TYPES: Record<PriceAlert['alert_type'], string> = { above: 'Cours au-dessus de', below: 'Cours en dessous de', change_percent: 'Variation du jour de' }

export function alertsSection(companyId: number, m: MarketData): DossierSection | null {
  const alerts = (m.alerts ?? []).filter((a) => a.company_id === companyId)
  if (alerts.length === 0) return null
  return section('Alertes de cours posées sur cette valeur', [
    table(
      ['Créée le', 'Condition', 'Seuil', 'Active', 'Déclenchée'],
      alerts.map((a) => [dateOnly(a.created_at), ALERT_TYPES[a.alert_type], a.alert_type === 'change_percent' ? percent(a.target_percent) : num(a.target_price), Number(a.active) === 1 ? 'Oui' : 'Non', Number(a.triggered) === 1 ? `Oui, le ${dateOnly(a.triggered_at)}` : 'Non']),
    ),
  ])
}

const PRESS_SOURCES: Record<string, string> = { sika_finance: 'Sika Finance', financial_afrik: 'Financial Afrik', sika_communique: 'Communiqué de la société (Sika Finance)' }

/** État de la copie du texte d'un article, tel qu'il s'écrit dans les tableaux du dossier. */
const copyState = (a: MarketNewsItem): string => {
  if (!a.content) return a.content_status === 'echec' ? 'Non récupéré' : 'En attente de relevé'
  return `${a.is_partial ? 'Extrait (article réservé aux abonnés)' : 'Texte complet'}${a.is_manual ? ', corrigé à la main' : ''}`
}

/** Texte enregistré d'un article, paragraphe par paragraphe ; rien si aucune copie n'est gardée. */
function articleBlocks(article: MarketNewsItem): DossierBlock[] {
  if (!article.content) return []
  const blocks: DossierBlock[] = [subtitle(`${dateOnly(article.published_at)} — ${article.title}`)]
  if (article.is_partial) blocks.push(paragraph('Article réservé aux abonnés du site : seul l’extrait public a pu être enregistré.'))
  if (article.is_manual) blocks.push(paragraph(`Texte saisi ou corrigé à la main dans l’application${article.content_updated_at ? ` le ${dateOnly(article.content_updated_at)}` : ''}.`))
  blocks.push(...article.content.split(/\n{2,}/).map((part) => part.trim()).filter((part) => part !== '').map((part) => paragraph(part)))
  return blocks
}

const ROLES: Record<string, string> = { revenu: 'Prix de vente', cout: 'Coût', economie: 'Environnement' }
const PRESSURES: Record<string, string> = { favorable: 'Vent porteur', defavorable: 'Vent contraire', a_surveiller: 'À surveiller', neutre: 'Stable', inconnu: '—' }

/**
 * Onglet « Facteurs de marché » de la fiche : ce qui pèse sur le secteur
 * d'activité de l'entreprise, sur ses concurrentes cotées, et la presse du
 * secteur avec le texte gardé en copie. Les articles déjà repris dans la
 * rubrique de presse de l'entreprise ne sont pas recopiés une seconde fois.
 */
export function sectorFactorsSection(company: Company, m: MarketData): { section: DossierSection | null; limits: string[] } {
  const data = m.sectorFactors
  if (!data) return { section: null, limits: [] }
  if (!data.sector) return { section: null, limits: ['Facteurs du secteur : l’entreprise n’est rangée dans aucun secteur d’activité.'] }
  const name = data.sector.name
  const blocks: DossierBlock[] = [paragraph(`Secteur d’activité : ${name}. Sociétés cotées du secteur : ${data.peers.map((p) => p.symbol).join(', ') || '—'}.`)]
  if (data.factors.length > 0) {
    const move = (f: CompanySectorFactorsData['factors'][number]): string => {
      if (f.frequency !== 'decision') return pctText(f.category === 'matiere_premiere' ? f.change_3m_xof_percent : f.change_3m_percent, 1)
      if (f.change_3m_points === null) return '—'
      return f.change_3m_points === 0 ? 'Inchangé' : `${f.change_3m_points > 0 ? '+' : ''}${num(f.change_3m_points)} point`
    }
    blocks.push(
      subtitle(`Ce qui pèse sur le secteur ${name}`),
      paragraph('Le sens attendu est une lecture économique générale du secteur, pas une mesure sur cette entreprise. Les variations des matières premières sont exprimées en FCFA.'),
      table(
        ['Facteur', 'Touche le secteur par', 'Dernière valeur', 'Date', 'En 3 mois', 'En 12 mois', 'Effet sur le secteur', 'Pourquoi'],
        data.factors.map((f) => [f.name, ROLES[f.role] ?? f.role, f.last_value !== null ? `${num(f.last_value)} ${f.unit}` : '—', dateOnly(f.last_date), move(f), f.frequency === 'decision' ? '—' : pctText(f.category === 'matiere_premiere' ? f.change_12m_xof_percent : f.change_12m_percent, 1), PRESSURES[f.pressure] ?? f.pressure, f.rationale]),
      ),
    )
  }
  const peers = data.exposures.filter((e) => e.company_id !== company.company_id)
  if (peers.length > 0) {
    blocks.push(
      subtitle('Facteurs propres aux autres sociétés du secteur'),
      table(
        ['Société', 'Facteur', 'Par', 'En 3 mois (FCFA)', 'En 12 mois (FCFA)', 'Pression', 'Lien observé avec le cours', 'Pourquoi'],
        peers.map((e) => [e.symbol, e.factor_name, ROLES[e.role] ?? e.role, pctText(e.change_3m_percent, 1), pctText(e.change_12m_percent, 1), PRESSURES[e.pressure] ?? e.pressure, e.best_correlation ? `${num(e.best_correlation.r)} sur ${e.best_correlation.n} mois${e.best_correlation.significant ? '' : ' (non significatif)'}` : '—', e.rationale]),
      ),
    )
  }
  const articles = [...data.news].sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
  const limits: string[] = []
  if (articles.length > 0) {
    const own = (a: MarketNewsItem) => a.symbols.includes(company.symbol)
    blocks.push(
      subtitle(`Presse du secteur ${name}`),
      paragraph(`Articles sur une société du secteur ou sur l’un de ses facteurs. Le texte des articles qui concernent ${company.symbol} figure dans la rubrique « Presse financière — texte des articles » et n’est pas recopié ici.`),
      table(['Date', 'Titre', 'Source', 'Sociétés', 'Facteurs', 'Copie du texte', 'Lien'], articles.map((a) => [dateOnly(a.published_at), a.title, PRESS_SOURCES[a.source] ?? a.source, a.symbols.join(', ') || '—', a.factors.join(', ') || '—', own(a) ? `${copyState(a)} (rubrique presse)` : copyState(a), a.url])),
    )
    const others = articles.filter((a) => !own(a))
    for (const article of others) blocks.push(...articleBlocks(article))
    const missing = others.filter((a) => !a.content).length
    if (missing > 0) limits.push(`Presse du secteur : ${missing} article(s) sur ${others.length} sans copie du texte.`)
  } else {
    limits.push('Presse du secteur : aucun article relevé.')
  }
  return { section: section(`Facteurs de marché du secteur — ${name}`, blocks), limits }
}

/**
 * Presse financière rattachée à l'entreprise : tous les articles connus, avec
 * la copie de leur texte gardée par l'application (un article peut être
 * retiré du site qui l'a publié).
 */
export function pressSection(m: MarketData): { section: DossierSection | null; limits: string[] } {
  const articles = [...(m.press ?? [])].sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
  if (articles.length === 0) return { section: null, limits: m.press ? ['Presse financière : aucun article rattaché à cette entreprise.'] : [] }
  const blocks: DossierBlock[] = [
    paragraph('Articles rattachés à l’entreprise, soit par leur titre, soit parce que le site d’origine les classe sous cette valeur, soit parce que le texte la cite au moins trois fois. Le texte est une copie gardée par l’application : il reste lisible même si l’article est retiré du site.'),
    table(['Date', 'Titre', 'Source', 'Copie du texte', 'Lien'], articles.map((a) => [dateOnly(a.published_at), a.title, PRESS_SOURCES[a.source] ?? a.source, copyState(a), a.url])),
  ]
  for (const article of articles) blocks.push(...articleBlocks(article))
  const missing = articles.filter((a) => !a.content).length
  const partial = articles.filter((a) => a.content && a.is_partial).length
  const limits: string[] = []
  if (missing > 0) limits.push(`Presse financière : ${missing} article(s) sur ${articles.length} sans copie du texte (relevé pas encore fait, ou page déjà retirée du site).`)
  if (partial > 0) limits.push(`Presse financière : ${partial} article(s) réservé(s) aux abonnés de leur site ; seul l’extrait public est repris.`)
  return { section: section('Presse financière — texte des articles', blocks), limits }
}

/** Onglet « Historique des analyses » : les analyses déjà rangées, reprises avec leur Markdown. */
export function externalAnalysesSection(m: MarketData): DossierSection | null {
  const analyses = [...(m.externalAnalyses ?? [])].sort((a, b) => b.analysis_date.localeCompare(a.analysis_date))
  if (analyses.length === 0) return null
  const formats = (a: ExternalAnalysisSummary): string => [a.has_html && 'HTML', a.has_markdown && 'Markdown', a.has_pdf && 'PDF'].filter(Boolean).join(', ') || '—'
  const blocks: DossierBlock[] = [
    paragraph('Analyses faites hors de l’application et rangées dans l’onglet « Historique des analyses ». Ce sont des avis datés : à relire en regard de ce qui s’est passé depuis.'),
    table(
      ['Date', 'Analyse', 'Faite par', 'Données analysées', 'Conclusion', 'Formats gardés'],
      analyses.map((a) => [a.analysis_date, a.title, text(a.source), a.period_start || a.period_end ? `${a.period_start ?? '…'} → ${a.period_end ?? '…'}` : '—', text(a.summary), formats(a)]),
    ),
  ]
  for (const analysis of analyses) {
    const markdown = analysis.markdown_content?.trim()
    if (!markdown) continue
    blocks.push(subtitle(`Analyse du ${analysis.analysis_date} — ${analysis.title}`), ...markdownToBlocks(markdown, true))
  }
  if (analyses.some((a) => !a.has_markdown)) blocks.push(paragraph('Les analyses sans Markdown ne figurent que dans le tableau : leur version HTML ou PDF se consulte dans l’application.'))
  return section('Historique des analyses', blocks)
}

/** Ce qui a répondu « rien » côté marché et bulletins, à dire dans les limites du dossier. */
export function marketLimits(m: MarketData): string[] {
  const limits = ['Bulletins officiels : leurs chiffres et leurs analyses enregistrées sont repris ; leur texte intégral ne l’est pas, car il décrit toute la cote (un lien mène à chaque bulletin).']
  if (m.marketStats && (m.marketStats.days ?? []).length === 0) limits.push(`Statistiques du marché tirées des bulletins : aucune sur la période${m.marketStats.pending_count > 0 ? ` (${m.marketStats.pending_count} bulletin(s) pas encore dépouillé(s) dans l’application)` : ''}.`)
  if (m.bulletinStats && m.bulletinStats.analyzed_bulletins === 0) limits.push('Analyses de bulletins : aucune enregistrée sur la période.')
  if (m.documents && m.documents.length === 0) limits.push('Documents déposés sur la fiche : aucun.')
  return limits
}
