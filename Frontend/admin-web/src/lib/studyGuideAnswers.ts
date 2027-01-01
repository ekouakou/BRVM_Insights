import { formatChange, formatValue } from './accountLines'
import type { AccountPeriod } from './leaderAccounts'
import type { CompanyStudy, StudyReading } from './companyStudy'
import { fmt } from './format'

type AccountPeriodRow = AccountPeriod['rows'][number]

export type GuideAnswerStatus = 'bon' | 'vigilance' | 'neutre' | 'inconnu'

export interface GuideAnswer {
  status: GuideAnswerStatus
  badge: string
  text: string
}

export interface GuideAnswers {
  recognize: Record<string, GuideAnswer>
  study: Record<string, GuideAnswer>
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, "'")

function findRow(rows: AccountPeriodRow[], ...terms: string[]): AccountPeriodRow | undefined {
  const needles = terms.map(normalize)
  return rows.find((r) => {
    const label = normalize(r.label)
    return needles.some((n) => label.includes(n))
  })
}

function findReading(readings: StudyReading[], ...ids: string[]): StudyReading | undefined {
  return readings.find((r) => ids.includes(r.id) && r.value !== null)
}

function describeRow(row: AccountPeriodRow, periodLabel: string): string {
  const value = formatValue(row.kind, row.current)
  const evol = row.change !== null ? ` (${formatChange(row.kind, row.change)} sur un an)` : ''
  return `${row.label} : ${value}${evol} — exercice ${periodLabel}.`
}

function statusFromTrend(trend: AccountPeriodRow['trend']): GuideAnswerStatus {
  if (trend === 'bon') return 'bon'
  if (trend === 'vigilance') return 'vigilance'
  return 'neutre'
}

/**
 * Construit les preuves / réponses chiffrées pour « À quoi on la reconnaît »
 * et « Les questions à se poser, dans l’ordre » à partir des comptes et
 * indicateurs déjà chargés pour la société.
 */
