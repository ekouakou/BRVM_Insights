import { callApi } from './apiClient'
import { dateOnly, fcfa, keyValues, num, paragraph, pctText, percent, promptBlocks, subtitle, table } from './dossierModel'
import type { CompanyDossier, DossierBlock, DossierSection } from './dossierModel'
import { todayIso } from './format'
import { CONFIDENCE, fetchTheoreticalValues, VERDICTS, type TheoreticalValue } from './theoreticalValue'
import { theoreticalValuePrompt } from './theoreticalValuePrompt'
import { errorMessage } from './toast'
import type { Company, ValuationOverview } from './types'

/**
 * Export de l'écran « Valeur théorique » : toutes les sociétés, avec les
 * données, les hypothèses et les formules qui permettent de refaire chaque
 * calcul ailleurs. Sans plafond, quel que soit le filtre affiché.
 */
export interface TheoreticalValueData {
  values: TheoreticalValue[]
  companies?: Pick<Company, 'company_id' | 'symbol' | 'name'>[]
  official?: ValuationOverview
}

const CONFIDENCE_ORDER = { correcte: 0, limitée: 1, faible: 2 } as const
const dense = (headers: string[], rows: string[][]): DossierBlock => ({ type: 'table', headers, rows, dense: true })
const millions = (v: number | null): string => (v === null ? '—' : num(v / 1e6, Math.abs(v) < 1e7 ? 2 : 0))
const ratio = (a: number | null, b: number | null): number | null => (a !== null && b !== null && b > 0 ? a / b : null)

/** Ratios au dernier cours, calculés sur les mêmes données que la valeur théorique. */
function ratios({ model: { inputs: i } }: TheoreticalValue) {
  const cap = i.market_price !== null && i.shares_outstanding !== null ? i.market_price * i.shares_outstanding : null
  const percentOf = (v: number | null): number | null => (v === null ? null : v * 100)
  const dividends = i.dividend_per_share !== null && i.shares_outstanding !== null ? i.dividend_per_share * i.shares_outstanding : null
  return {
    cap,
    per: i.net_income !== null && i.net_income > 0 ? ratio(cap, i.net_income) : null,
    pbr: ratio(cap, i.total_equity),
    roe: percentOf(ratio(i.net_income, i.total_equity)),
    yield: percentOf(ratio(i.dividend_per_share, i.market_price)),
    payout: percentOf(ratio(dividends, i.net_income)),
  }
}

function median(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null).sort((a, b) => a - b)
  if (known.length === 0) return null
  const middle = Math.floor(known.length / 2)
  return known.length % 2 ? known[middle] : (known[middle - 1] + known[middle]) / 2
}

export async function loadTheoreticalValueDossier(): Promise<CompanyDossier> {
  const warnings: string[] = []
  const optional = async <T>(label: string, request: Promise<T>): Promise<T | undefined> => {
    try {
      return await request
    } catch (e) {
      warnings.push(`${label} : ${errorMessage(e)}`)
      return undefined
    }
  }
  const [values, companies, official] = await Promise.all([
    fetchTheoreticalValues(),
    optional('Liste des sociétés', callApi<Company[]>('api_companies.php', 'list', { per_page: 200, active: 1 })),
    optional('PER et rendement du bulletin officiel', callApi<ValuationOverview>('api_market_insights.php', 'valuation_overview', {})),
  ])
  if (values.length === 0) throw new Error('aucun rapport annuel analysé, donc aucune valeur à exporter.')
  return buildTheoreticalValueDossier({ values, companies, official }, todayIso(), warnings)
}

export const theoreticalValueFileName = (today: string, extension: 'md' | 'pdf'): string => `valeur_theorique_BRVM_${today}.${extension}`

