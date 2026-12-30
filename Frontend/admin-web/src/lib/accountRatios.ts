import { change, formatChange, formatValue, yearSeries, type AccountHistory, type AccountLine, type AccountSection, type AccountValueKind } from './accountLines'

/**
 * Ratios et points à retenir de la comparaison N / N-1, calculés à partir des
 * lignes affichées : corriger un montant corrige ses ratios. Une société peut
 * publier en IFRS et en SYSCOHADA : ses lignes portent alors la norme entre
 * parenthèses, et chaque norme est calculée à part, jamais mélangée.
 * Fonctions pures, testées dans accountRatios.test.ts.
 */

const NORM = /\s\((SYSCOHADA|IFRS)\)$/i
export const normOf = (label: string): string => NORM.exec(label)?.[1].toUpperCase() ?? ''
const baseLabel = (label: string) => label.replace(NORM, '')
const withNorm = (label: string, norm: string) => (norm === '' ? label : `${label} (${norm})`)

/** Même normalisation que AccountTableExtractor::key côté serveur. */
const keyOf = (label: string) =>
  label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Les montants de départ, sous les noms que leur donnent les rapports. */
const INPUTS = {
  revenue: ["Chiffre d'affaires", 'CA', "Chiffre d'affaires net", 'Produit net bancaire', 'PNB'],
  gross: ['Marge brute'],
  consumed: ['Achats consommés'],
  goods: ['Achats de marchandises'],
  goodsStock: ['Variation de stocks de marchandises'],
  materials: ['Achats de matières premières et fournitures liées'],
  materialsStock: ['Variation de stocks de matières premières et fournitures liées'],
  ebitda: ['EBITDA', "Excédent brut d'exploitation"],
  depreciation: ['Dotation aux amortissements et dépréciations'],
  operating: ['Résultat opérationnel', "Résultat d'exploitation"],
  net: ['Résultat net', "Résultat net de l'exercice"],
  exceptional: ['Résultat hors activités ordinaires', 'Résultat opérationnel non courant'],
  interest: ["Charges d'intérêt", 'Charges financières', 'Frais financiers et charges assimilées'],
  equity: ['Capitaux propres', 'Total capitaux propres'],
  assets: ['Total bilan', 'Total actif', 'Total du bilan'],
  cash: ['Trésorerie', 'Total trésorerie-actif'],
  loans: ['Emprunts et dettes financières', 'Emprunts et dettes financières diverses'],
  leases: ['Dettes de location -non courant', 'Dettes de location acquisition'],
  leasesShort: ['Dettes de location - courant'],
  overdrafts: ['Découverts bancaires', 'Banques et crédits de trésorerie'],
  debt: ['Dette totale'],
  currentAssets: ['Actifs courants'],
  circulating: ['Total actif circulant'],
  currentLiabilities: ['Passifs courants'],
  circulatingLiabilities: ['Total passif circulant'],
  stocks: ['Stocks', 'Stocks et encours'],
  clients: ['Créances clients', 'Clients'],
  suppliers: ['Dettes fournisseurs', "Fournisseurs d'exploitation"],
  operatingCash: ["Flux d'exploitation"],
  capex: ['Investissements', "Décaissements liés aux acquisitions d'immobilisations corporelles", "Décaissements sur acquisitions d'immobilisations corporelles"],
} satisfies Record<string, string[]>
type Input = keyof typeof INPUTS
/** Le montant de cette période, ou null s'il n'est pas publié. */
type Get = (input: Input) => number | null

const ratio = (top: number | null, bottom: number | null, factor = 1): number | null => (top === null || bottom === null || bottom <= 0 ? null : (top / bottom) * factor)
const minus = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a - b)

