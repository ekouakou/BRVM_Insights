import { expect, test } from 'vitest'
import { change, formatChange, formatValue, parseAmount, parsePastedRows, periodGroups, periodLabel, periodReports, previousYear, safeHistory, shortReportTitle, yearSeries, type AccountLine } from './accountLines'

const line = (values: [string, number][], kind: AccountLine['value_kind'] = 'montant'): AccountLine => ({
  id: 1,
  label: 'Produit Net Bancaire',
  section: 'resultat',
  value_kind: kind,
  sort_order: 1,
  values: values.map(([period_end_date, value]) => ({ period_end_date, value, source: 'rapport', source_report_id: 1 })),
})

test('les périodes sont regroupées par fin de période, le groupe le plus fourni en premier', () => {
  const groups = periodGroups(['2024-09-30', '2025-09-30', '2025-12-31', '2026-09-30'])
  expect(groups.map((g) => [g.monthDay, g.years])).toEqual([
    ['09-30', [2024, 2025, 2026]],
    ['12-31', [2025]],
  ])
  expect(groups[0].label).toBe('À fin septembre')
  expect(periodLabel('06-15')).toBe('Au 15 juin')
})

test('à nombre d’années égal, la période la plus récente passe devant', () => {
  expect(periodGroups(['2025-12-31', '2026-06-30']).map((g) => g.monthDay)).toEqual(['06-30', '12-31'])
})

test('la série d’une ligne ne mélange pas septembre et décembre', () => {
  const series = yearSeries(line([['2026-09-30', 98], ['2025-12-31', 130], ['2025-09-30', 96]]), '09-30')
  expect(series.map((p) => [p.year, p.value])).toEqual([[2025, 96], [2026, 98]])
})

test('évolution : en % pour un montant, en points pour un ratio', () => {
  const amounts = yearSeries(line([['2025-09-30', 44437], ['2026-09-30', 38954]]), '09-30')
  expect(formatChange('montant', change('montant', amounts[0], amounts[1]))).toBe('−12,3 %')
  const ratios = yearSeries(line([['2025-09-30', 29.7], ['2026-09-30', 24.9]], 'pourcentage'), '09-30')
  expect(formatChange('pourcentage', change('pourcentage', ratios[0], ratios[1]))).toBe('−4,8 pt')
})

test('évolution : une base négative garde le bon sens, une base nulle ou un trou d’une année ne donne rien', () => {
  const loss = yearSeries(line([['2025-06-30', -100], ['2026-06-30', -50]]), '06-30')
  expect(change('montant', loss[0], loss[1])).toBe(50)
  const zero = yearSeries(line([['2025-06-30', 0], ['2026-06-30', 5]]), '06-30')
  expect(change('montant', zero[0], zero[1])).toBeNull()
  const gap = yearSeries(line([['2023-06-30', 10], ['2026-06-30', 20]]), '06-30')
  expect(change('montant', gap[0], gap[1])).toBeNull()
  expect(formatChange('montant', null)).toBe('—')
})

test('les montants sont ramenés à une unité lisible', () => {
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')
  expect(plain(formatValue('montant', 2_094_557_000_000))).toBe('2 094,6 Md')
  expect(plain(formatValue('montant', 38_954_000_000))).toBe('38,95 Md')
  expect(plain(formatValue('montant', -702_000_000))).toBe('-702 M')
  expect(plain(formatValue('pourcentage', 24.9))).toBe('24,9 %')
  expect(formatValue('montant', null)).toBe('—')
})

test('un nombre saisi à la française est compris', () => {
  expect(parseAmount('2 026 276')).toBe(2026276)
  expect(parseAmount('-16,3%')).toBe(-16.3)
  expect(parseAmount('(4 366)')).toBe(-4366)
  expect(parseAmount('1.234.567')).toBe(1234567)
  expect(parseAmount('− 702')).toBe(-702)
  expect(parseAmount('12.5')).toBe(12.5)
  expect(parseAmount('abc')).toBeNull()
  expect(parseAmount('')).toBeNull()
})

test('la même période un an plus tôt', () => {
  expect(previousYear('2026-09-30')).toBe('2025-09-30')
  expect(previousYear('2024-02-29')).toBe('2023-02-28')
  expect(previousYear('')).toBe('')
})

test('un tableau collé remplit libellés et colonnes, et ignore les titres', () => {
  const rows = parsePastedRows('COMPTE DE RESULTAT\nProduit Net Bancaire\t96 447\t98 229\t1,8%\nCoefficient d\'exploitation   44,70%   46,9%\n\n', 2)
  expect(rows).toEqual([
    { label: 'Produit Net Bancaire', section: 'autre', value_kind: 'montant', values: [96447, 98229] },
    { label: "Coefficient d'exploitation", section: 'ratios', value_kind: 'pourcentage', values: [44.7, 46.9] },
  ])
})

test('une réponse inattendue du serveur donne un historique vide', () => {
  expect(safeHistory(null)).toEqual({ lines: [], periods: [], reports: [] })
  expect(safeHistory({ lines: [{ id: 1 }] }).lines[0].values).toEqual([])
})

test('rapports d’une période : le plus utilisé d’abord, et ceux qui ne donnent l’année qu’en rappel', () => {
  const report = (id: number) => ({ id, title: `R${id}`, report_type: 'trimestriel', publish_date: null })
  const value = (year: number, id: number | null, reference?: number) => ({ period_end_date: `${year}-03-31`, value: 1, source: 'manuel' as const, source_report_id: id, reference_report_id: reference })
  const line = (id: number, values: ReturnType<typeof value>[]) => ({ id, label: `L${id}`, section: 'resultat' as const, value_kind: 'montant' as const, sort_order: 0, values })
  const history = { periods: [], reports: [report(24), report(25)], lines: [line(1, [value(2023, 24), value(2024, 24), value(2025, null, 25)]), line(2, [value(2024, 25)]), line(3, [value(2024, 24)])] }
  const found = (date: string) => periodReports(history, date).map((r) => [r.report.id, r.comparative])
  expect(found('2023-03-31')).toEqual([[24, true]])
  expect(found('2024-03-31')).toEqual([[24, false], [25, true]])
  expect(found('2025-03-31')).toEqual([[25, false]])
  expect(found('2022-03-31')).toEqual([])
  expect(shortReportTitle("BICI CI : Rapport d'activités - 1er trimestre 2026")).toBe("Rapport d'activités - 1er trimestre 2026")
  expect(shortReportTitle('Bilan 2022')).toBe('Bilan 2022')
})