export function buildTheoreticalValueDossier(data: TheoreticalValueData, today: string, warnings: string[] = []): CompanyDossier {
  const values = [...data.values].sort((a, b) => a.symbol.localeCompare(b.symbol))
  const computed = values.filter((v) => v.model.summary.verdict !== null)
  const ranked = [...computed].sort(
    (a, b) => CONFIDENCE_ORDER[a.model.summary.confidence!] - CONFIDENCE_ORDER[b.model.summary.confidence!] || a.symbol.localeCompare(b.symbol),
  )
  const without = values.filter((v) => v.model.summary.verdict === null)
  const present = new Set(values.map((v) => v.company_id))
  const noReport = (data.companies ?? []).filter((c) => !present.has(c.company_id))
  const official = new Map((data.official?.rows ?? []).map((r) => [r.company_id, r]))
  const prices = values.map((v) => v.model.inputs.price_date).filter((d): d is string => d !== null).sort()

  const sections: (DossierSection | null)[] = [
    {
      title: 'Consigne d’analyse (prompt)',
      blocks: [paragraph('À donner tel quel à l’assistant qui analysera ce document. Les lignes entre crochets sont à adapter.'), ...promptBlocks(theoreticalValuePrompt(today))],
    },
    methodSection(values[0]),
    {
      title: 'Résultat pour chaque société',
      blocks: [
        paragraph('Classé par niveau de confiance, puis par ordre alphabétique. Écart : valeur calculée comparée au cours ; négatif, l’action coûte plus que la valeur calculée.'),
        dense(
          ['Titre', 'Secteur', 'Cours', 'Valeur DCF', 'Écart DCF', 'Valeur DDM', 'Écart DDM', 'Conclusion', 'Confiance', 'Réserves'],
          ranked.map(({ symbol, sector, model: m }) => [
            symbol, sector ?? '—', num(m.inputs.market_price, 0),
            num(m.dcf.value_per_share, 0), pctText(m.dcf.upside_percent, 1), num(m.ddm.value_per_share, 0), pctText(m.ddm.upside_percent, 1),
            VERDICTS[m.summary.verdict!].label, CONFIDENCE[m.summary.confidence!].label, String(m.summary.warnings.length),
          ]),
        ),
      ],
    },
    comparisonSection(values, official, data.official?.last_date ?? null),
    accountsSection(values),
    {
      title: 'Fiche de calcul de chaque société',
      blocks: [paragraph('Toutes les données d’entrée et les étapes du calcul, pour pouvoir le refaire.'), ...computed.flatMap(companyBlocks)],
    },
    without.length + noReport.length > 0
      ? {
          title: 'Sociétés sans valeur calculée',
          blocks: [
            table(
              ['Titre', 'Société', 'Trésorerie (DCF)', 'Dividendes (DDM)'],
              [
                ...without.map((v) => [v.symbol, v.name, v.model.dcf.reason ?? '—', v.model.ddm.reason ?? '—']),
                ...noReport.map((c) => [c.symbol, c.name, 'Aucun rapport couvrant une année entière n’a été analysé.', 'Aucun rapport couvrant une année entière n’a été analysé.']),
              ],
            ),
          ],
        }
      : null,
    {
      title: 'Limites de ce document',
      blocks: [
        {
          type: 'list',
          items: [
            'Une valeur théorique est un ordre de grandeur, pas un prix juste ni un conseil d’achat ou de vente.',
            'Les comptes ont été relevés dans les rapports publiés, en partie par IA : un chiffre peut être faux ou manquant. Le titre du rapport utilisé figure dans chaque fiche.',
            'Le DCF part de la trésorerie d’une seule année et la suppose durable.',
            'Le DDM suppose une hausse lente et sans fin du dividende. Il sous-estime les sociétés qui distribuent peu ou grandissent vite.',
            'Le bêta d’un titre peu échangé est peu fiable, donc son taux exigé aussi.',
            'Les dividendes sont nets d’impôt ; les hypothèses de taux sont les mêmes pour tous les pays de la zone.',
            ...warnings.map((w) => `Donnée non chargée au moment de l’export — ${w}`),
          ],
        },
      ],
    },
  ]

  return {
    symbol: 'Valeur théorique des actions',
    name: 'BRVM : résultats, données et calculs de toutes les sociétés',
    startDate: today,
    endDate: today,
    generatedOn: today,
    label: `valeur théorique au ${today}`,
    meta: [
      `${values.length + noReport.length} sociétés, dont ${computed.length} avec une valeur calculée`,
      ...(prices.length > 0 ? [`Derniers cours : du ${dateOnly(prices.at(-1))}${prices[0] !== prices.at(-1) ? ` (le plus ancien : ${dateOnly(prices[0])})` : ''}`] : []),
      `Document produit par BRVM Insights le ${today}`,
    ],
    sections: sections.filter((s): s is DossierSection => s !== null),
    closes: [],
    landscape: true,
    warnings,
  }
}

