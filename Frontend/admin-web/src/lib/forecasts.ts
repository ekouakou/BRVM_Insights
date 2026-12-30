/**
 * Prévisions de cours (Backend/brvm-api/api_forecasts.php) : types et lectures
 * communes au tableau et à la fiche. Le calcul est côté serveur
 * (class/PriceForecast.php) ; ici, seulement ce qu'on en montre et comment.
 */
import { fmt } from './format'

export type HorizonCode = '1s' | '1m' | '3m'
export const HORIZONS: { code: HorizonCode; label: string; long: string }[] = [
  { code: '1s', label: '1 semaine', long: 'dans une semaine' },
  { code: '1m', label: '1 mois', long: 'dans un mois' },
  { code: '3m', label: '3 mois', long: 'dans trois mois' },
]

export type ForecastDirection = 'hausse' | 'baisse' | 'neutre'
export type ForecastVerdict = 'utile' | 'moyenne' | 'faible' | 'insuffisant'

export interface Forecast {
  direction: ForecastDirection
  up_percent: number
  down_percent: number
  low: number
  mid: number
  high: number
  low_percent: number
  mid_percent: number
  high_percent: number
  /** Séances passées sur lesquelles reposent les parts de hausse et de baisse. */
  cases: number
  /** false : trop peu de cas semblables, tout le passé de la société a servi. */
  similar: boolean
}
export interface ForecastBacktest {
  /** Prévisions passées dont on connaît le résultat. */
  evaluations: number
  /** Parmi elles, celles qui annonçaient une hausse ou une baisse. */
  calls: number
  hit_rate: number | null
  /** Réussite de « toujours annoncer le sens habituel de la société », sur les mêmes séances. */
  naive_rate: number | null
  /** Part des prévisions passées où le cours a fini dans la fourchette. */
  coverage: number | null
  verdict: ForecastVerdict
}
export interface PastForecast {
  date: string
  end_date: string
  close: number
  direction: ForecastDirection
  low: number
  high: number
  actual: number
  actual_percent: number
  hit: boolean | null
  inside: boolean
}
export interface ForecastHorizon {
  days: number
  forecast: Forecast | null
  backtest: ForecastBacktest
  past?: PastForecast[]
}
export interface ForecastFeatures {
  key: string
  /** Écart du cours à sa moyenne des 50 dernières séances, en %. */
  trend: number
  /** Variation sur 20 séances, en %. */
  momentum: number
  rsi: number
}
export interface ForecastCompany {
  company_id: number
  symbol: string
  name: string
  sector_name: string | null
  close: number | null
  close_date: string | null
  sessions: number
  history_start: string | null
  features: ForecastFeatures | null
  idle_percent: number | null
  illiquid: boolean
  horizons: Partial<Record<HorizonCode, ForecastHorizon>>
  missing: string | null
}
export interface ForecastMethod {
  horizons: Record<HorizonCode, number>
  call_share_percent: number
  range_coverage_percent: number
  min_cases: number
  min_calls: number
  illiquid_percent: number
}
export interface ForecastOverview {
  session_date: string | null
  method: ForecastMethod
  companies: ForecastCompany[]
}
export interface ForecastDetail {
  method: ForecastMethod
  company: ForecastCompany
  closes: { date: string; close: number }[]
}

export const VERDICTS: Record<ForecastVerdict, { label: string; help: string; className: string }> = {
  utile: { label: 'Utile', help: 'Dans le passé, le sens annoncé a été juste nettement plus souvent que le sens habituel de la société.', className: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  moyenne: { label: 'Moyenne', help: 'Dans le passé, le sens annoncé n’a pas fait mieux que le sens habituel de la société.', className: 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200' },
  faible: { label: 'Faible', help: 'Dans le passé, le sens annoncé s’est trompé plus d’une fois sur deux, ou a fait moins bien que le sens habituel.', className: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300' },
  insuffisant: { label: 'Non mesurée', help: 'Trop peu de prévisions passées pour juger.', className: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
}

/**
 * Le sens à afficher. Une hausse ou une baisse n'est montrée que si la méthode
 * a fait ses preuves sur cette société à cet horizon : sinon, l'annoncer
 * reviendrait à tirer à pile ou face.
 */
export function shownTrend(horizon: ForecastHorizon | undefined): { direction: ForecastDirection; reliable: boolean; text: string } {
  const forecast = horizon?.forecast
  if (!forecast) return { direction: 'neutre', reliable: false, text: '—' }
  const reliable = horizon.backtest.verdict === 'utile' || horizon.backtest.verdict === 'moyenne'
  if (forecast.direction === 'neutre') return { direction: 'neutre', reliable, text: 'Pas de sens net' }
  if (!reliable) return { direction: 'neutre', reliable, text: 'Pas de sens fiable' }
  return { direction: forecast.direction, reliable, text: forecast.direction === 'hausse' ? 'Hausse' : 'Baisse' }
}

const signed = (value: number, digits = 1) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${fmt(Math.abs(value), digits)} %`
export const signedPercent = signed

/** Largeur de la fourchette, en % du cours : c'est l'ampleur du mouvement à attendre. */
export const rangeWidth = (forecast: Forecast): number => forecast.high_percent - forecast.low_percent

/** Les repères du cours, en phrases. */
export function featureTexts(features: ForecastFeatures | null): string[] {
  if (!features) return []
  return [
    `Cours ${features.trend >= 0 ? 'au-dessus' : 'en dessous'} de sa moyenne des 50 dernières séances (${signed(features.trend)}).`,
    `${features.momentum > 0 ? 'Hausse' : features.momentum < 0 ? 'Baisse' : 'Stable'} sur les 20 dernières séances (${signed(features.momentum)}).`,
    features.rsi > 65
      ? `RSI à ${fmt(features.rsi, 0)} : le titre a beaucoup monté récemment.`
      : features.rsi < 35
        ? `RSI à ${fmt(features.rsi, 0)} : le titre a beaucoup baissé récemment.`
        : `RSI à ${fmt(features.rsi, 0)} : ni emballement ni décrochage.`,
  ]
}

/** Raison courte pour le tableau. */
export function shortReason(company: ForecastCompany): string {
  const f = company.features
  if (!f) return '—'
  const parts = [f.trend >= 0 ? 'au-dessus de sa moyenne' : 'sous sa moyenne', f.momentum > 0 ? 'élan positif' : f.momentum < 0 ? 'élan négatif' : 'sans élan']
  if (f.rsi > 65) parts.push('RSI haut')
  if (f.rsi < 35) parts.push('RSI bas')
  if (company.illiquid) parts.push('peu échangée')
  return parts.join(', ')
}

export interface FanPoint {
  time: number
  close?: number
  mid?: number
  range?: [number, number]
}
/** Le cours récent prolongé par les trois fourchettes : un point par horizon, reliés depuis le dernier cours. */
export function fanSeries(detail: ForecastDetail): FanPoint[] {
  const points: FanPoint[] = detail.closes.map((p) => ({ time: Date.parse(p.date), close: p.close }))
  const last = points[points.length - 1]
  if (!last || last.close === undefined) return points
  last.mid = last.close
  last.range = [last.close, last.close]
  for (const { code } of HORIZONS) {
    const horizon = detail.company.horizons[code]
    if (!horizon?.forecast) continue
    points.push({ time: last.time + horizon.days * 86_400_000, mid: horizon.forecast.mid, range: [horizon.forecast.low, horizon.forecast.high] })
  }
  return points
}