export function buildGuideAnswers(guideCode: string, study: CompanyStudy): GuideAnswers {
  const recognize: Record<string, GuideAnswer> = {}
  const answers: Record<string, GuideAnswer> = {}

  const annual = study.accounts?.annual ?? null
  const rows = annual?.rows ?? []
  const periodLabel = annual?.label ?? 'inconnu'
  const readings = study.readings

  const pnb = findRow(rows, 'produit net bancaire', 'pnb')
  const ca = findRow(rows, "chiffre d'affaires")
  const credits = findRow(rows, 'credits nets', 'credits a la clientele', 'creances clientele')
  const depots = findRow(rows, 'depots de la clientele', 'depots clientele')
  const bilan = findRow(rows, 'total bilan', 'total actif')
  const capitaux = findRow(rows, 'capitaux propres', 'fonds propres')
  const coutRisque = findRow(rows, 'cout du risque')
  const coeffExploit = findRow(rows, "coefficient d'exploitation")
  const creancesDouteuses = findRow(rows, 'creances en souffrance', 'creances douteuses')
  const autonomie = findRow(rows, 'autonomie financiere')
  const roe = findRow(rows, 'roe') ?? findReading(readings, 'roe')
  const payout = findReading(readings, 'taux-distribution', 'dividende')
  const rendement = findReading(readings, 'rendement')
  const liquidite = findReading(readings, 'liquidite')
  const margeExploit = findRow(rows, "marge d'exploitation", 'marge operationnelle')

  const getVal = (item: AccountPeriodRow | StudyReading | undefined) => {
    if (!item) return null
    return 'current' in item ? item.current : null
  }

  // --- BANQUE ---
  if (guideCode === 'banque') {
    recognize['Un produit net bancaire à la place du chiffre d’affaires.'] = pnb
      ? {
          status: 'bon',
          badge: 'Confirmé',
          text: describeRow(pnb, periodLabel),
        }
      : {
          status: 'inconnu',
          badge: 'Non trouvé',
          text: ca
            ? `Aucun PNB saisi ; un chiffre d’affaires est présent (${formatValue(ca.kind, ca.current)}). Vérifie les comptes dans « Fondamentaux ».`
            : 'Aucun produit net bancaire saisi dans les comptes annuels.',
        }

    const totalBilanVal = getVal(bilan)
    const creditsVal = getVal(credits)
    const depotsVal = getVal(depots)
    if (credits || depots) {
      const parts: string[] = []
      if (credits) {
        const share = totalBilanVal && creditsVal ? ` (${fmt((creditsVal / totalBilanVal) * 100, 1)} % du bilan)` : ''
        parts.push(`Crédits nets : ${formatValue(credits.kind, credits.current)}${share}`)
      }
      if (depots) {
        const share = totalBilanVal && depotsVal ? ` (${fmt((depotsVal / totalBilanVal) * 100, 1)} % du bilan)` : ''
        parts.push(`Dépôts clients : ${formatValue(depots.kind, depots.current)}${share}`)
      }
      recognize['Un actif fait de crédits, un passif fait des dépôts des clients.'] = {
        status: 'bon',
        badge: 'Confirmé',
        text: `${parts.join(' · ')} (${periodLabel}).`,
      }
    } else {
      recognize['Un actif fait de crédits, un passif fait des dépôts des clients.'] = {
        status: 'inconnu',
        badge: 'À compléter',
        text: 'Les lignes « Crédits nets à la clientèle » et « Dépôts de la clientèle » ne sont pas encore saisies dans les comptes.',
      }
    }

    const cpVal = getVal(capitaux)
    if (totalBilanVal && cpVal && cpVal > 0) {
      const levier = totalBilanVal / cpVal
      recognize['Un levier très élevé : c’est normal pour ce métier.'] = {
        status: levier >= 5 ? 'bon' : 'neutre',
        badge: levier >= 5 ? 'Confirmé' : 'À noter',
        text: `Levier Total bilan / Capitaux propres : ${fmt(levier, 1)}× (bilan ${formatValue('montant', totalBilanVal)} / fonds propres ${formatValue('montant', cpVal)}${autonomie ? `, autonomie ${formatValue(autonomie.kind, autonomie.current)}` : ''}).`,
      }
    } else if (autonomie) {
      recognize['Un levier très élevé : c’est normal pour ce métier.'] = {
        status: 'neutre',
        badge: 'Observé',
        text: describeRow(autonomie, periodLabel),
      }
    } else {
      recognize['Un levier très élevé : c’est normal pour ce métier.'] = {
        status: 'inconnu',
        badge: 'Non calculable',
        text: 'Total bilan ou capitaux propres manquants pour calculer le levier.',
      }
    }

    // Questions Banque
    answers['Le produit net bancaire progresse-t-il, et d’où vient-il : intérêts sur crédits, commissions, titres d’État ?'] = pnb
      ? {
          status: statusFromTrend(pnb.trend),
          badge: pnb.change !== null && pnb.change > 0 ? 'En hausse' : pnb.change !== null && pnb.change < 0 ? 'En baisse' : 'Stable',
          text: `${describeRow(pnb, periodLabel)} Détail (intérêts, commissions, titres) à vérifier dans le rapport annuel.`,
        }
      : {
          status: 'inconnu',
          badge: 'À vérifier',
          text: 'Produit net bancaire non saisi dans les comptes annuels.',
        }

    if (coeffExploit) {
      answers['Combien la banque dépense-t-elle pour le gagner (coefficient d’exploitation) ?'] = {
        status: statusFromTrend(coeffExploit.trend),
        badge: coeffExploit.current !== null && coeffExploit.current <= 55 ? 'Efficace' : coeffExploit.current !== null && coeffExploit.current > 65 ? 'Élevé' : 'Correct',
        text: describeRow(coeffExploit, periodLabel),
      }
    } else {
      const chargesExploit = findRow(rows, "charges generales d'exploitation", 'charges generales', 'frais generaux', "charges d'exploitation", 'frais de fonctionnement')
      const pnbVal = getVal(pnb)
      const chargesVal = getVal(chargesExploit)
      if (chargesExploit && pnbVal && pnbVal > 0 && chargesVal !== null) {
        const computed = (Math.abs(chargesVal) / pnbVal) * 100
        const status: GuideAnswerStatus = computed <= 55 ? 'bon' : computed > 65 ? 'vigilance' : 'neutre'
        const badge = computed <= 55 ? 'Efficace (calculé)' : computed > 65 ? 'Élevé (calculé)' : 'Correct (calculé)'
        answers['Combien la banque dépense-t-elle pour le gagner (coefficient d’exploitation) ?'] = {
          status,
          badge,
          text: `${fmt(computed, 1)} % calculé à partir de ${chargesExploit.label} (${formatValue(chargesExploit.kind, chargesVal)}) ÷ PNB (${formatValue('montant', pnbVal)}) — exercice ${periodLabel}.`,
        }
      } else {
        answers['Combien la banque dépense-t-elle pour le gagner (coefficient d’exploitation) ?'] = {
          status: 'inconnu',
          badge: 'À vérifier',
          text: 'Coefficient d’exploitation et charges générales d’exploitation non saisis. Formule : Charges générales ÷ PNB × 100 (sous 55 % = banque efficace).',
        }
      }
    }

    if (coutRisque) {
      const pnbVal = getVal(pnb)
      const cdrVal = getVal(coutRisque)
      const partPnb = pnbVal && pnbVal > 0 && cdrVal !== null ? ` (${fmt((Math.abs(cdrVal) / pnbVal) * 100, 1)} % du PNB)` : ''
      answers['Quelle part part en provisions pour crédits douteux, et cette part monte-t-elle ?'] = {
        status: statusFromTrend(coutRisque.trend),
        badge: coutRisque.trend === 'vigilance' ? 'À surveiller' : coutRisque.trend === 'bon' ? 'Favorable' : 'Observé',
        text: `${describeRow(coutRisque, periodLabel)}${partPnb}${creancesDouteuses ? ` Créances en souffrance : ${formatValue(creancesDouteuses.kind, creancesDouteuses.current)}.` : ''}`,
      }
    } else if (creancesDouteuses) {
      answers['Quelle part part en provisions pour crédits douteux, et cette part monte-t-elle ?'] = {
        status: statusFromTrend(creancesDouteuses.trend),
        badge: 'Partiel',
        text: describeRow(creancesDouteuses, periodLabel),
      }
    } else {
      answers['Quelle part part en provisions pour crédits douteux, et cette part monte-t-elle ?'] = {
        status: 'inconnu',
        badge: 'À vérifier',
        text: 'Coût du risque et créances douteuses non saisis dans les comptes annuels.',
      }
    }

    answers['Les crédits sont-ils concentrés sur quelques gros clients, un secteur, ou l’État ?'] = {
      status: 'inconnu',
      badge: 'Hors données',
      text: 'Cette répartition n’est pas extraite automatiquement : à vérifier dans les notes annexes du rapport annuel.',
    }

    answers['La banque a-t-elle assez de fonds propres au regard des exigences du régulateur ?'] = capitaux
      ? {
          status: statusFromTrend(capitaux.trend),
          badge: capitaux.trend === 'bon' ? 'En hausse' : 'À vérifier',
          text: `${describeRow(capitaux, periodLabel)}${autonomie ? ` Autonomie financière : ${formatValue(autonomie.kind, autonomie.current)}.` : ''} Ratio de solvabilité exact (BCEAO) à confirmer dans le rapport.`,
        }
      : {
          status: 'inconnu',
          badge: 'À vérifier',
          text: 'Capitaux propres et ratio de solvabilité BCEAO à vérifier dans le rapport annuel.',
        }

    answers['Les dépôts sont-ils stables et bon marché ?'] = depots
      ? {
          status: statusFromTrend(depots.trend),
          badge: depots.change !== null && depots.change > 0 ? 'En hausse' : depots.change !== null && depots.change < 0 ? 'En baisse' : 'Observé',
          text: `${describeRow(depots, periodLabel)}${creditsVal && depotsVal && depotsVal > 0 ? ` Ratio crédits / dépôts : ${fmt((creditsVal / depotsVal) * 100, 1)} %.` : ''}`,
        }
      : {
          status: 'inconnu',
          badge: 'À vérifier',
          text: 'Dépôts de la clientèle non saisis dans les comptes annuels.',
        }
  }

  // --- FILIALE D'UN GRAND GROUPE ---
  if (guideCode === 'filiale_groupe') {
    if (liquidite) {
      recognize['Un flottant réduit.'] = {
        status: liquidite.guides.some((g) => g.verdict?.status === 'vigilance') ? 'vigilance' : 'neutre',
        badge: 'Indicateur marché',
        text: `Liquidité constatée : ${liquidite.value}${liquidite.detail ? ` (${liquidite.detail})` : ''}. Vérifie le % de flottant dans l’onglet Actionnariat.`,
      }
    }

    if (margeExploit) {
      answers['Combien la filiale lui verse-t-elle en redevances et frais d’assistance, et cette part augmente-t-elle ?'] = {
        status: statusFromTrend(margeExploit.trend),
        badge: 'Partiel',
        text: `Montant des redevances non extrait automatiquement. Marge opérationnelle après frais : ${describeRow(margeExploit, periodLabel)}`,
      }
    }

    if (payout || rendement) {
      const parts: string[] = []
      if (payout) parts.push(`Taux de distribution : ${payout.value}`)
      if (rendement) parts.push(`Rendement actuel : ${rendement.value}`)
      answers['Quelle est la politique de dividende voulue par le groupe ?'] = {
        status: 'neutre',
        badge: 'Observé',
        text: `${parts.join(' · ')}. Vérifie la régularité sur plusieurs années dans « Opérations sur titres ».`,
      }
    }

    // Référence rapide ROE si utile dans un autre guide
    if (roe && 'value' in roe && roe.value && !answers['Quelle est la politique de dividende voulue par le groupe ?']) {
      answers['Quelle est la politique de dividende voulue par le groupe ?'] = {
        status: 'neutre',
        badge: 'Observé',
        text: `ROE actuel : ${roe.value}.`,
      }
    }
  }

  return { recognize, study: answers }
}