function methodSection(sample: TheoreticalValue): DossierSection {
  const a = sample.model.assumptions
  return {
    title: 'Hypothèses et formules',
    blocks: [
      subtitle('Hypothèses communes à toutes les sociétés'),
      keyValues([
        ['Taux sans risque (obligation d’État)', percent(a.risk_free_rate_percent)],
        ['Prime de risque des actions', percent(a.market_risk_premium_percent)],
        ['Impôt sur les sociétés', percent(a.corporate_tax_rate_percent)],
        ['Croissance à long terme', percent(a.terminal_growth_rate_percent)],
        ['Années projetées', num(a.dcf_explicit_years, 0)],
      ]),
      subtitle('Formules'),
      {
        type: 'list',
        items: [
          'Taux exigé par l’actionnaire = taux sans risque + bêta × prime de risque. Le bêta compare les variations quotidiennes du titre à celles de l’indice BRVM Composite, sur deux ans.',
          'Coût moyen du capital = part des fonds propres × taux exigé + part de la dette × coût de la dette après impôt. Les parts viennent de la capitalisation boursière et de la dette totale.',
          'Coût de la dette avant impôt = intérêts ÷ dette totale ; si ce taux manque, est négatif ou dépasse 15 %, taux sans risque + 2 points.',
          `DCF : la trésorerie disponible du dernier exercice grandit au rythme retenu (entre -10 et +15 % par an) pendant ${a.dcf_explicit_years} ans, puis au rythme de long terme. Le tout est ramené à aujourd’hui au coût moyen du capital, moins la dette nette, divisé par le nombre d’actions. Il ne s’applique ni aux banques ni aux assurances.`,
          'DDM : dividende × (1 + croissance) ÷ (taux exigé − croissance). La croissance est celle relevée dans les rapports, à défaut celle de long terme.',
          'Hausse du dividende que suppose le cours = (taux exigé × cours − dividende) ÷ (cours + dividende).',
        ],
      },
      subtitle('Conclusions et confiance'),
      {
        type: 'list',
        items: [
          'Moins de 15 % d’écart en moyenne : cours proche de la valeur calculée. Un écart de plus de 15 % dans chaque sens selon la méthode : les méthodes se contredisent.',
          ...Object.values(CONFIDENCE).map((c) => `${c.label} : ${c.help}`),
        ],
      },
    ],
  }
}

function comparisonSection(values: TheoreticalValue[], official: Map<number, ValuationOverview['rows'][number]>, officialDate: string | null): DossierSection {
  const rows = values.map((v) => ({ v, r: ratios(v) }))
  const sectors = [...new Set(values.map((v) => v.sector ?? 'Sans secteur'))].sort((a, b) => a.localeCompare(b))
  return {
    title: 'Comparaison entre sociétés et secteurs',
    blocks: [
      subtitle('Médiane de chaque secteur'),
      dense(
        ['Secteur', 'Sociétés', 'PER', 'Cours / actif net', 'Rentabilité des capitaux propres', 'Rendement net', 'Part du bénéfice versée', 'Écart DDM'],
        sectors.map((sector) => {
          const mine = rows.filter(({ v }) => (v.sector ?? 'Sans secteur') === sector)
          const mid = (pick: (r: (typeof mine)[number]) => number | null) => median(mine.map(pick))
          return [sector, String(mine.length), num(mid((x) => x.r.per), 1), num(mid((x) => x.r.pbr)), percent(mid((x) => x.r.roe), 1), percent(mid((x) => x.r.yield), 1), percent(mid((x) => x.r.payout), 0), pctText(mid((x) => x.v.model.ddm.upside_percent), 0)]
        }),
      ),
      subtitle('Société par société'),
      paragraph(`Ratios calculés au dernier cours sur les comptes de ce document. Le PER et le rendement officiels viennent du bulletin de la BRVM${officialDate ? ` du ${officialDate}` : ''} : un écart signale des comptes différents.`),
      dense(
        ['Titre', 'Secteur', 'Capitalisation (M FCFA)', 'PER', 'PER officiel', 'Cours / actif net', 'Rentabilité des capitaux propres', 'Rendement net', 'Rendement officiel', 'Part du bénéfice versée', 'Hausse du dividende supposée'],
        rows.map(({ v, r }) => {
          const o = official.get(v.company_id)
          return [v.symbol, v.sector ?? '—', millions(r.cap), num(r.per, 1), num(o?.per, 1), num(r.pbr), percent(r.roe, 1), percent(r.yield, 1), percent(o?.yield_percent, 1), percent(r.payout, 0), percent(v.model.ddm.implied_growth_percent, 1)]
        }),
      ),
    ],
  }
}

