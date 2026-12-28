import { ordinal } from './dashboardFormat'

/**
 * Tuile compacte du bandeau résumé : une valeur, son rang sur le marché, et
 * un clic qui renvoie vers l'onglet détaillé correspondant.
 */
export function BannerStat({
  label,
  value,
  rank,
  total,
  tone = 'neutral',
  title,
  onClick,
}: {
  label: string
  value: string
  rank?: number
  total?: number
  tone?: 'neutral' | 'positive' | 'warning' | 'negative'
  title?: string
  onClick?: () => void
}) {
  const valueClass =
    tone === 'positive'
      ? 'text-emerald-600 dark:text-emerald-400'
      : tone === 'negative'
        ? 'text-red-600 dark:text-red-400'
        : tone === 'warning'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-gray-900 dark:text-gray-100'

  const content = (
    <>
      <div className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${valueClass}`}>{value}</div>
      <div className="text-[11px] text-gray-500 dark:text-gray-400">
        {rank !== undefined && total !== undefined ? `${ordinal(rank)} / ${total} du marché` : '—'}
      </div>
    </>
  )

  if (!onClick) {
    return (
      <div className="rounded-md border border-dashed border-gray-200 px-3 py-1 text-right dark:border-gray-800" title={title}>
        {content}
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="rounded-md border border-gray-200 px-3 py-1 text-right hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800"
    >
      {content}
    </button>
  )
}
