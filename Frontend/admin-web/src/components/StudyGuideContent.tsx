import { Link } from 'react-router-dom'
import type { StudyGuide } from '../lib/companyGuides'

function Bullets({ title, items, tone = '' }: { title: string; items: string[]; tone?: string }) {
  return (
    <div className={tone}>
      <p className="text-sm font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

/** Un guide d'étude. `withIndicators` à false quand les indicateurs sont déjà affichés avec leurs chiffres. */
export function StudyGuideContent({ guide, withIndicators = true }: { guide: StudyGuide; withIndicators?: boolean }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-800 dark:text-gray-200">{guide.essence}</p>
      <Bullets title="À quoi on la reconnaît" items={guide.recognize} />
      <div>
        <p className="text-sm font-medium">Les questions à se poser, dans l’ordre</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
          {guide.study.map((item) => (
            <li key={item}>{item}</li>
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
