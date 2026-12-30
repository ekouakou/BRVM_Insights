/** Leaders par secteur (Backend/brvm-api/api_sector_leaders.php) : types et regroupement par secteur. */
import type { LeaderAccounts } from './leaderAccounts'
import { priceScore, type LeaderInsights } from './leaderInsights'
import type { LeaderScreening } from './leaderScreening'

export type LeaderPeriod = 'session' | 'week' | 'month' | 'quarter' | 'ytd' | 'custom'
/** Notes sur 100 : la Bourse, les comptes de l'entreprise, la moyenne des deux, le score composite du Screener, ou le prix. */
export type LeaderScore = 'score' | 'fundamentals' | 'combined' | 'composite' | 'price'
/** Critère de classement : une note, ou la performance sur une durée. */
export type LeaderCriterion = LeaderScore | LeaderPeriod

/** Éléments du menu Fondamentaux retenus pour classer (Backend/brvm-api/class/FundamentalRanking.php). */
export interface LeaderFundamentals {
  /** 0 à 100 ; null si les comptes manquent ou sont trop anciens. */
  score: number | null
  roe: number | null
  income_growth: number | null
  /** Le dernier exercice est une perte : son PER, absent, est noté au plus bas. */
  loss?: boolean | null
  /** Après une année de perte, où le pourcentage n’a pas de sens : bénéfice retrouvé, ou nouvelle perte. */
  after_loss?: 'profit' | 'loss' | null
  revenue_growth: number | null
  /** Affichée, mais ne compte pas dans la note. */
  net_margin: number | null
  /** Dette / capitaux propres ; null pour une banque. */
  debt: number | null
  /** Dette nette en % des capitaux propres, autonomie en % du bilan, liquidité générale ; null pour une banque. */
  net_debt: number | null
  autonomy: number | null
  liquidity: number | null
  per: number | null
  dividend_yield: number | null
  /** Fin du dernier exercice annuel connu. */
  period_end: string | null
  outdated: boolean
}

export interface LeaderCompany {
  company_id: number
  symbol: string
  name: string
  sector_id: number | null
  sector: string | null
  close_price: number
  volume: number
  /** Performances en %, dividendes nets inclus. `custom` : entre les deux dates choisies. */
  perf: Record<Exclude<LeaderPeriod, 'custom'>, number | null> & { custom?: number | null }
  /** Présent seulement quand une période est choisie. */
  period?: PeriodCompany
  /** 0 à 100 ; null si la société est cotée depuis trop peu de temps. */
  score: number | null
  liquidity: string | null
  fundamentals: LeaderFundamentals
  /** Ajouté par withScreening ; absent tant que le Screener n'a pas répondu. */
  screening?: LeaderScreening
  /** Ajouté par withInsights (écran « Analyses BRVM »). */
  insights?: LeaderInsights
  /** Ajouté par withAccounts : comptes de l'onglet « Fondamentaux ». */
  accounts?: LeaderAccounts
}

export interface PeriodCompany {
  company_id: number
  performance: number
  start_price: number
  end_price: number
  /** Dividendes nets versés pendant la période, en FCFA par action. */
  dividends: number
}

/** Performance entre deux dates choisies (action `period`). */
export interface PeriodPerformance {
  /** Séances réellement mesurées : les dates choisies peuvent tomber un jour sans bourse. */
  start_session: string
  end_session: string
  /** Sociétés sans cours au début ou à la fin de la période. */
  not_listed: string[]
  companies: PeriodCompany[]
}

export interface LeaderChange {
  id: number
  /** null = toute la cote. */
  sector: string | null
  symbol: string
  previous_symbol: string
  score: number | null
  changed_at: number
}

export interface SectorLeadersOverview {
  session_date: string | null
  /** Heure du dernier calcul, en secondes Unix. */
  computed_at: number | null
  companies: LeaderCompany[]
  changes: LeaderChange[]
}

export interface SectorGroup {
  name: string
  /** Classées de la meilleure à la moins bonne. */
  companies: LeaderCompany[]
  median: number
}

