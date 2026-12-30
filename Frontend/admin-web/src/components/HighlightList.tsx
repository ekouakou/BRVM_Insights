import { HIGHLIGHT_TONES as TONES, type Highlight } from '../lib/accountRatios'

/** Points à retenir des comptes, rangés par nature. Commun au tableau de bord et aux leaders par secteur. */
export function HighlightList({ items, className }: { items: Highlight[]; className: string }) {
  const groups = (['vigilance', 'bon', 'info'] as const).map((tone) => ({ tone, items: items.filter((item) => item.tone === tone) })).filter((g) => g.items.length > 0)
  return (
    <div className={className}>
      {groups.map((group) => (
        <section key={group.tone}>
          <h4 className={`mb-1.5 text-sm font-semibold ${TONES[group.tone].className}`}>{TONES[group.tone].title}</h4>
          <ul className="flex flex-col gap-1.5 text-sm">
            {group.items.map((item) => (
              <li key={item.text} className="flex gap-2">
                <span aria-hidden className={`w-3 shrink-0 text-center text-xs leading-5 ${TONES[group.tone].className}`}>
                  {TONES[group.tone].mark}
                </span>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
