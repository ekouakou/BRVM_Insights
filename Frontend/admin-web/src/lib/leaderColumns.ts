/** Colonnes de « Leaders par secteur », communes à l'écran et aux exports : un chiffre s'y lit partout de la même façon. */
import { fmt } from './format'
import { interimIncome } from './leaderAccounts'
import type { LeaderScreening } from './leaderScreening'
import { criterionValue, isScore, type LeaderCompany, type LeaderCriterion } from './sectorLeaders'

export function percent(value: number | null): string {
  return value === null ? '—' : `${value > 0 ? '+' : ''}${fmt(value)} %`
}

export function display(company: LeaderCompany, criterion: LeaderCriterion): string {
  const value = criterionValue(company, criterion)
  return isScore(criterion) ? `${fmt(value, 1)} / 100` : percent(value)
}

export function tone(value: number | null): string {
  if (!value) return 'text-ink-2'
  return value > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
}

/** Séances nécessaires pour revendre le montant choisi. */
export function exitText(company: LeaderCompany): string {
  const days = company.insights?.days_to_exit
  if (days === undefined) return '—'
  return days === null ? 'échanges trop rares' : `${fmt(days, 0)} séance${days > 1 ? 's' : ''}`
}

function positionText(position: number | null | undefined): string {
  return position === null || position === undefined ? '—' : `${position} %`
}

export interface Column {
  label: string
  title?: string
  /** Critère mis en gras quand il sert au classement. */
  criterion?: LeaderCriterion
  value: (company: LeaderCompany) => string
  color?: (company: LeaderCompany) => string
  className?: string
  /** La valeur ouvre les comptes de la société. */
  opensAccounts?: boolean
}

const performance = (criterion: LeaderCriterion, label: string): Column => ({
  label,
  criterion,
  value: (c) => percent(criterionValue(c, criterion)),
  color: (c) => tone(criterionValue(c, criterion)),
})
const score = (criterion: LeaderCriterion, label: string): Column => ({
  label,
  criterion,
  value: (c) => fmt(criterionValue(c, criterion), 1),
})

const ROE: Column = {
  label: 'ROE',
  title: 'Rentabilité : bénéfice de l’année pour 100 FCFA de capitaux propres',
  value: ({ fundamentals: f }) => (f.roe === null ? '—' : `${fmt(f.roe, 1)} %`),
  color: ({ fundamentals: f }) => (f.roe !== null && f.roe < 0 ? tone(f.roe) : ''),
}
const PER: Column = {
  label: 'PER',
  title: 'Nombre d’années de bénéfice payées au cours actuel ; une société en perte n’en a pas, elle est notée au plus bas',
  value: ({ fundamentals: f }) => (f.per === null && f.loss ? 'perte' : fmt(f.per, 1)),
  color: ({ fundamentals: f }) => (f.per === null && f.loss ? tone(-1) : ''),
}
const YIELD: Column = {
  label: 'Rendement',
  title: 'Dividende net rapporté au cours',
  value: ({ fundamentals: f }) => (f.dividend_yield === null ? '—' : `${fmt(f.dividend_yield, 1)} %`),
}

