import { ADVICE, adviceReason, adviceTrack, targetLabel, type AdviceTest, type SeasonCompany } from '../lib/priceSeasonality'

export function AdviceBadge({ action }: { action: keyof typeof ADVICE }) {
  return <span className={`inline-block rounded-md px-2.5 py-0.5 text-sm font-semibold ${ADVICE[action].className}`}>{ADVICE[action].label}</span>
}

/** Le conseil du mois qui vient pour une société : la décision, pourquoi, et ce qu'elle a valu dans le passé. */
export function SeasonAdviceBox({ company, test, target }: { company: SeasonCompany; test: AdviceTest; target: { year: number; month: number } }) {
  const advice = company.advice
  const action = advice?.action ?? 'attendre'
  const track = adviceTrack(action, test)
  return (
    <section aria-label="Conseil du mois" className="rounded-lg border-2 border-line p-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-semibold">Pour {targetLabel(target)} :</p>
        <AdviceBadge action={action} />
      </div>
      <p className="mt-2 text-sm">{adviceReason(advice, company.symbol)}</p>
      {action === 'acheter' && <p className="mt-1 text-sm">Moment favorable pour acheter ou renforcer, d’après l’historique du mois.</p>}
      {action === 'vendre' && <p className="mt-1 text-sm">Si tu détiens le titre, moment favorable pour alléger ; sinon, mieux vaut attendre la fin du mois pour acheter.</p>}
      {action === 'attendre' && <p className="mt-1 text-sm">Aucun avantage de calendrier : décide sur d’autres critères (comptes, valorisation, dividende).</p>}
      {track && <p className="mt-2 text-xs text-ink-2">{track} Ce taux vient de deux années de test seulement ; un mois peut faire exception.</p>}
      <p className="mt-1 text-xs text-ink-3">Conseil tiré du seul calendrier des cours passés, pas un conseil d’un conseiller agréé.</p>
    </section>
  )
}