function accountsSection(values: TheoreticalValue[]): DossierSection {
  return {
    title: 'Comptes utilisés (en millions de FCFA)',
    blocks: [
      dense(
        ['Titre', 'Chiffre d’affaires', 'EBITDA', 'Résultat d’exploitation', 'Résultat net', 'Trésorerie disponible', 'Dette totale', 'Trésorerie', 'Capitaux propres', 'Intérêts', 'Publié le'],
        values.map(({ symbol, model: { inputs: i } }) => [
          symbol, millions(i.revenue), millions(i.ebitda), millions(i.operating_income), millions(i.net_income), millions(i.free_cash_flow),
          millions(i.total_debt), millions(i.cash_position), millions(i.total_equity), millions(i.interest_expense), dateOnly(i.report_date),
        ]),
      ),
    ],
  }
}

const GROWTH_SOURCES: Record<string, string> = {
  revenue_cagr: 'croissance passée du chiffre d’affaires', net_income_cagr: 'croissance passée du bénéfice', none_assumed_zero: 'aucune croissance connue, zéro retenu',
  dividend_cagr: 'croissance passée du dividende', assumed_terminal_growth: 'hypothèse de long terme',
}

function companyBlocks({ symbol, name, model: m }: TheoreticalValue): DossierBlock[] {
  const { inputs: i, summary: s, dcf, ddm, wacc } = m
  const growth = (value: number | null, source: string | null): string => (value === null ? '—' : `${percent(value)}${source ? ` (${GROWTH_SOURCES[source] ?? source})` : ''}`)
  const blocks: DossierBlock[] = [
    subtitle(`${symbol} — ${name}`),
    keyValues([
      ['Conclusion', `${VERDICTS[s.verdict!].label}. ${CONFIDENCE[s.confidence!].label}.`],
      ['Rapport utilisé', i.report_title ?? '—'],
      ['Cours', `${fcfa(i.market_price)}${i.price_date ? ` (${i.price_date})` : ''}`],
      ['Nombre d’actions', num(i.shares_outstanding, 0)],
      ['Bêta', `${num(m.beta, 3)} (${m.beta_source === 'computed' ? `calculé sur ${m.beta_sample_days} séances` : 'supposé égal à 1, faute d’historique'})`],
      ['Taux exigé par l’actionnaire', percent(m.cost_of_equity_percent)],
      ['Coût de la dette après impôt', `${percent(wacc.cost_of_debt_after_tax_percent)} (${wacc.cost_of_debt_source === 'extracted' ? 'tiré des comptes' : 'supposé'})`],
      ['Part des fonds propres dans le financement', percent(wacc.equity_weight_percent, 1)],
      ['Coût moyen du capital', percent(wacc.wacc_percent)],
      ['Rentabilité des capitaux investis', percent(m.roic_eva.roic_percent)],
      ['Dividendes nets versés par action', i.dividends.length > 0 ? i.dividends.map((d) => `${d.date} : ${num(d.amount)}`).join(' ; ') : '—'],
      ...((dcf.applicable
        ? [
            ['DCF — trésorerie de départ', fcfa(i.free_cash_flow)],
            ['DCF — croissance retenue', growth(dcf.growth_rate_percent, dcf.growth_rate_source)],
            ['DCF — trésorerie projetée, puis ramenée à aujourd’hui', dcf.projected_free_cash_flows.map((f) => `année ${f.year} : ${millions(f.fcf)} M, soit ${millions(f.present_value)} M`).join(' ; ')],
            ['DCF — valeur au-delà des années projetées, ramenée à aujourd’hui', fcfa(dcf.present_value_terminal_value)],
            ['DCF — valeur de l’entreprise', fcfa(dcf.enterprise_value)],
            ['DCF — dette nette déduite', fcfa(dcf.net_debt_deducted)],
            ['DCF — valeur par action', `${fcfa(dcf.value_per_share)} (${pctText(dcf.upside_percent, 1)} par rapport au cours)`],
          ]
        : [['DCF', dcf.reason ?? 'Non applicable']]) as [string, string][]),
      ...((ddm.applicable
        ? [
            ['DDM — dividende de départ', `${fcfa(i.dividend_per_share, 2)} (${i.dividend_source === 'bulletin' ? 'net, bulletin officiel' : 'rapport de la société'})`],
            ['DDM — croissance retenue', growth(ddm.growth_rate_percent, ddm.growth_rate_source)],
            ['DDM — valeur par action', `${fcfa(ddm.value_per_share)} (${pctText(ddm.upside_percent, 1)} par rapport au cours)`],
            ['DDM — hausse annuelle du dividende que suppose le cours', percent(ddm.implied_growth_percent)],
          ]
        : [['DDM', ddm.reason ?? 'Non applicable']]) as [string, string][]),
    ]),
  ]
  if (s.warnings.length > 0) blocks.push({ type: 'list', items: s.warnings.map((w) => `Réserve : ${w}`) })
  return blocks
}