const MARKET_COLUMNS: Column[] = [
  score('score', 'Note'),
  performance('session', 'Séance'),
  performance('week', '5 séances'),
  performance('month', '1 mois'),
  performance('quarter', '3 mois'),
  performance('ytd', 'Janvier'),
]
const FUNDAMENTAL_COLUMNS: Column[] = [
  score('fundamentals', 'Note'),
  ROE,
  {
    label: 'Bénéfice',
    title: 'Évolution du résultat net sur un an ; après une année de perte, « retrouvé » (neutre dans la note) ou « encore en perte » (au plus bas)',
    value: ({ fundamentals: f }) => (f.after_loss ? (f.after_loss === 'profit' ? 'retrouvé' : 'encore en perte') : percent(f.income_growth)),
    color: ({ fundamentals: f }) => (f.after_loss === 'loss' ? tone(-1) : tone(f.income_growth)),
  },
  { label: 'Chiffre d’affaires', title: 'Évolution du chiffre d’affaires (produit net bancaire pour une banque) sur un an', value: (c) => percent(c.fundamentals.revenue_growth), color: (c) => tone(c.fundamentals.revenue_growth) },
  PER,
  YIELD,
  { label: 'Dette', title: 'Dette pour 1 FCFA de capitaux propres (non mesurée pour les banques) ; hors de la note, où la dette nette la remplace', value: (c) => fmt(c.fundamentals.debt) },
  {
    label: 'Dette nette',
    title: 'Dettes financières (découverts compris s’ils sont connus) moins trésorerie, pour 100 FCFA de capitaux propres ; négative = plus de trésorerie que de dettes (non mesurée pour les banques)',
    value: ({ fundamentals: f }) => (f.net_debt === null ? '—' : `${fmt(f.net_debt, 0)} %`),
  },
  { label: 'Autonomie', title: 'Part du bilan financée par les capitaux propres ; repère : au moins 20 % (non mesurée pour les banques)', value: ({ fundamentals: f }) => (f.autonomy === null ? '—' : `${fmt(f.autonomy, 0)} %`) },
  { label: 'Liquidité', title: 'Actifs à court terme pour 1 FCFA de dettes à court terme ; sous 1, prudence (non mesurée pour les banques)', value: (c) => fmt(c.fundamentals.liquidity) },
  { label: 'Marge nette', title: 'Bénéfice pour 100 FCFA de ventes : affichée, mais hors de la note', value: ({ fundamentals: f }) => (f.net_margin === null ? '—' : `${fmt(f.net_margin, 1)} %`) },
  {
    label: 'Bénéfice depuis',
    title: 'Résultat net de la dernière période publiée depuis l’exercice, comparé à la même période un an plus tôt (hors de la note)',
    value: (c) => {
      const income = interimIncome(c)
      if (!income || (!income.loss && income.growth === null)) return '—'
      return `${income.loss ? 'perte' : percent(Math.round(income.growth! * 10) / 10)} (${income.label.replace(/^fin /, '')})`
    },
    color: (c) => (interimIncome(c)?.loss ? tone(-1) : tone(interimIncome(c)?.growth ?? null)),
  },
  { label: 'Comptes', title: 'Exercice annuel utilisé pour la note', value: (c) => c.fundamentals.period_end?.slice(0, 4) ?? '—', opensAccounts: true },
]
const COMBINED_COLUMNS: Column[] = [
  score('combined', 'Moyenne'),
  score('score', 'Bourse'),
  score('fundamentals', 'Fondamentaux'),
  performance('quarter', '3 mois'),
  ROE,
  PER,
]
const dimension = (key: keyof LeaderScreening['sub_scores'], label: string, title: string): Column => ({
  label,
  title,
  value: (c) => fmt(c.screening?.sub_scores[key], 0),
})
const COMPOSITE_COLUMNS: Column[] = [
  score('composite', 'Score'),
  dimension('fundamental', 'Fondamental', 'PER, rendement, ROE, croissance et marge (30 % du score)'),
  dimension('technical', 'Technique', 'Signal technique ramené de 0 à 100 (25 %)'),
  dimension('momentum', 'Momentum', 'Performance comparée à celle de l’indice : 50 = comme l’indice (15 %)'),
  dimension('liquidity', 'Liquidité', 'Facilité à acheter ou à revendre (10 %)'),
  dimension('sector', 'Prix / secteur', 'PER et rendement comparés au secteur : au-dessus de 50 = moins cher (10 %)'),
  dimension('market', 'Stabilité', '100 = le cours le plus calme de la cote (10 %)'),
  { label: 'RSI', title: 'Force récente du titre : sous 30, il a beaucoup baissé ; au-dessus de 70, beaucoup monté (hors du score)', value: (c) => fmt(c.screening?.rsi, 0) },
  { label: 'Couverture', title: 'Part du score réellement calculable avec les données disponibles', value: (c) => (c.screening ? `${c.screening.coverage} %` : '—') },
]
const PRICE_COLUMNS: Column[] = [
  score('price', 'Note'),
  { label: 'PER', title: 'Nombre d’années de bénéfice payées au cours actuel', value: (c) => fmt(c.insights?.per, 1) },
  { label: 'PER face au passé', title: 'Part des séances où le PER de ce titre était plus bas : 10 % = rarement aussi bon marché', value: (c) => positionText(c.insights?.per_position) },
  { label: 'PER face au secteur', title: 'Écart avec le PER médian du secteur : négatif = moins cher que ses pairs', value: (c) => percent(c.insights?.per_vs_sector ?? null) },
  { label: 'Rendement', title: 'Dividende net rapporté au cours', value: (c) => (c.insights?.yield_percent ? `${fmt(c.insights.yield_percent, 1)} %` : '—') },
  { label: 'Rendement face au passé', title: 'Part des séances où le rendement de ce titre était plus bas : 90 % = rarement aussi généreux', value: (c) => positionText(c.insights?.yield_position) },
  { label: 'Revente', title: 'Séances pour revendre le montant choisi sans faire baisser le cours', value: exitText },
]
const PERIOD_COLUMNS: Column[] = [
  { label: 'Cours début', value: (c) => fmt(c.period?.start_price, 0) },
  { label: 'Cours fin', value: (c) => fmt(c.period?.end_price, 0) },
  { label: 'Dividendes', title: 'Dividendes nets versés pendant la période, par action', className: 'hidden sm:table-cell', value: (c) => (c.period?.dividends ? fmt(c.period.dividends) : '—') },
  performance('custom', 'Performance'),
]

export function columnsFor(criterion: LeaderCriterion): Column[] {
  if (criterion === 'custom') return PERIOD_COLUMNS
  if (criterion === 'fundamentals') return FUNDAMENTAL_COLUMNS
  if (criterion === 'composite') return COMPOSITE_COLUMNS
  if (criterion === 'price') return PRICE_COLUMNS
  return criterion === 'combined' ? COMBINED_COLUMNS : MARKET_COLUMNS
}
