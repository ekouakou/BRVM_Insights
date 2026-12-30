/**
 * Dossier d'une entreprise : tout ce que le tableau de bord sait d'elle sur
 * une période, rassemblé en un document. Le dossier est un modèle neutre
 * (titres, paragraphes, listes, tableaux) ; companyDossierToMarkdown() et
 * companyDossierPdf.ts le rendent chacun dans leur format, à partir des
 * mêmes données.
 */
export type DossierBlock =
  /** markdownOnly : trop long pour le PDF, présent seulement dans le Markdown. */
  | { type: 'paragraph'; text: string; markdownOnly?: boolean }
  /** newPage : dans le PDF, commence en haut d'une page (une séance par page dans l'export des classements). */
  | { type: 'subtitle'; text: string; markdownOnly?: boolean; newPage?: boolean }
  | { type: 'list'; items: string[] }
  /** pdfMaxRows : le PDF s'arrête à ce nombre de lignes et renvoie au Markdown, qui garde tout. */
  /** dense : lignes serrées dans le PDF, pour tenir toute la cote sur une page. */
  | { type: 'table'; headers: string[]; rows: string[][]; pdfMaxRows?: number; dense?: boolean }
  /** Barres empilées, dessinées dans le PDF seulement : le tableau qui suit doit porter les mêmes chiffres. */
  | { type: 'bars'; title: string; series: { name: string; fill: [number, number, number]; ink: [number, number, number] }[]; bars: { label: string; values: number[] }[] }

export interface DossierSection {
  title: string
  blocks: DossierBlock[]
}

export interface CompanyDossier {
  symbol: string
  name: string
  startDate: string
  endDate: string
  generatedOn: string
  /** Nature du document quand ce n'est pas un dossier sur une période, ex. « étude automatique du 2026-12-30 ». */
  label?: string
  meta: string[]
  sections: DossierSection[]
  /** Cours de clôture de la période, pour la courbe du PDF. */
  closes: { date: string; close: number }[]
  /** Titre de cette courbe, quand ce n'est pas un cours en FCFA (indice). */
  closesTitle?: string
  /** PDF en paysage : tableaux de plus de dix colonnes. */
  landscape?: boolean
  /** Données qui n'ont pas pu être chargées : dites dans le document plutôt que passées sous silence. */
  warnings: string[]
}

export type Value = number | string | null | undefined

export const numberOrNull = (v: Value): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'string' ? Number(v) : v
  return Number.isFinite(n) ? n : null
}

/** Nombre au format français, espaces ordinaires : les espaces fines cassent les tableaux une fois collés ailleurs. */
export function num(v: Value, digits = 2): string {
  const n = numberOrNull(v)
  if (n === null) return '—'
  return n.toLocaleString('fr-FR', { maximumFractionDigits: digits }).replace(/[\u202F\u00A0\u2009\u2007]/g, ' ')
}

export const pctText = (v: Value, digits = 2): string => {
  const n = numberOrNull(v)
  return n === null ? '—' : `${n > 0 ? '+' : ''}${num(n, digits)} %`
}

export const percent = (v: Value, digits = 2): string => (numberOrNull(v) === null ? '—' : `${num(v, digits)} %`)
export const fcfa = (v: Value, digits = 0): string => (numberOrNull(v) === null ? '—' : `${num(v, digits)} FCFA`)
export const text = (v: string | null | undefined): string => (v && v.trim() !== '' ? v.trim() : '—')
export const dateOnly = (v: string | null | undefined): string => (v ? v.slice(0, 10) : '—')

export const table = (headers: string[], rows: string[][], pdfMaxRows?: number): DossierBlock => ({ type: 'table', headers, rows, ...(pdfMaxRows ? { pdfMaxRows } : {}) })
export const subtitle = (value: string): DossierBlock => ({ type: 'subtitle', text: value })
export const paragraph = (value: string): DossierBlock => ({ type: 'paragraph', text: value })
export const keyValues = (pairs: [string, string][]): DossierBlock => table(['Indicateur', 'Valeur'], pairs.filter(([, v]) => v !== '—'))

/** Le prompt en blocs du document. Les numéros des étapes sont gardés : le texte y renvoie. */
export function promptBlocks(prompt: string): DossierBlock[] {
  const blocks: DossierBlock[] = []
  let items: string[] = []
  const flush = (): void => {
    if (items.length > 0) blocks.push({ type: 'list', items })
    items = []
  }
  for (const line of prompt.split('\n')) {
    const heading = /^#\s+(.*)$/.exec(line)
    const item = /^(\s*)(?:-\s+|(\d+\.\s+))(.*)$/.exec(line)
    if (item) items.push(`${item[1] ? '– ' : ''}${item[2] ?? ''}${item[3]}`)
    else {
      flush()
      if (heading) blocks.push(subtitle(heading[1]))
      else if (line.trim() !== '') blocks.push(paragraph(line.trim()))
    }
  }
  flush()
  return blocks
}