/** Coût d'achat de ce qui a été vendu, en positif. */
function cost(get: Get): number | null {
  const consumed = get('consumed')
  if (consumed !== null) return Math.abs(consumed)
  const parts = [get('goods'), get('goodsStock'), get('materials'), get('materialsStock')]
  return parts[0] === null && parts[2] === null ? null : -parts.reduce<number>((sum, part) => sum + (part ?? 0), 0)
}
const gross = (get: Get) => get('gross') ?? minus(get('revenue'), cost(get))
function ebitda(get: Get): number | null {
  const operating = get('operating')
  const depreciation = get('depreciation')
  return get('ebitda') ?? (operating === null || depreciation === null ? null : operating + Math.abs(depreciation))
}
function netDebt(get: Get): number | null {
  const parts = [get('loans'), get('leases'), get('leasesShort'), get('overdrafts')]
  const debt = parts[0] === null && parts[3] === null ? get('debt') : parts.reduce<number>((sum, part) => sum + (part ?? 0), 0)
  return minus(debt, get('cash'))
}
const currentAssets = (get: Get) => get('currentAssets') ?? (get('circulating') === null || get('cash') === null ? null : get('circulating')! + get('cash')!)
const currentLiabilities = (get: Get) => get('currentLiabilities') ?? (get('circulatingLiabilities') === null ? null : get('circulatingLiabilities')! + (get('overdrafts') ?? 0))
const interest = (get: Get) => (get('interest') === null ? null : Math.abs(get('interest')!))

interface Derived {
  label: string
  section: AccountSection
  kind: AccountValueKind
  /** Le calcul, affiché au survol. */
  formula: string
  /** La mesure n'a de sens que sur une année entière. */
  yearOnly?: boolean
  compute: (get: Get, days: number) => number | null
}

const DERIVED: Derived[] = [
  { label: 'Marge brute', section: 'resultat', kind: 'montant', formula: 'chiffre d’affaires − coût des achats vendus', compute: gross },
  { label: 'EBITDA', section: 'resultat', kind: 'montant', formula: 'excédent brut d’exploitation, ou résultat opérationnel + amortissements', compute: ebitda },
  { label: 'Fonds de roulement net', section: 'bilan', kind: 'montant', formula: 'actifs à court terme − dettes à court terme', compute: (get) => minus(currentAssets(get), currentLiabilities(get)) },
  { label: 'Dette financière nette', section: 'bilan', kind: 'montant', formula: 'emprunts + crédit-bail et loyers + découverts (s’ils sont connus) − trésorerie ; négative = plus de trésorerie que de dettes', compute: netDebt },
  {
    label: 'Flux de trésorerie disponible',
    section: 'flux',
    kind: 'montant',
    formula: 'flux d’exploitation − investissements',
    compute: (get) => minus(get('operatingCash'), get('capex') === null ? null : Math.abs(get('capex')!)),
  },
  { label: 'Marge brute (%)', section: 'ratios', kind: 'pourcentage', formula: 'marge brute ÷ chiffre d’affaires', compute: (get) => ratio(gross(get), get('revenue'), 100) },
  { label: 'Marge EBITDA (%)', section: 'ratios', kind: 'pourcentage', formula: 'EBITDA ÷ chiffre d’affaires', compute: (get) => ratio(ebitda(get), get('revenue'), 100) },
  { label: 'Marge opérationnelle (%)', section: 'ratios', kind: 'pourcentage', formula: 'résultat d’exploitation ÷ chiffre d’affaires', compute: (get) => ratio(get('operating'), get('revenue'), 100) },
  { label: 'Marge nette (%)', section: 'ratios', kind: 'pourcentage', formula: 'résultat net ÷ chiffre d’affaires', compute: (get) => ratio(get('net'), get('revenue'), 100) },
  { label: 'ROE (%)', section: 'ratios', kind: 'pourcentage', formula: 'résultat net de la période ÷ capitaux propres', compute: (get) => ratio(get('net'), get('equity'), 100) },
  { label: 'ROA (%)', section: 'ratios', kind: 'pourcentage', formula: 'résultat net de la période ÷ total bilan', compute: (get) => ratio(get('net'), get('assets'), 100) },
  { label: 'Autonomie financière (%)', section: 'ratios', kind: 'pourcentage', formula: 'capitaux propres ÷ total bilan', compute: (get) => ratio(get('equity'), get('assets'), 100) },
  { label: 'Dette nette / capitaux propres (%)', section: 'ratios', kind: 'pourcentage', formula: 'dette financière nette ÷ capitaux propres', compute: (get) => ratio(netDebt(get), get('equity'), 100) },
  { label: 'Dette nette / EBITDA (années)', section: 'ratios', kind: 'nombre', yearOnly: true, formula: 'dette financière nette ÷ EBITDA', compute: (get) => ratio(netDebt(get), ebitda(get)) },
  { label: 'Couverture des intérêts (fois)', section: 'ratios', kind: 'nombre', formula: 'résultat d’exploitation ÷ charges financières', compute: (get) => ratio(get('operating'), interest(get)) },
  { label: 'Liquidité générale (fois)', section: 'ratios', kind: 'nombre', formula: 'actifs à court terme ÷ dettes à court terme', compute: (get) => ratio(currentAssets(get), currentLiabilities(get)) },
  { label: 'Liquidité réduite (fois)', section: 'ratios', kind: 'nombre', formula: '(actifs à court terme − stocks) ÷ dettes à court terme', compute: (get) => ratio(minus(currentAssets(get), get('stocks')), currentLiabilities(get)) },
  { label: 'Délai de rotation des stocks (jours)', section: 'ratios', kind: 'nombre', formula: 'stocks ÷ coût des achats vendus × jours de la période', compute: (get, days) => ratio(get('stocks'), cost(get), days) },
  { label: 'Délai de paiement des clients (jours)', section: 'ratios', kind: 'nombre', formula: 'créances clients ÷ chiffre d’affaires × jours de la période', compute: (get, days) => ratio(get('clients'), get('revenue'), days) },
  {
    label: 'Délai de paiement des fournisseurs (jours)',
    section: 'ratios',
    kind: 'nombre',
    formula: 'dettes fournisseurs ÷ achats × jours de la période',
    compute: (get, days) => ratio(get('suppliers'), get('goods') === null ? cost(get) : Math.abs(get('goods')!) + Math.abs(get('materials') ?? 0), days),
  },
]
/** « Marge brute » et « Marge brute (%) » ont la même clé : le type de valeur les distingue. */
const kindKey = (kind: AccountValueKind, label: string) => `${kind}:${keyOf(label)}`
const FORMULAS = new Map(DERIVED.map((d) => [kindKey(d.kind, d.label), d.formula]))
export const formulaOf = (line: AccountLine): string | undefined => FORMULAS.get(kindKey(line.value_kind, baseLabel(line.label)))

