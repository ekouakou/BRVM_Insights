import { expect, it } from 'vitest'
import { companyDossierToMarkdown } from './companyDossier'
import type { TheoreticalValue } from './theoreticalValue'
import { buildTheoreticalValueDossier } from './theoreticalValueDossier'

const off = { applicable: false, reason: 'Pas de trésorerie connue.', value_per_share: null, upside_percent: null, growth_rate_percent: null, growth_rate_source: null, implied_growth_percent: null }
const value = (id: number, symbol: string, computed: boolean) =>
  ({
    company_id: id, symbol, name: `Société ${symbol}`, sector: 'Télécoms',
    model: {
      assumptions: { risk_free_rate_percent: 6.5, market_risk_premium_percent: 6, corporate_tax_rate_percent: 25, terminal_growth_rate_percent: 2.5, dcf_explicit_years: 5 },
      beta: 1.3, beta_source: 'computed', beta_sample_days: 491, cost_of_equity_percent: 14.3,
      wacc: { wacc_percent: 13.4, cost_of_debt_after_tax_percent: 4.5, cost_of_debt_source: 'extracted', equity_weight_percent: 90 },
      roic_eva: { roic_percent: 27 },
      dcf: off,
      ddm: computed ? { ...off, applicable: true, reason: null, value_per_share: 1511, upside_percent: -61.5, growth_rate_percent: 2.5, growth_rate_source: 'assumed_terminal_growth', implied_growth_percent: 9.45 } : off,
      inputs: {
        market_price: 3925, price_date: '2026-12-30', shares_outstanding: 1e9, dividend_per_share: 174, dividend_source: 'bulletin', dividends: [{ date: '2025-05-22', amount: 165.5 }, { date: '2026-05-26', amount: 174 }],
        revenue: 1.9e12, net_income: 4e11, operating_income: 6e11, ebitda: 9e11, total_debt: 4e11, total_equity: 1.4e12, cash_position: 5e11, net_debt: -1e11, free_cash_flow: 3.9e11, interest_expense: 2e10, report_title: 'Exercice 2025', report_date: '2026-02-16',
      },
      summary: { verdict: computed ? 'surcoté' : null, confidence: computed ? 'faible' : null, warnings: computed ? ['Écart énorme avec le cours.'] : [] },
    },
  }) as unknown as TheoreticalValue

it('exporte toutes les sociétés, de quoi refaire les calculs, et ce qui manque', () => {
  const dossier = buildTheoreticalValueDossier(
    { values: [value(1, 'SNTS', true), value(2, 'BNBC', false)], companies: [{ company_id: 1, symbol: 'SNTS', name: 'Sonatel' }, { company_id: 3, symbol: 'NEIC', name: 'NEI-CEDA' }] },
    '2026-12-31',
    ['PER officiel : panne'],
  )
  const md = companyDossierToMarkdown(dossier)
  expect(md).toContain('3 sociétés, dont 1 avec une valeur calculée')
  expect(md).toContain('## 1. Consigne d’analyse (prompt)')
  expect(md).toContain('| SNTS | Télécoms | 3 925 | — | — | 1 511 | -61,5 % |')
  expect(md).toContain('2025-05-22 : 165,5 ; 2026-05-26 : 174')
  expect(md).toContain('- Réserve : Écart énorme avec le cours.')
  expect(md).toContain('| BNBC | Société BNBC | Pas de trésorerie connue. |')
  expect(md).toContain('| NEIC | NEI-CEDA | Aucun rapport')
  expect(md).toContain('PER officiel : panne')
  expect(md).not.toMatch(/undefined|NaN/)
})