export const CRITERIA: { value: LeaderCriterion; label: string }[] = [
  { value: 'score', label: 'Note de Bourse' },
  { value: 'fundamentals', label: 'Fondamentaux' },
  { value: 'combined', label: 'Bourse + fondamentaux' },
  { value: 'composite', label: 'Score composite' },
  { value: 'price', label: 'Prix attractif' },
  { value: 'session', label: 'Séance' },
  { value: 'week', label: '5 séances' },
  { value: 'month', label: '1 mois' },
  { value: 'quarter', label: '3 mois' },
  { value: 'ytd', label: 'Depuis janvier' },
  { value: 'custom', label: 'Entre deux dates' },
]

export function criterionValue(company: LeaderCompany, criterion: LeaderCriterion): number | null {
  if (criterion === 'score') return company.score
  const fundamentals = company.fundamentals.score
  if (criterion === 'fundamentals') return fundamentals
  if (criterion === 'composite') return company.screening?.composite ?? null
  if (criterion === 'price') return priceScore(company)
  // Les deux notes comptent à parts égales ; avec une seule, la moyenne n'existe pas.
  if (criterion === 'combined') return company.score === null || fundamentals === null ? null : (company.score + fundamentals) / 2
  return company.perf[criterion] ?? null
}

export function isScore(criterion: LeaderCriterion): criterion is LeaderScore {
  return criterion === 'score' || criterion === 'fundamentals' || criterion === 'combined' || criterion === 'composite' || criterion === 'price'
}

/** Sociétés sans note fondamentale, avec la raison. */
export function withoutFundamentals(companies: LeaderCompany[]): { symbol: string; reason: string }[] {
  return companies
    .filter((c) => c.fundamentals.score === null)
    .map(({ symbol, fundamentals: f }) => ({
      symbol,
      reason: !f.period_end ? 'comptes annuels non analysés' : f.outdated ? `comptes de ${f.period_end.slice(0, 4)}` : 'comptes incomplets',
    }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
}

/** Ajoute à chaque société sa performance entre les deux dates choisies. */
export function withPeriod(companies: LeaderCompany[], period: PeriodPerformance | undefined): LeaderCompany[] {
  const byId = new Map(period?.companies.map((c) => [c.company_id, c]))
  return companies.map((c) => {
    const found = byId.get(c.company_id)
    return { ...c, period: found, perf: { ...c.perf, custom: found?.performance ?? null } }
  })
}

/** Titres difficiles à acheter ou revendre : leur cours bouge sur très peu d'échanges. */
export function isThinlyTraded(company: LeaderCompany): boolean {
  return company.liquidity === 'Illiquide' || company.liquidity === 'Faible'
}

/** Sociétés mesurables, de la meilleure à la moins bonne ; à égalité, la note puis le symbole départagent. */
export function rankCompanies(companies: LeaderCompany[], criterion: LeaderCriterion): LeaderCompany[] {
  return companies
    .filter((c) => criterionValue(c, criterion) !== null)
    .sort(
      (a, b) =>
        criterionValue(b, criterion)! - criterionValue(a, criterion)! ||
        (b.score ?? -1) - (a.score ?? -1) ||
        a.symbol.localeCompare(b.symbol),
    )
}

/** Secteurs classés selon leur meilleure société. `ranked` vient de rankCompanies. */
export function groupBySector(ranked: LeaderCompany[], criterion: LeaderCriterion): SectorGroup[] {
  const groups = new Map<string, LeaderCompany[]>()
  for (const company of ranked) {
    const name = company.sector ?? 'Sans secteur'
    groups.set(name, [...(groups.get(name) ?? []), company])
  }
  // Une Map garde l'ordre d'insertion : le premier secteur est celui de la meilleure société.
  return [...groups].map(([name, companies]) => {
    const values = companies.map((c) => criterionValue(c, criterion)!)
    const middle = Math.floor(values.length / 2)
    return { name, companies, median: values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2 }
  })
}

/** Le leader de chaque secteur, en ordre stable. */
export function sectorLeaderIds(sectors: SectorGroup[]): number[] {
  return sectors.map((s) => s.companies[0].company_id).sort((a, b) => a - b)
}

/** Clé des analyses IA des leaders : l'écran les enregistre et l'export les retrouve avec exactement les mêmes paramètres. */
export function leaderAnalysisParameters(startDate: string, endDate: string, criterion: LeaderCriterion, leaderIds: number[]) {
  return { start_date: startDate, end_date: endDate, view: 'sector_leaders', criterion, selected_company_ids: leaderIds }
}
