/** Profils d'investisseur (Backend/brvm-api/api_investor_profiles.php) : types et mise en forme des chiffres. */
import { fmt, fmtCompact } from './format'

/** Chiffres bruts d'une société, communs à tous les profils. */
export interface ProfileCompanyFigures {
  company_id: number
  symbol: string
  name: string
  sector: string | null
  close_price: number
  /** Note de Bourse, comme sur « Leaders par secteur ». */
  score: number | null
  liquidity: string | null
  fundamentals: number | null
  roe: number | null
  income_growth: number | null
  revenue_growth: number | null
  debt: number | null
  per: number | null
  dividend_yield: number | null
  period_end: string | null
  /** Part du bénéfice versée en dividendes, en %. */
  payout: number | null
  /** Années avec dividende sur les 3 dernières. */
  paid_years: number
  dividend_hold: number | null
  stability: number | null
  median_turnover: number | null
  price: number | null
  signal: number | null
  signal_label: string
  rsi: number | null
  at_limit: boolean
}

export interface ProfileMatch {
  company_id: number
  /** 0 à 100 ; null si le profil refuse la société. */
  score: number | null
  rank: number | null
  /** Fait partie de la proposition. */
  selected: boolean
  excluded_reason: string | null
  /** Chaque critère du profil, de 0 à 100 (100 = le plus favorable). */
  parts: Record<string, number | null>
  strengths: string[]
  warnings: string[]
}

export type ProfileKey = 'rente' | 'rendement' | 'croissance' | 'valeur' | 'trading' | 'prudent'

export interface InvestorProfile {
  key: ProfileKey
  label: string
  goal: string
  horizon: string
  risk: string
  weights: Record<string, number>
  rules: string[]
  /** Du meilleur au moins bon, puis les sociétés refusées. */
  companies: ProfileMatch[]
}

export interface InvestorProfilesOverview {
  session_date: string | null
  computed_at: number | null
  part_labels: Record<string, string>
  limits: { picks: number; per_sector: number; min_score: number }
  profiles: InvestorProfile[]
  companies: ProfileCompanyFigures[]
  changes: { id: number; profile: ProfileKey; symbol: string; entered: boolean; score: number | null; reason: string | null; changed_at: number }[]
}

const percent = (value: number | null, sign = false) => (value === null ? '—' : `${sign && value > 0 ? '+' : ''}${fmt(value, 1)} %`)

interface Figure {
  label: string
  title?: string
  value: (c: ProfileCompanyFigures) => string
}

const YIELD: Figure = { label: 'Rendement', title: 'Dividende net rapporté au cours', value: (c) => percent(c.dividend_yield) }
const PER: Figure = { label: 'PER', title: 'Nombre d’années de bénéfice payées au cours actuel', value: (c) => fmt(c.per, 1) }
const PAID: Figure = { label: 'Années payées', title: 'Années avec dividende sur les 3 dernières', value: (c) => `${c.paid_years} / 3` }
const PAYOUT: Figure = { label: 'Part versée', title: 'Part du bénéfice versée en dividendes, estimée avec le PER et le rendement du bulletin', value: (c) => (c.payout === null ? '—' : `${fmt(c.payout, 0)} %`) }
const FUNDAMENTALS: Figure = { label: 'Fondamentaux', title: 'Note sur 100, d’après les derniers comptes annuels', value: (c) => fmt(c.fundamentals, 0) }
const STABILITY: Figure = { label: 'Stabilité', title: '100 = le cours le plus calme de la cote', value: (c) => fmt(c.stability, 0) }
const TURNOVER: Figure = { label: 'Échanges / jour', title: 'Valeur échangée un jour ordinaire, en FCFA', value: (c) => (c.median_turnover === null ? '—' : fmtCompact(c.median_turnover)) }
const INCOME: Figure = { label: 'Bénéfice', title: 'Évolution du résultat net sur un an', value: (c) => percent(c.income_growth, true) }
const REVENUE: Figure = { label: 'Chiffre d’affaires', title: 'Évolution sur un an (produit net bancaire pour une banque)', value: (c) => percent(c.revenue_growth, true) }
const ROE: Figure = { label: 'ROE', title: 'Bénéfice de l’année pour 100 FCFA de capitaux propres', value: (c) => percent(c.roe) }
const PRICE: Figure = { label: 'Prix attractif', title: '100 = bon marché face au passé du titre et à son secteur', value: (c) => fmt(c.price, 0) }
const MARKET: Figure = { label: 'Note de Bourse', title: 'Part des autres titres battus sur 4 durées', value: (c) => fmt(c.score, 0) }
const SIGNAL: Figure = { label: 'Signal', value: (c) => c.signal_label }
const RSI: Figure = { label: 'RSI', title: 'Force récente : sous 30, beaucoup baissé ; au-dessus de 70, beaucoup monté', value: (c) => fmt(c.rsi, 0) }

/** Les chiffres qui comptent pour chaque profil. */
export const PROFILE_FIGURES: Record<ProfileKey, Figure[]> = {
  rente: [YIELD, PAID, PAYOUT, STABILITY, FUNDAMENTALS],
  rendement: [YIELD, PAID, PAYOUT, FUNDAMENTALS, TURNOVER],
  croissance: [INCOME, REVENUE, ROE, PER, MARKET],
  valeur: [PRICE, PER, YIELD, FUNDAMENTALS, ROE],
  trading: [TURNOVER, SIGNAL, RSI, MARKET, STABILITY],
  prudent: [STABILITY, FUNDAMENTALS, TURNOVER, YIELD, PER],
}

/** Pour chaque société proposée, les autres profils qui la proposent aussi. */
export function otherProfiles(profiles: InvestorProfile[], current: ProfileKey, companyId: number): string[] {
  return profiles.filter((p) => p.key !== current && p.companies.some((c) => c.company_id === companyId && c.selected)).map((p) => p.label)
}