type Amounts = Map<string, Map<string, number>>
const amountsOf = (lines: AccountLine[]): Amounts => new Map(lines.filter((line) => line.value_kind === 'montant').map((line) => [keyOf(line.label), new Map(line.values.map((v) => [v.period_end_date, v.value]))]))
const getter = (amounts: Amounts, norm: string, date: string): Get => (input) => {
  for (const name of INPUTS[input]) {
    const value = amounts.get(keyOf(withNorm(name, norm)))?.get(date)
    if (value !== undefined) return value
  }
  return null
}

/** Part du résultat net à partir de laquelle un élément exceptionnel change la lecture des comptes. */
const EXCEPTIONAL_SHARE = 0.25

/** Gain exceptionnel qui pèse dans le résultat net de la période, en part de ce résultat (1 = 100 %) ; null s'il est faible, négatif ou inconnu. */
export function exceptionalGain(history: AccountHistory, norm: string, end: string): { share: number; loss: boolean } | null {
  const get = getter(amountsOf(history.lines), norm, end)
  const gain = get('exceptional')
  const net = get('net')
  if (gain === null || !net || gain <= EXCEPTIONAL_SHARE * Math.abs(net)) return null
  return { share: gain / Math.abs(net), loss: net < 0 }
}

/** La première de ces lignes que la société publie, dans la norme demandée. */
export function lineNamed(history: AccountHistory, names: string[], norm: string): AccountLine | undefined {
  for (const name of names) {
    const found = history.lines.find((line) => keyOf(line.label) === keyOf(withNorm(name, norm)))
    if (found) return found
  }
  return undefined
}

