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
  | { type: 'subtitle'; text: string; markdownOnly?: boolean }
  | { type: 'list'; items: string[] }
  /** pdfMaxRows : le PDF s'arrête à ce nombre de lignes et renvoie au Markdown, qui garde tout. */
  | { type: 'table'; headers: string[]; rows: string[][]; pdfMaxRows?: number }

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
  meta: string[]
  sections: DossierSection[]
  /** Cours de clôture de la période, pour la courbe du PDF. */
  closes: { date: string; close: number }[]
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
