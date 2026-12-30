/**
 * Étude automatique d'une société : l'avis, les points forts, les points de
 * vigilance et les conseils tirés des lectures de companyStudy.ts, sans IA.
 * Le même chiffre donne toujours le même avis. Fonctions pures, testées dans
 * studyReport.test.ts ; mêmes phrases dans la carte de l'onglet « Étude » et
 * dans le rapport téléchargé.
 */
import { formatChange, formatValue } from './accountLines'
import { HIGHLIGHT_TONES } from './accountRatios'
import { STUDY_GUIDES } from './companyGuides'
import type { CompanyStudy, StudyReading, StudyStatus } from './companyStudy'
import { paragraph, subtitle, table, type CompanyDossier, type DossierBlock, type DossierSection } from './dossierModel'
import type { AccountPeriod } from './leaderAccounts'
import type { Company } from './types'
import type { AssignedTag } from './useCompanyTags'
import { TABS } from '../components/company/dashboardTabs'

/** En dessous, trop peu d'indicateurs jugés pour donner un avis. */
export const MIN_JUDGED = 3
/** Part des indicateurs jugés « à surveiller » : jusqu'à 25 % l'avis est favorable, à partir de 50 % il appelle à la prudence. */
export const FAVORABLE_SHARE = 0.25
export const CAUTION_SHARE = 0.5

export type StudyOpinion = 'favorable' | 'mitige' | 'prudence' | 'insuffisant'
export const OPINION_LABELS: Record<StudyOpinion, string> = {
  favorable: 'Favorable',
  mitige: 'Mitigé',
  prudence: 'Prudence',
  insuffisant: 'Pas assez de chiffres',
}

export interface StudyPoint {
  id: string
  label: string
  value: string
  detail: string | null
  /** Ce que les guides en concluent, chaque raison une seule fois. */
  why: string[]
  tab: string
}
export interface StudySummary {
  opinion: StudyOpinion
  /** D'où vient l'avis, en une ou deux phrases. */
  why: string
  counts: { vigilance: number; bon: number; neutre: number; missing: number }
  strengths: StudyPoint[]
  watch: StudyPoint[]
  advice: string[]
  missing: { label: string; why: string }[]
}

export const statusOf = (r: StudyReading): StudyStatus => (r.guides.some((g) => g.verdict?.status === 'vigilance') ? 'vigilance' : r.guides.some((g) => g.verdict?.status === 'bon') ? 'bon' : 'neutre')
const tabLabel = (r: StudyReading) => TABS.find((t) => t.id === r.tab)?.label ?? 'Étude'
const unique = (values: string[]) => [...new Set(values)]
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
const sentence = (value: string) => (/[.!?…]$/.test(value.trim()) ? value.trim() : `${value.trim()}.`)

function point(r: StudyReading, status: StudyStatus): StudyPoint {
  return { id: r.id, label: r.label, value: r.value ?? '—', detail: r.detail, why: unique(r.guides.flatMap((g) => (g.verdict?.status === status ? [g.verdict.why] : []))), tab: tabLabel(r) }
}

