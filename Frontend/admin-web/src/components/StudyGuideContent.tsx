import { Link } from 'react-router-dom'
import type { StudyGuide } from '../lib/companyGuides'
import type { GuideAnswer, GuideAnswers, GuideAnswerStatus } from '../lib/studyGuideAnswers'

const ANSWER_STYLE: Record<GuideAnswerStatus, string> = {
  bon: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  vigilance: 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-300',
  neutre: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  inconnu: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
}

function AnswerLine({ answer }: { answer: GuideAnswer }) {
  return (
    <p className="mt-1 flex flex-wrap items-baseline gap-1.5 text-xs text-gray-600 dark:text-gray-400">
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${ANSWER_STYLE[answer.status]}`}>
        {answer.badge}
      </span>
      <span>{answer.text}</span>
    </p>
  )
}

function Bullets({ title, items, tone = '', answers }: { title: string; items: string[]; tone?: string; answers?: Record<string, GuideAnswer> }) {
  return (
    <div className={tone}>
      <p className="text-sm font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1.5 pl-5 text-sm text-gray-700 dark:text-gray-300">
        {items.map((item) => (
          <li key={item}>
            <span>{item}</span>
            {answers?.[item] && <AnswerLine answer={answers[item]} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Un guide d'étude. `withIndicators` à false quand les indicateurs sont déjà affichés avec leurs chiffres. */
export function StudyGuideContent({
  guide,
  withIndicators = true,
  answers,
}: {
  guide: StudyGuide
  withIndicators?: boolean
  answers?: GuideAnswers
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-800 dark:text-gray-200">{guide.essence}</p>
      <Bullets title="À quoi on la reconnaît" items={guide.recognize} answers={answers?.recognize} />
      <div>
        <p className="text-sm font-medium">Les questions à se poser, dans l’ordre</p>
        <ol className="mt-1 list-decimal space-y-2 pl-5 text-sm text-gray-700 dark:text-gray-300">
          {guide.study.map((item) => (
            <li key={item}>
              <span>{item}</span>
              {answers?.study[item] && <AnswerLine answer={answers.study[item]} />}
            </li>
          ))}
        </ol>
      </div>
      {withIndicators && (
        <div>
          <p className="text-sm font-medium">Les indicateurs qui comptent</p>
          <ul className="mt-1 space-y-1 text-sm text-gray-700 dark:text-gray-300">
            {guide.indicators.map((indicator) => (
              <li key={indicator.label}>
                {indicator.glossaryId ? (
                  <Link to={`/dictionnaire#${indicator.glossaryId}`} className="font-medium text-signal underline-offset-2 hover:underline">
                    {indicator.label}
                  </Link>
                ) : (
                  <span className="font-medium">{indicator.label}</span>
                )}{' '}
                — {indicator.hint}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Bullets title="Quand s’y intéresser" items={guide.buy} />
        <Bullets title="Quand s’en méfier ou alléger" items={guide.sell} />
      </div>
      <div className="rounded-md bg-amber-50 px-3 py-2 dark:bg-amber-950/40">
        <Bullets title="Les pièges" items={guide.traps} />
      </div>
      <p className="text-sm text-gray-700 dark:text-gray-300">
        <span className="font-medium">Sur notre marché : </span>
        {guide.brvm}
      </p>
    </div>
  )
}
