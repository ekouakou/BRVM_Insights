import { callApi } from './apiClient'
import type { FundamentalsRow, ValuationModel, ValuationSummary } from './types'

/** Le verdict décrit le résultat d'un calcul, pas la qualité de l'action : les mots le rappellent. */
export const VERDICTS: Record<NonNullable<ValuationSummary['verdict']>, { label: string; className: string }> = {
  'sous-coté': { label: 'Cours sous la valeur calculée', className: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  'proche du cours': { label: 'Cours proche de la valeur calculée', className: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
  surcoté: { label: 'Cours au-dessus de la valeur calculée', className: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300' },
  contradictoire: { label: 'Les méthodes se contredisent', className: 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200' },
}

export const CONFIDENCE: Record<NonNullable<ValuationSummary['confidence']>, { label: string; help: string }> = {
  correcte: { label: 'Confiance correcte', help: 'Les deux méthodes donnent des résultats voisins et aucune réserve n’est relevée.' },
  limitée: { label: 'Confiance limitée', help: 'Une seule méthode a pu être appliquée, ou les deux donnent des résultats éloignés.' },
  faible: { label: 'Résultat douteux', help: 'Au moins une réserve est relevée : ne t’appuie pas sur ce chiffre.' },
}

/** Ce que le calcul lit dans une ligne de fondamentaux : le reste (graphes, comparables) n'a pas à voyager. */
const NEEDED = [
  'company_id', 'sector', 'source_report_id', 'source_report_type', 'source_report_title', 'source_publish_date',
  'revenue', 'net_income', 'operating_income', 'ebitda', 'total_debt', 'total_equity', 'cash_position', 'net_debt', 'free_cash_flow', 'interest_expense',
  'dividend_per_share', 'shares_outstanding', 'revenue_cagr', 'net_income_cagr', 'dividend_cagr', 'revenue_history',
] as const satisfies readonly (keyof FundamentalsRow)[]

export interface TheoreticalValue {
  company_id: number
  symbol: string
  name: string
  sector: string | null
  model: ValuationModel
}

/** Valeur théorique de toutes les sociétés, à partir du dernier rapport annuel de chacune. */
export async function fetchTheoreticalValues(): Promise<TheoreticalValue[]> {
  const rows = await callApi<FundamentalsRow[]>('api_fundamentals.php', 'list', { annual_only: true })
  if (rows.length === 0) return []
  const models = await callApi<ValuationModel[]>('api_valuation.php', 'compute_all', {
    rows: rows.map((row) => Object.fromEntries(NEEDED.map((key) => [key, row[key]]))),
  })
  const byCompany = new Map(models.map((m) => [m.company_id, m]))
  return rows.flatMap((row) => {
    const model = byCompany.get(row.company_id)
    return model ? [{ company_id: row.company_id, symbol: row.symbol, name: row.name, sector: row.sector, model }] : []
  })
}

/** Dernier rapport couvrant une année entière : un trimestre ne permet pas de valoriser. */
export function latestAnnual(rows: FundamentalsRow[]): FundamentalsRow | undefined {
  const sorted = [...rows].sort((a, b) => (b.source_publish_date ?? '').localeCompare(a.source_publish_date ?? ''))
  const partial = (r: FundamentalsRow) => r.source_report_type === 'trimestriel' || r.source_report_type === 'semestriel' || /(tri|se)mestr/i.test(r.source_report_title ?? '')
  return sorted.find((r) => !partial(r)) ?? sorted[0]
}