export function summarizeStudy(study: CompanyStudy): StudySummary {
  const known = study.readings.filter((r) => r.value !== null)
  const missing = study.readings.filter((r) => r.value === null).map((r) => ({ label: r.label, why: r.missing ?? 'pas de chiffre' }))
  const watchReadings = known.filter((r) => statusOf(r) === 'vigilance')
  const strongReadings = known.filter((r) => statusOf(r) === 'bon')
  const counts = { vigilance: watchReadings.length, bon: strongReadings.length, neutre: known.length - watchReadings.length - strongReadings.length, missing: missing.length }
  const judged = counts.vigilance + counts.bon
  const outdated = study.accounts?.outdated ?? false

  let opinion: StudyOpinion
  let why: string
  if (judged < MIN_JUDGED) {
    opinion = 'insuffisant'
    why = `Seulement ${plural(judged, 'indicateur a pu être jugé', 'indicateurs ont pu être jugés')} : il en faut au moins ${MIN_JUDGED} pour donner un avis.`
  } else {
    const share = counts.vigilance / judged
    opinion = share >= CAUTION_SHARE ? 'prudence' : share <= FAVORABLE_SHARE ? 'favorable' : 'mitige'
    why = `Sur ${judged} indicateurs jugés, ${plural(counts.bon, 'est favorable', 'sont favorables')} et ${plural(counts.vigilance, 'est à surveiller', 'sont à surveiller')}.`
    if (opinion === 'favorable' && outdated) {
      opinion = 'mitige'
      why += ` L’avis est ramené à « Mitigé » : les derniers comptes connus sont ceux de ${study.accounts!.annual.label}.`
    }
  }

  const advice = watchReadings.map((r) => {
    const hints = unique(r.guides.flatMap((g) => (g.verdict?.status === 'vigilance' ? [sentence(g.hint)] : [])))
    return `${r.label} (${r.value}) : ${hints.join(' ')}${r.tab === 'etude' ? '' : ` À revoir dans l’onglet « ${tabLabel(r)} ».`}`
  })
  if (outdated) advice.push(`Cherche des comptes plus récents : le dernier exercice connu est ${study.accounts!.annual.label}.`)
  if (!study.accounts) advice.push('Aucun exercice annuel n’est enregistré : ajoute les comptes dans l’onglet « Fondamentaux » avant de conclure.')
  if (study.accounts?.interim) advice.push(`Des comptes plus récents existent (${study.accounts.interim.label}) : compare-les à la même période un an plus tôt, pas à l’exercice entier.`)
  if (missing.length > 0) advice.push(`${plural(missing.length, 'indicateur n’a', 'indicateurs n’ont')} pas de chiffre : vérifie-les toi-même avant de conclure.`)

  return { opinion, why, counts, strengths: strongReadings.map((r) => point(r, 'bon')), watch: watchReadings.map((r) => point(r, 'vigilance')), advice, missing }
}

const pointRows = (points: StudyPoint[]) => points.map((p) => [p.label, p.value, p.why.join(' ')])

function accountsBlocks(title: string, period: AccountPeriod, note?: string): DossierBlock[] {
  const year = Number(period.end.slice(0, 4))
  const blocks: DossierBlock[] = [subtitle(title)]
  if (note) blocks.push(paragraph(note))
  if (period.report) blocks.push(paragraph(`Source : ${period.report.title}`))
  if (period.highlights.length > 0) blocks.push({ type: 'list', items: period.highlights.map((h) => `${HIGHLIGHT_TONES[h.tone].title} — ${h.label} : ${h.text}`) })
  blocks.push(table(['Ligne ou ratio', String(year), String(year - 1), 'Évolution'], period.rows.map((r) => [r.label, formatValue(r.kind, r.current), formatValue(r.kind, r.previous), formatChange(r.kind, r.change)])))
  return blocks
}

export const LIMITS =
  'Cette étude applique des règles fixes aux chiffres enregistrés dans l’application : elle ne connaît ni ton portefeuille, ni ton horizon, ni ce qui n’est pas encore publié. Elle dit ce qui paraît solide et ce qu’il faut vérifier ; ce n’est pas un conseil d’achat ou de vente.'