/** Ajoute les ratios et les montants déduits ; une valeur déjà connue n'est jamais remplacée. */
export function withRatios(history: AccountHistory): AccountHistory {
  const amounts = amountsOf(history.lines)
  const norms = [...new Set(history.lines.map((line) => normOf(line.label)))]
  const lines = history.lines.map((line) => ({ ...line, values: [...line.values] }))
  const byKey = new Map(lines.map((line) => [kindKey(line.value_kind, line.label), line]))
  let nextId = Math.min(0, ...lines.map((line) => line.id)) - 1
  for (const norm of norms) {
    for (const definition of DERIVED) {
      const label = withNorm(definition.label, norm)
      const known = byKey.get(kindKey(definition.kind, label))
      const present = new Set(known?.values.map((v) => v.period_end_date))
      const values = history.periods.flatMap((date) => {
        const month = Number(date.slice(5, 7))
        if (present.has(date) || (definition.yearOnly && month !== 12)) return []
        const value = definition.compute(getter(amounts, norm, date), Math.round((365 * month) / 12))
        return value === null ? [] : [{ period_end_date: date, value: definition.kind === 'montant' ? value : Math.round(value * 100) / 100, source: 'calcul' as const, source_report_id: null }]
      })
      if (values.length === 0) continue
      if (known) known.values = [...known.values, ...values].sort((a, b) => a.period_end_date.localeCompare(b.period_end_date))
      else lines.push({ id: nextId--, label, section: definition.section, value_kind: definition.kind, sort_order: 0, values })
    }
  }
  return { ...history, lines }
}

/** Les lignes qui comptent pour décider ; 'up' : une hausse est favorable, 'down' : une baisse l'est, null : cela dépend. */
const IMPORTANT = new Map<string, 'up' | 'down' | null>(
  (
    [
      ["Chiffre d'affaires", 'up'], ['Produit net bancaire', 'up'], ['EBITDA', 'up'], ['Résultat opérationnel', 'up'], ["Résultat d'exploitation", 'up'], ['Résultat net', 'up'],
      ['Coût du risque', null], ['Dividende brut par action proposé', 'up'], ['Dividende par action', 'up'],
      ['Total bilan', null], ['Capitaux propres', 'up'], ['Trésorerie', 'up'], ['Total trésorerie-actif', 'up'], ['Dette financière nette', 'down'], ['Fonds de roulement net', 'up'],
      ['Dépôts de la clientèle', 'up'], ['Crédits nets à la clientèle', 'up'], ['Créances en souffrance', 'down'],
      ["Flux d'exploitation", 'up'], ['Flux de trésorerie disponible', 'up'], ['Trésorerie nette de clôture', 'up'],
      ['Marge brute (%)', 'up'], ['Marge EBITDA (%)', 'up'], ['Marge opérationnelle (%)', 'up'], ['Marge nette (%)', 'up'], ['ROE (%)', 'up'], ['ROA (%)', 'up'],
      ['Autonomie financière (%)', 'up'], ['Dette nette / capitaux propres (%)', 'down'], ['Dette nette / EBITDA (années)', 'down'], ['Couverture des intérêts (fois)', 'up'],
      ['Liquidité générale (fois)', 'up'], ['Liquidité réduite (fois)', 'up'], ['Délai de rotation des stocks (jours)', 'down'], ['Délai de paiement des clients (jours)', 'down'],
      ['Délai de paiement des fournisseurs (jours)', null],
    ] as [string, 'up' | 'down' | null][]
  ).map(([label, better]) => [keyOf(label), better]),
)
export const isImportant = (line: AccountLine): boolean => IMPORTANT.has(keyOf(baseLabel(line.label)))

/** Une évolution favorable ou défavorable ; null pour une ligne ordinaire ou une évolution de moins de 1. */
export function trendOf(line: AccountLine, delta: number | null): 'bon' | 'vigilance' | null {
  const better = IMPORTANT.get(keyOf(baseLabel(line.label)))
  if (!better || delta === null || Math.abs(delta) < (line.value_kind === 'pourcentage' ? 0.5 : 1)) return null
  return delta > 0 === (better === 'up') ? 'bon' : 'vigilance'
}

