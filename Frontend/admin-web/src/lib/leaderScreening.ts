/** Ce que le Screener apporte à « Leaders par secteur » : signal, RSI, score composite, filtres et points à vérifier. */
import { exceptionalText } from './leaderAccounts'
import { EXCEPTIONAL_YIELD } from './leaderInsights'
import type { LeaderCompany } from './sectorLeaders'
import { fmt } from './format'
import type { CompositeScoreRow, ScreenerRow } from './types'

export interface LeaderScreening {
  /** Signal technique de -2 (baissier) à +2 (haussier). */
  signal: number | null
  signal_label: string
  /** Force récente du titre, 0 à 100. */
  rsi: number | null
  composite: number | null
  /** Part du score composite réellement calculable, en %. */
  coverage: number
  sub_scores: CompositeScoreRow['sub_scores']
}

/** Rattache à chaque société sa ligne des deux onglets du Screener. */
export function withScreening(companies: LeaderCompany[], screener: ScreenerRow[] = [], composite: CompositeScoreRow[] = []): LeaderCompany[] {
  const technical = new Map(screener.map((r) => [r.company_id, r]))
  const scores = new Map(composite.map((r) => [r.company_id, r]))
  return companies.map((company) => {
    const score = scores.get(company.company_id)
    if (!score) return company
    const rsi = technical.get(company.company_id)?.rsi_14
    return {
      ...company,
      screening: {
        signal: score.signal_score,
        signal_label: score.signal_label,
        rsi: rsi === null || rsi === undefined ? null : Number(rsi),
        composite: score.composite_score,
        coverage: score.coverage_percent,
        sub_scores: score.sub_scores,
      },
    }
  })
}

/** Repères usuels du RSI : en dessous, le titre a beaucoup baissé ; au-dessus, beaucoup monté. */
export const RSI_LOW = 30
export const RSI_HIGH = 70

export interface LeaderFilters {
  sector: string
  signal: '' | 'buy' | 'not_sell' | 'sell'
  rsi: '' | 'low' | 'normal' | 'high'
  /** Niveau de liquidité minimal. */
  liquidity: '' | 'Faible' | 'Moyenne' | 'Élevée'
  /** Nombre maximal de séances pour revendre le montant choisi. */
  exit: '' | '1' | '5' | '20'
}

export const NO_FILTERS: LeaderFilters = { sector: '', signal: '', rsi: '', liquidity: '', exit: '' }

const LIQUIDITY_ORDER = ['Illiquide', 'Faible', 'Moyenne', 'Élevée']

/** Les filtres se cumulent ; une société sans la donnée demandée est écartée. */
export function applyFilters(companies: LeaderCompany[], filters: LeaderFilters): LeaderCompany[] {
  return companies.filter((company) => {
    const signal = company.screening?.signal ?? null
    const rsi = company.screening?.rsi ?? null
    if (filters.sector && company.sector !== filters.sector) return false
    if (filters.signal) {
      if (signal === null) return false
      if (filters.signal === 'buy' ? signal < 1 : filters.signal === 'sell' ? signal > -1 : signal < 0) return false
    }
    if (filters.rsi) {
      if (rsi === null) return false
      const zone = rsi < RSI_LOW ? 'low' : rsi > RSI_HIGH ? 'high' : 'normal'
      if (zone !== filters.rsi) return false
    }
    if (filters.exit) {
      const days = company.insights?.days_to_exit ?? null
      if (days === null || days > Number(filters.exit)) return false
    }
    return !filters.liquidity || LIQUIDITY_ORDER.indexOf(company.liquidity ?? '') >= LIQUIDITY_ORDER.indexOf(filters.liquidity)
  })
}

export interface LeaderCheck {
  strengths: string[]
  warnings: string[]
}

/** Points forts et points à vérifier d'une société, tirés des chiffres déjà affichés ; rien sur une donnée absente. */
export function checkLeader(company: LeaderCompany): LeaderCheck {
  const strengths: string[] = []
  const warnings: string[] = []
  const add = (value: number | null | undefined, good: ((v: number) => boolean) | null, goodText: string, bad: (v: number) => boolean, badText: string) => {
    if (value === null || value === undefined) return
    if (good?.(value)) strengths.push(goodText)
    else if (bad(value)) warnings.push(badText)
  }
  const s = company.screening
  add(s?.signal, (v) => v >= 1, 'signal d’achat', (v) => v <= -1, 'signal de vente')
  add(s?.rsi, null, '', (v) => v > RSI_HIGH, 'déjà beaucoup monté (RSI élevé)')
  add(company.fundamentals.score, (v) => v >= 60, 'bons fondamentaux', (v) => v < 40, 'fondamentaux faibles')
  const exceptional = exceptionalText(company)
  if (exceptional) warnings.push(exceptional)
  // 50 = au niveau de la médiane du secteur.
  add(s?.sub_scores.sector, (v) => v >= 60, 'moins chère que son secteur', (v) => v <= 40, 'plus chère que son secteur')
  add(s?.sub_scores.market, (v) => v >= 75, 'cours stable', (v) => v <= 25, 'cours agité')
  const i = company.insights
  add(i?.per_position, (v) => v <= 20, 'PER bas pour ce titre', (v) => v >= 80, 'PER élevé pour ce titre')
  add(i?.yield_percent, null, '', (v) => v > EXCEPTIONAL_YIELD, 'rendement gonflé par un dividende exceptionnel')
  if (i?.limit) {
    const { direction, sessions, cumulative_percent, volume_ratio } = i.limit
    // Peu d'échanges à la limite : la variation tient à quelques ordres.
    const thin = volume_ratio !== null && volume_ratio < 0.5 ? ', sur très peu d’échanges' : ''
    warnings.push(
      `bloquée à sa limite de ${direction === 'up' ? 'hausse' : 'baisse'} (${cumulative_percent > 0 ? '+' : ''}${fmt(cumulative_percent, 1)} % en ${sessions} séance${sessions > 1 ? 's' : ''}${thin})`,
    )
  } else if (i && i.limit_sessions >= 2) {
    warnings.push(`${i.limit_sessions} séances à la limite de ±7,5 % en un mois`)
  }
  if (i?.days_to_exit === undefined) {
    if (company.liquidity === 'Élevée') strengths.push('facile à échanger')
    if (company.liquidity === 'Faible' || company.liquidity === 'Illiquide') warnings.push('peu échangée')
  } else if (i.days_to_exit === null) warnings.push('échanges trop rares pour revendre')
  else if (i.days_to_exit === 1) strengths.push('revente possible en une séance')
  else if (i.days_to_exit > 5) warnings.push(`environ ${i.days_to_exit} séances pour revendre`)
  else if (company.liquidity === 'Faible' || company.liquidity === 'Illiquide') warnings.push(`peu échangée, ${i.days_to_exit} séances pour revendre`)
  return { strengths, warnings }
}
