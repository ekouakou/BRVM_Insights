import { expect, it } from 'vitest'
import type { AccountHistory, AccountLine } from './accountLines'
import { withRatios } from './accountRatios'
import { interimAccounts } from './leaderAccounts'

const line = (label: string, values: Record<string, number>, reportId = 1): AccountLine => ({
  id: 1, label, section: 'resultat', value_kind: 'montant', sort_order: 0,
  values: Object.entries(values).map(([period_end_date, value]) => ({ period_end_date, value, source: 'rapport', source_report_id: reportId })),
})
const history = (...lines: AccountLine[]): AccountHistory => withRatios({
  lines, periods: [...new Set(lines.flatMap((l) => l.values.map((v) => v.period_end_date)))].sort(),
  reports: [{ id: 1, title: 'AAA : Rapport 2026', report_type: 'trimestriel', publish_date: '2026-10-28' }],
})

it('publié depuis l’exercice : chaque trimestre de 2026, comparé à 2025', () => {
  const found = interimAccounts(history(
    line('Résultat net', { '2025-03-31': 40, '2025-09-30': 100, '2025-12-31': 160, '2026-03-31': 50, '2026-09-30': 120 }),
    line("Chiffre d'affaires", { '2025-12-31': 900, '2026-03-31': 200, '2026-06-30': 450 }),
  ))!
  expect([found.annual, found.norm, found.periods.map((p) => p.label)]).toEqual(['2025', '', ['fin mars 2026', 'fin juin 2026', 'fin septembre 2026']])
  expect(found.periods[2].rows.find((r) => r.label === 'Résultat net')).toMatchObject({ current: 120, previous: 100, change: 20 })
  expect(found.periods[0].report?.id).toBe(1)
})

it('publié depuis l’exercice : la norme la plus récente, sans mélange ; vide ou null quand rien n’est connu', () => {
  const found = interimAccounts(history(line('Résultat net', { '2024-12-31': 5 }), line('Résultat net (SYSCOHADA)', { '2025-12-31': 7, '2026-06-30': 4 })))!
  expect([found.annual, found.norm, found.periods.length]).toEqual(['2025', 'SYSCOHADA', 1])
  expect(found.periods[0].rows.filter((r) => r.label === 'Résultat net').map((r) => r.current)).toEqual([4])
  expect(interimAccounts(history(line('Résultat net', { '2025-12-31': 7 })))!.periods).toEqual([])
  expect(interimAccounts(history(line('Résultat net', { '2026-06-30': 7 })))).toBeNull()
  expect(interimAccounts({ lines: [], periods: [], reports: [] })).toBeNull()
})
