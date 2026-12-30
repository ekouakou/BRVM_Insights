/**
 * Bulletin « reconstitué » pour un jour où la BRVM n'a pas mis son Bulletin
 * Officiel de la Cote (BOC) à disposition : données depuis
 * api_bulletin_generate.php (voir class/BulletinGeneratorService.php côté
 * serveur), rendu en PDF avec le même moteur que le dossier d'entreprise
 * (companyDossierPdf.ts) — aucune donnée n'est persistée, tout se fait à la
 * demande.
 */
import { callApi } from './apiClient'
import { companyDossierToPdf } from './companyDossierPdf'
import { fcfa, keyValues, num, pctText, percent, table, text } from './dossierModel'
import type { CompanyDossier, DossierBlock } from './dossierModel'
import { triggerBlobDownload } from './download'
import { todayIso } from './format'

export interface GeneratedBulletinIndex {
  code: string
  name: string
  close_value: number
  variation_percent: number | null
}

export interface GeneratedBulletinRow {
  sector: string
  symbol: string
  name: string
  previous_close: number
  open: number
  close: number
  variation_percent: number | null
  volume: number
  turnover: number
  per: number | null
  yield_net_percent: number | null
}

export interface GeneratedBulletinSummary {
  capitalization: number
  volume: number
  turnover: number
  count: number
  gains: number
  losses: number
  flat: number
}

export interface GeneratedBulletinData {
  date: string
  already_official: boolean
  official_title: string | null
  indices: GeneratedBulletinIndex[]
  summary: GeneratedBulletinSummary
  top_gains: GeneratedBulletinRow[]
  top_losses: GeneratedBulletinRow[]
  rows: GeneratedBulletinRow[]
  unavailable_sections: string[]
}

export function loadGeneratedBulletin(date: string): Promise<GeneratedBulletinData> {
  return callApi<GeneratedBulletinData>('api_bulletin_generate.php', 'build', { date })
}

const longDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** Lignes serrées : la table par valeur doit tenir toute la cote sur une page, comme dans le BOC officiel. */
const denseTable = (headers: string[], rows: string[][]): DossierBlock => ({ type: 'table', headers, rows, dense: true })

const moversTable = (rows: GeneratedBulletinRow[]): DossierBlock =>
  table(
    ['Symbole', 'Titre', 'Clôture', 'Variation jour'],
    rows.map((r) => [r.symbol, r.name, fcfa(r.close, 0), pctText(r.variation_percent)]),
  )

export function buildGeneratedBulletinDossier(data: GeneratedBulletinData): CompanyDossier {
  const meta = [
    "Document reconstitué par BRVM Insights à partir des cotations internes de cette séance — ce n'est PAS un Bulletin Officiel de la Cote (BOC) publié par la BRVM.",
    'PER et rendement net sont estimés à partir du dernier bulletin officiel connu de chaque valeur (bénéfice par action et dividende net supposés inchangés depuis).',
  ]
  if (data.already_official) {
    meta.push(`Un bulletin officiel existe déjà en base pour cette date (${text(data.official_title)}) : cette reconstitution reste indépendante, à comparer avec prudence.`)
  }

  return {
    symbol: 'BULLETIN RECONSTITUÉ',
    name: `Séance du ${longDate(data.date)} — document non officiel, généré depuis les cotations internes`,
    startDate: data.date,
    endDate: data.date,
    generatedOn: todayIso(),
    meta,
    closes: [],
    warnings: [],
    landscape: true,
    sections: [
      {
        title: 'Indices',
        blocks: [
          table(
            ['Indice', 'Clôture', 'Variation jour'],
            data.indices.map((i) => [i.name, num(i.close_value, 2), pctText(i.variation_percent)]),
          ),
        ],
      },
      {
        title: 'Résumé du marché (actions)',
        blocks: [
          keyValues([
            ['Capitalisation', fcfa(data.summary.capitalization, 0)],
            ['Volume échangé', num(data.summary.volume, 0)],
            ['Valeur échangée', fcfa(data.summary.turnover, 0)],
            ['Nombre de valeurs cotées', num(data.summary.count, 0)],
            ['Hausses', num(data.summary.gains, 0)],
            ['Baisses', num(data.summary.losses, 0)],
            ['Stables', num(data.summary.flat, 0)],
          ]),
        ],
      },
      { title: 'Plus fortes hausses', blocks: [moversTable(data.top_gains)] },
      { title: 'Plus fortes baisses', blocks: [moversTable(data.top_losses)] },
      {
        title: 'Tableau par valeur',
        blocks: [
          denseTable(
            ['Secteur', 'Symbole', 'Titre', 'Cours préc.', 'Ouverture', 'Clôture', 'Var. jour', 'Volume', 'Valeur échangée', 'PER', 'Rdt net'],
            data.rows.map((r) => [
              r.sector,
              r.symbol,
              r.name,
              fcfa(r.previous_close, 0),
              fcfa(r.open, 0),
              fcfa(r.close, 0),
              pctText(r.variation_percent),
              num(r.volume, 0),
              fcfa(r.turnover, 0),
              num(r.per, 2),
              percent(r.yield_net_percent, 2),
            ]),
          ),
        ],
      },
      {
        title: 'Sections non disponibles dans cette reconstitution',
        blocks: [{ type: 'list', items: data.unavailable_sections }],
      },
    ],
  }
}

export async function downloadGeneratedBulletinPdf(data: GeneratedBulletinData): Promise<void> {
  const blob = await companyDossierToPdf(buildGeneratedBulletinDossier(data))
  triggerBlobDownload(`bulletin-reconstitue-${data.date}.pdf`, blob)
}