export interface Highlight {
  tone: 'bon' | 'vigilance' | 'info'
  /** La ligne concernée, repérée aussi dans le tableau. */
  label: string
  text: string
}
/** Présentation des trois natures de points, commune à tous les écrans. */
export const HIGHLIGHT_TONES: Record<Highlight['tone'], { title: string; mark: string; className: string }> = {
  vigilance: { title: 'À surveiller', mark: '!', className: 'text-red-700 dark:text-red-400' },
  bon: { title: 'Points forts', mark: '✓', className: 'text-emerald-700 dark:text-emerald-400' },
  info: { title: 'À savoir', mark: 'i', className: 'text-gray-600 dark:text-gray-400' },
}
export interface Highlights {
  year: number
  norm: string
  items: Highlight[]
}

/**
 * Les points à retenir de la dernière année connue. Les seuils sont des
 * repères courants d'analyse financière, pas des règles propres à la société.
 */
export function highlightsOf(history: AccountHistory, monthDay: string): Highlights | null {
  const amounts = amountsOf(history.lines)
  const yearsOf = (norm: string) => history.periods.filter((d) => d.slice(5) === monthDay && getter(amounts, norm, d)('net') !== null).map((d) => Number(d.slice(0, 4)))
  const norms = [...new Set(history.lines.map((line) => normOf(line.label)))]
    .map((norm) => ({ norm, year: Math.max(...yearsOf(norm)) }))
    .filter((n) => Number.isFinite(n.year))
    .sort((a, b) => b.year - a.year)
  if (norms.length === 0) return null
  const { norm, year } = norms[0]
  const items: Highlight[] = []
  const now = getter(amounts, norm, `${year}-${monthDay}`)
  const before = getter(amounts, norm, `${year - 1}-${monthDay}`)
  const line = (name: string) => history.lines.find((l) => keyOf(l.label) === keyOf(withNorm(name, norm)))
  const at = (name: string, y: number) => line(name)?.values.find((v) => v.period_end_date === `${y}-${monthDay}`)?.value ?? null
  const add = (tone: Highlight['tone'], name: string, text: string) => items.push({ tone, label: line(name)?.label ?? withNorm(name, norm), text })
  const money = (value: number) => `${formatValue('montant', value)} FCFA`
  const number = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  const step = (name: string) => {
    const found = line(name)
    if (!found) return null
    const series = yearSeries(found, monthDay)
    return change(found.value_kind, series.find((p) => p.year === year - 1), series.find((p) => p.year === year))
  }
  const bank = line('Produit net bancaire') !== undefined

  const revenueName = bank ? 'Produit net bancaire' : "Chiffre d'affaires"
  const revenue = step(revenueName)
  if (revenue !== null && Math.abs(revenue) >= 3) add(revenue > 0 ? 'bon' : 'vigilance', revenueName, `L’activité ${revenue > 0 ? 'progresse' : 'recule'} : ${bank ? 'produit net bancaire' : 'chiffre d’affaires'} ${formatChange('montant', revenue)}, à ${money(now('revenue')!)}.`)

  const operatingName = line('Résultat opérationnel') ? 'Résultat opérationnel' : "Résultat d'exploitation"
  const operating = step(operatingName)
  if (now('operating') !== null && now('operating')! < 0) add('vigilance', operatingName, `L’activité elle-même perd de l’argent : résultat d’exploitation de ${money(now('operating')!)}.`)
  else if (operating !== null && Math.abs(operating) >= 5) add(operating > 0 ? 'bon' : 'vigilance', operatingName, `Résultat d’exploitation ${formatChange('montant', operating)}, à ${money(now('operating')!)}.`)

  const net = now('net')!
  const netStep = step('Résultat net')
  if (net < 0) add('vigilance', 'Résultat net', `La société est en perte : ${money(net)}.`)
  else if (netStep !== null) add(Math.abs(netStep) < 3 ? 'info' : netStep > 0 ? 'bon' : 'vigilance', 'Résultat net', `Résultat net ${formatChange('montant', netStep)}, à ${money(net)}.`)

  for (const [get, y] of [[now, year], [before, year - 1]] as const) {
    const exceptional = get('exceptional')
    const base = get('net')
    if (exceptional !== null && base !== null && Math.abs(exceptional) > EXCEPTIONAL_SHARE * Math.abs(base)) {
      add('info', 'Résultat net', `Le résultat de ${y} comprend ${money(exceptional)} d’éléments exceptionnels, qui ne se répètent pas forcément.${y < year ? ' L’évolution du résultat net est donc à lire avec prudence.' : ''}`)
    }
  }

  const cash = now('operatingCash')
  if (cash !== null && !bank) {
    if (cash < 0) add('vigilance', "Flux d'exploitation", `L’activité a consommé de la trésorerie (${money(cash)})${net > 0 ? ' alors que la société est bénéficiaire' : ''}. Regarde du côté des stocks, des clients et des fournisseurs.`)
    else if (net > 0 && cash >= net) add('bon', "Flux d'exploitation", `Le bénéfice est bien encaissé : l’activité a rapporté ${money(cash)} de trésorerie.`)
  }

  if (!bank) {
    const debt = at('Dette financière nette', year)
    const overdraftsKnown = now('overdrafts') !== null
    const previousDebt = at('Dette financière nette', year - 1)
    const weight = at('Dette nette / capitaux propres (%)', year)
    if (debt !== null && debt <= 0) add(overdraftsKnown ? 'bon' : 'info', 'Dette financière nette', overdraftsKnown ? `Pas de dette nette : la trésorerie dépasse les dettes financières de ${money(-debt)}.` : `La trésorerie dépasse les emprunts de ${money(-debt)}, sans compter d’éventuels découverts bancaires, non connus ici.`)
    else if (debt !== null && weight !== null) {
      const rising = previousDebt !== null && debt > previousDebt * 1.2 && debt - previousDebt > 0.05 * (now('equity') ?? Infinity)
      if (weight > 100 || rising) add('vigilance', 'Dette financière nette', `La dette nette atteint ${money(debt)}, soit ${number(weight)} % des capitaux propres${rising ? ` (${previousDebt! > 0 ? money(previousDebt!) : 'aucune'} un an plus tôt)` : ''}.`)
    }
    const cover = at('Couverture des intérêts (fois)', year)
    if (cover !== null && cover < 2) add('vigilance', 'Couverture des intérêts (fois)', `Le résultat d’exploitation ne couvre que ${number(cover)} fois les charges financières (repère : au moins 2).`)
    else if (cover !== null && cover >= 5) add('bon', 'Couverture des intérêts (fois)', cover > 100 ? 'Les charges financières sont négligeables face au résultat d’exploitation.' : `Les charges financières sont couvertes ${number(cover)} fois par le résultat d’exploitation.`)
    const liquidity = at('Liquidité générale (fois)', year)
    if (liquidity !== null && liquidity < 1) add('vigilance', 'Liquidité générale (fois)', `Les dettes à court terme dépassent les actifs à court terme (liquidité de ${number(liquidity)}).`)
    const autonomy = at('Autonomie financière (%)', year)
    if (autonomy !== null && autonomy < 20) add('vigilance', 'Autonomie financière (%)', `Les capitaux propres ne financent que ${number(autonomy)} % du bilan (repère : au moins 20 %).`)
    for (const [name, what] of [['Délai de rotation des stocks (jours)', 'Les stocks restent'], ['Délai de paiement des clients (jours)', 'Les clients paient en']] as const) {
      const days = at(name, year)
      const old = at(name, year - 1)
      if (days !== null && old !== null && Math.abs(days - old) >= 10) add(days > old ? 'vigilance' : 'bon', name, `${what} ${Math.round(days)} jours${name.includes('stocks') ? ' en moyenne' : ''}, contre ${Math.round(old)} un an plus tôt.`)
    }
  }
  const roe = at('ROE (%)', year)
  if (roe !== null && monthDay === '12-31' && roe >= 15) add('bon', 'ROE (%)', `Rentabilité des capitaux propres élevée : ${number(roe)} %.`)

  const order = { vigilance: 0, bon: 1, info: 2 }
  return { year, norm, items: items.sort((a, b) => order[a.tone] - order[b.tone]) }
}