/** Le rapport téléchargé : mêmes blocs en Markdown et en PDF. `failed` : sources qui n'ont pas répondu. */
export function buildStudyReport(company: Pick<Company, 'symbol' | 'name'>, tags: AssignedTag[], study: CompanyStudy, today: string, failed = 0): CompanyDossier {
  const summary = summarizeStudy(study)
  const guided = tags.filter(({ tag }) => STUDY_GUIDES[tag.code])
  const { accounts } = study
  const none = (text: string) => [paragraph(text)]
  const sections: DossierSection[] = [
    {
      title: `Avis : ${OPINION_LABELS[summary.opinion]}`,
      blocks: [
        paragraph(summary.why),
        ...(failed > 0 ? [paragraph(`Attention : ${plural(failed, 'source n’a', 'sources n’ont')} pas répondu au moment de l’étude, certains indicateurs manquent.`)] : []),
        table(['Indicateurs', 'Nombre'], [['Favorables', String(summary.counts.bon)], ['À surveiller', String(summary.counts.vigilance)], ['Neutres', String(summary.counts.neutre)], ['Sans chiffre', String(summary.counts.missing)]]),
        subtitle('Type de société'),
        guided.length > 0 ? { type: 'list', items: guided.map(({ tag }) => `${tag.label} : ${STUDY_GUIDES[tag.code].essence}`) } : paragraph('Aucune étiquette : aucun guide d’étude ne s’applique.'),
        paragraph(LIMITS),
      ],
    },
    { title: 'Points forts', blocks: summary.strengths.length > 0 ? [table(['Indicateur', 'Valeur', 'Pourquoi c’est favorable'], pointRows(summary.strengths))] : none('Aucun indicateur n’est jugé favorable.') },
    { title: 'Points de vigilance', blocks: summary.watch.length > 0 ? [table(['Indicateur', 'Valeur', 'Pourquoi le surveiller'], pointRows(summary.watch))] : none('Aucun indicateur n’est à surveiller.') },
    { title: 'Conseils', blocks: summary.advice.length > 0 ? [{ type: 'list', items: summary.advice }] : none('Rien de particulier à vérifier d’après les chiffres connus.') },
    {
      title: 'Tous les indicateurs',
      blocks: [
        table(
          ['Indicateur', 'Valeur', 'Lecture', 'Détail'],
          study.readings.map((r) => {
            if (r.value === null) return [r.label, '—', 'Sans chiffre', r.missing ?? '']
            const status = statusOf(r)
            const why = unique(r.guides.flatMap((g) => (g.verdict ? [g.verdict.why] : [])))
            return [r.label, r.value, status === 'bon' ? 'Favorable' : status === 'vigilance' ? 'À surveiller' : 'Neutre', [...why, r.detail ?? ''].filter(Boolean).join(' — ')]
          }),
        ),
      ],
    },
    {
      title: 'Comptes publiés',
      blocks: accounts
        ? [
            ...accountsBlocks(`Exercice ${accounts.annual.label}${accounts.norm ? ` (${accounts.norm})` : ''}`, accounts.annual),
            ...(accounts.interim ? accountsBlocks(`Depuis : ${accounts.interim.label}`, accounts.interim, 'Une partie d’année ne se compare qu’à la même partie de l’année d’avant.') : []),
          ]
        : none('Aucun exercice annuel enregistré.'),
    },
  ]
  if (guided.length > 0) {
    sections.push({
      title: 'Repères pour ce type de société',
      blocks: guided.flatMap(({ tag }): DossierBlock[] => {
        const guide = STUDY_GUIDES[tag.code]
        return [
          subtitle(tag.label),
          paragraph('Quand s’y intéresser :'),
          { type: 'list', items: guide.buy },
          paragraph('Quand s’en méfier :'),
          { type: 'list', items: guide.sell },
          paragraph('Pièges :'),
          { type: 'list', items: guide.traps },
        ]
      }),
    })
  }
  return {
    symbol: company.symbol,
    name: company.name,
    startDate: today,
    endDate: today,
    generatedOn: today,
    label: `étude automatique du ${today}`,
    meta: [`Étude automatique du ${today}, calculée sans IA à partir des chiffres de BRVM Insights.`, `Avis : ${OPINION_LABELS[summary.opinion]}. ${summary.why}`],
    sections,
    closes: [],
    warnings: [],
  }
}

export const studyFileName = (symbol: string, today: string, extension: 'md' | 'pdf') => `etude_${symbol}_${today}.${extension}`
