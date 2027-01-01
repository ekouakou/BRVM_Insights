import { useState } from 'react'
import { Link } from 'react-router-dom'
import { STUDY_GUIDES } from '../../lib/companyGuides'
import { studyCounts, type CompanyStudy, type StudyReading, type StudyStatus } from '../../lib/companyStudy'
import { buildGuideAnswers } from '../../lib/studyGuideAnswers'
import type { Company } from '../../lib/types'
import { errorMessage } from '../../lib/toast'
import { TagBadge } from '../CompanyTags'
import { PeriodAccounts } from '../PeriodAccounts'
import { QueryState } from '../QueryState'
import { ReportContent } from '../ReportContent'
import { StudyGuideContent } from '../StudyGuideContent'
import { Card, ErrorState, InfoPanel, LoadingState, Modal } from '../ui'
import { TABS } from './dashboardTabs'
import type { useCompanyStudy } from './hooks/useCompanyStudy'

type StudyData = ReturnType<typeof useCompanyStudy>

const STATUS: Record<StudyStatus, { label: string; mark: string; className: string }> = {
  vigilance: { label: 'À surveiller', mark: '!', className: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300' },
  bon: { label: 'Favorable', mark: '✓', className: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  neutre: { label: 'Neutre', mark: '=', className: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
}
const linkClass = 'font-medium text-signal underline-offset-2 hover:underline'

function tabLink(symbol: string, reading: Pick<StudyReading, 'tab' | 'vue'>) {
  return `/company?symbol=${symbol}&tab=${reading.tab}${reading.vue ? `&vue=${reading.vue}` : ''}`
}

function Indicator({ reading, symbol }: { reading: StudyReading; symbol: string }) {
  // Deux guides qui concluent la même chose ne la disent qu'une fois.
  const verdicts = new Map<string, { status: StudyStatus; why: string; tags: string[] }>()
  for (const { verdict, tag } of reading.guides) {
    if (!verdict) continue
    const known = verdicts.get(verdict.why)
    if (known) known.tags.push(tag)
    else verdicts.set(verdict.why, { ...verdict, tags: [tag] })
  }
  const verdictList = [...verdicts.values()]
  const primaryStatus: StudyStatus = verdictList.some((v) => v.status === 'vigilance')
    ? 'vigilance'
    : verdictList.some((v) => v.status === 'bon')
      ? 'bon'
      : 'neutre'

  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface-2/40 p-3 text-sm transition-colors hover:border-gray-300 dark:hover:border-gray-700">
      <div className="flex items-start justify-between gap-2">
        <Link to={`/dictionnaire#${reading.id}`} className="min-w-0 text-xs font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline" title="Voir la définition dans le dictionnaire">
          {reading.label}
        </Link>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${STATUS[primaryStatus].className}`}>
          <span aria-hidden>{STATUS[primaryStatus].mark} </span>
          {STATUS[primaryStatus].label}
        </span>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <p className="text-base font-semibold tabular-nums text-ink">{reading.value}</p>
        {reading.detail && <p className="text-[11px] text-ink-3">{reading.detail}</p>}
      </div>

      {verdictList.length > 0 && (
        <div className="flex flex-col gap-1 text-xs text-ink-2">
          {verdictList.map((v) => (
            <p key={v.why} className="leading-snug">
              {v.why}
              {verdictList.length > 1 && <span className="text-ink-3"> ({v.tags.join(', ')})</span>}
            </p>
          ))}
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
        {reading.guides.length > 0 ? (
          <details className="w-full">
            <summary className="cursor-pointer select-none text-ink-3 hover:text-ink">
              Conseil{reading.guides.length > 1 ? 's' : ''} ({reading.guides.map((g) => g.tag).join(', ')})
            </summary>
            <div className="mt-1.5 flex flex-col gap-1 border-t border-line pt-1.5 text-xs text-ink-2">
              {reading.guides.map((g) => (
                <p key={g.code} className="leading-snug">
                  <span className="font-medium text-ink">{g.tag} : </span>
                  {g.hint}
                </p>
              ))}
            </div>
          </details>
        ) : (
          <span />
        )}
        {reading.tab !== 'etude' && (
          <Link to={tabLink(symbol, reading)} className={`ml-auto shrink-0 ${linkClass}`}>
            {TABS.find((t) => t.id === reading.tab)!.label} →
          </Link>
        )}
      </div>
    </li>
  )
}

function Indicators({ study, symbol, loading }: { study: CompanyStudy; symbol: string; loading: boolean }) {
  const [filter, setFilter] = useState<'all' | StudyStatus>('all')
  const known = study.readings.filter((r) => r.value !== null)
  const missing = study.readings.filter((r) => r.value === null)
  const statusOf = (r: StudyReading): StudyStatus => (r.guides.some((g) => g.verdict?.status === 'vigilance') ? 'vigilance' : r.guides.some((g) => g.verdict?.status === 'bon') ? 'bon' : 'neutre')
  const counts = studyCounts(study.readings)
  const choices = [
    { id: 'all' as const, label: 'Tous', count: known.length },
    { id: 'vigilance' as const, label: 'À surveiller', count: counts.vigilance },
    { id: 'bon' as const, label: 'Favorables', count: counts.bon },
    { id: 'neutre' as const, label: 'Neutres', count: counts.neutre },
  ]
  const shown = known.filter((r) => filter === 'all' || statusOf(r) === filter)
  return (
    <Card title="Les indicateurs qui comptent pour cette société">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer les indicateurs">
        {choices.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter === c.id}
            onClick={() => setFilter(c.id)}
            className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${filter === c.id ? 'border-gray-900 bg-gray-900 font-semibold text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900' : 'border-line text-ink-2 hover:bg-surface-2'}`}
          >
            {c.label} ({c.count})
          </button>
        ))}
      </div>
      {loading && <div className="mt-3"><LoadingState label="Des chiffres arrivent encore…" /></div>}
      {shown.length === 0 && !loading && <p className="mt-3 text-sm text-ink-2">Aucun indicateur dans cette catégorie.</p>}
      <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => (
          <Indicator key={r.id} reading={r} symbol={symbol} />
        ))}
      </ul>
      {!loading && missing.length > 0 && (
        <details className="mt-3 border-t border-line pt-2.5">
          <summary className="cursor-pointer text-xs font-medium text-ink-2 hover:text-ink">
            À vérifier toi-même ({missing.length}) : pas de chiffre dans l’application
          </summary>
          <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
            {missing.map((r) => (
              <li key={r.id} className="rounded-md border border-line bg-surface-2/30 px-2.5 py-2">
                <Link to={`/dictionnaire#${r.id}`} className="font-medium underline-offset-2 hover:underline">
                  {r.label}
                </Link>{' '}
                : <span className="text-ink-2">{r.missing}.</span>{' '}
                {r.tab !== 'etude' && (
                  <Link to={tabLink(symbol, r)} className={linkClass}>
                    {TABS.find((t) => t.id === r.tab)!.label} →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  )
}

/** Première partie de l'onglet « Étude » : les guides de la société, remplis avec ses propres chiffres. */
export function StudyGuidePanel({ company, data }: { company: Company; data: StudyData }) {
  const { tags, tagsLoading, tagsError, study, accountsQuery, loading, failed, retry } = data
  const [reportId, setReportId] = useState<number | null>(null)
  const guided = tags.filter(({ tag }) => STUDY_GUIDES[tag.code])
  const { accounts } = study
  const accountsLink = `/company?symbol=${company.symbol}&tab=fondamentaux`

  return (
    <>
      <Card title={`Comment étudier ${company.symbol}`}>
        {tagsLoading && <LoadingState />}
        {tagsError && <ErrorState message={errorMessage(tagsError)} />}
        {!tagsLoading && !tagsError && guided.length === 0 && (
          <p className="text-sm text-ink-2">
            Cette société n’a pas encore d’étiquette, donc pas de guide. Ajoute-en une avec le bouton « Étiqueter », sous son nom en haut de la page :
            cyclique, banque, valeur de rendement… Tous les guides sont dans{' '}
            <Link to="/guides" className={linkClass}>
              Guides d’étude
            </Link>
            .
          </p>
        )}
        <ul className="flex flex-col gap-3">
          {guided.map(({ tag, link }) => (
            <li key={tag.id} className="text-sm">
              <TagBadge tag={tag} note={link.note} />
              <p className="mt-1">{STUDY_GUIDES[tag.code].essence}</p>
              {link.note && <p className="mt-0.5 text-xs text-ink-3">Pourquoi cette étiquette : {link.note}</p>}
            </li>
          ))}
        </ul>
      </Card>

      <InfoPanel>
        <p>
          Chaque société a ses étiquettes, et chaque étiquette a son guide d’étude. Cet écran remplit ces guides avec les chiffres de la société : comptes de
          l’onglet « Fondamentaux », bulletin officiel, cours, carnet d’ordres et matières premières.
        </p>
        <p>
          <strong>À surveiller, favorable ou neutre</strong> : le même chiffre ne se lit pas partout pareil. Un PER bas est une bonne nouvelle pour une valeur
          de rendement, et souvent un signal de prudence pour une cyclique. Quand deux guides ne concluent pas pareil, les deux lectures sont affichées.
        </p>
        <p>
          Les repères utilisés sont ceux des guides et de l’analyse financière courante. C’est une aide à l’étude, pas un conseil d’achat ou de vente.
        </p>
      </InfoPanel>

      {failed > 0 && (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {failed === 1 ? 'Une source n’a' : `${failed} sources n’ont`} pas répondu : certains indicateurs manquent.{' '}
          <button type="button" onClick={retry} className="font-medium underline">
            Réessayer
          </button>
        </p>
      )}

      {guided.length > 0 && <Indicators key={company.company_id} study={study} symbol={company.symbol} loading={loading} />}

      <Card title="Les comptes publiés">
        <QueryState query={accountsQuery} title="Comptes" />
        {accountsQuery.data !== undefined && !accounts && (
          <p className="text-sm text-ink-2">
            Aucun exercice annuel enregistré.{' '}
            <Link to={accountsLink} className={linkClass}>
              Ajouter des comptes dans « Fondamentaux »
            </Link>
          </p>
        )}
        {accounts && (
          <div className="flex flex-col gap-3">
            {accounts.outdated && (
              <p className="rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                Le dernier exercice connu est celui de {accounts.annual.label} : ces chiffres ne disent peut-être plus rien de la société aujourd’hui.
              </p>
            )}
            <div className="grid gap-3 xl:grid-cols-2">
              <PeriodAccounts title={`Exercice ${accounts.annual.label}${accounts.norm ? ` (${accounts.norm})` : ''}`} period={accounts.annual} onOpen={setReportId} />
              {accounts.interim && (
                <PeriodAccounts title={`Depuis : ${accounts.interim.label}`} period={accounts.interim} onOpen={setReportId} note="Une partie d’année ne se compare qu’à la même partie de l’année d’avant." />
              )}
            </div>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <Link to={accountsLink} className={linkClass}>
                Tous les ratios et la valorisation →
              </Link>
              <Link to={`${accountsLink}&vue=comparaison`} className={linkClass}>
                Comparer les {accounts.years.length} exercices connus →
              </Link>
              <Link to={`${accountsLink}&vue=etats`} className={linkClass}>
                États détaillés →
              </Link>
            </p>
          </div>
        )}
      </Card>

      {guided.length > 0 && (
        <Card title="Les questions à se poser">
          <p className="mb-3 text-sm text-ink-2">Quand s’y intéresser, quand s’en méfier, et les pièges de ce type de société. Note tes réponses dans « Analyse qualitative », plus bas.</p>
          <div className="divide-y divide-line">
            {guided.map(({ tag }, index) => (
              <details key={tag.id} open={index === 0} className="py-3">
                <summary className="cursor-pointer text-sm font-semibold">{tag.label}</summary>
                <div className="mt-3">
                  <StudyGuideContent guide={STUDY_GUIDES[tag.code]} withIndicators={false} answers={buildGuideAnswers(tag.code, study)} />
                </div>
              </details>
            ))}
          </div>
        </Card>
      )}

      {reportId !== null && (
        <Modal title="Rapport" onClose={() => setReportId(null)}>
          <ReportContent reportId={reportId} />
        </Modal>
      )}
    </>
  )
}
