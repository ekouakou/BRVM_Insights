import type { CompanySignal } from '../../lib/types'

/** Ce que veut dire chaque libellé du badge de signal technique. */
const SIGNAL_MEANINGS: Record<number, string> = {
  2: "La plupart des indicateurs techniques pointent dans le même sens haussier.",
  1: "Les indicateurs techniques penchent plutôt du côté d'une hausse, sans unanimité.",
  0: "Les indicateurs techniques se contredisent ou restent neutres : aucune direction dominante.",
  [-1]: "Les indicateurs techniques penchent plutôt du côté d'une baisse, sans unanimité.",
  [-2]: "La plupart des indicateurs techniques pointent dans le même sens baissier.",
}

/**
 * Infobulle du badge de signal : explique CE QUE le badge mesure, d'où il
 * vient (moyenne des indicateurs techniques, ramenée sur une échelle de -2
 * à +2), le détail indicateur par indicateur, et surtout ce qu'il n'est
 * pas — un conseil d'achat ou de vente.
 */
export function SignalExplanation({ signal }: { signal: CompanySignal }) {
  const meaning = signal.score !== null ? SIGNAL_MEANINGS[signal.score] : null
  const details = Object.entries(signal.details ?? {})

  return (
    <div className="flex flex-col gap-2 text-sm">
      <div>
        <span className="text-base font-semibold">{signal.label}</span>
        {signal.score !== null && (
          <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">score {signal.score} sur une échelle de −2 à +2</span>
        )}
        {signal.signal_date && (
          <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Calculé à la séance du <strong className="tabular-nums">{signal.signal_date.split('-').reverse().join('/')}</strong>
            {signal.label_start && signal.signal_date_start && (
              <>
                {' '}· au début de la période ({signal.signal_date_start.split('-').reverse().join('/')}) :{' '}
                <strong>{signal.label_start}</strong>
                {signal.score_change !== null && signal.score_change !== undefined && (
                  <span className="ml-1 tabular-nums">
                    ({signal.score_change > 0 ? `+${signal.score_change}` : signal.score_change} pt)
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {meaning && <p className="text-gray-700 dark:text-gray-300">{meaning}</p>}

      <p className="text-gray-700 dark:text-gray-300">
        <strong>D'où vient ce badge.</strong> L'application calcule plusieurs indicateurs techniques à partir de
        l'historique des cours (moyennes mobiles, RSI, MACD, bandes de Bollinger…). Chacun vote : +1 s'il est
        haussier, −1 s'il est baissier, 0 s'il est neutre. La moyenne de ces votes est ramenée sur une échelle de
        −2 à +2, ce qui donne les cinq libellés : Vente forte, Vente, Neutre, Achat, Achat fort.
        {signal.indicators_used > 0 && ` Ici, ${signal.indicators_used} indicateur${signal.indicators_used > 1 ? 's ont' : ' a'} pu être calculé${signal.indicators_used > 1 ? 's' : ''}.`}
      </p>

      {details.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
            Le vote de chaque indicateur
          </div>
          <ul className="flex flex-col gap-0.5">
            {details.map(([key, d]) => (
              <li key={key} className="flex items-baseline gap-2">
                <span
                  className={`inline-block w-6 shrink-0 text-center text-xs font-semibold ${
                    d.signal > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : d.signal < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-gray-400'
                  }`}
                >
                  {d.signal > 0 ? '+1' : d.signal < 0 ? '−1' : '0'}
                </span>
                <span className="text-gray-700 dark:text-gray-300">{d.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {signal.indicators_used > 0 && signal.indicators_used <= 2 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
          <strong>
            Signal fragile : {signal.indicators_used} seul{signal.indicators_used > 1 ? 's' : ''} indicateur
            {signal.indicators_used > 1 ? 's' : ''} disponible{signal.indicators_used > 1 ? 's' : ''}.
          </strong>{' '}
          Le libellé reste « {signal.label} » parce qu'il traduit la moyenne des votes, mais avec si peu
          d'indicateurs cette moyenne ne vaut guère plus qu'un avis isolé. Les autres (RSI, MACD, Bollinger…)
          demandent davantage d'historique de cours : ils apparaîtront à mesure que les séances s'accumulent, et le
          signal gagnera alors en fiabilité.
        </p>
      )}

      {signal.confidence_penalized_by_liquidity && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
          <strong>Signal atténué volontairement.</strong> Ce titre est illiquide : son cours peut rester figé faute
          d'acheteur ou de vendeur, ce qui trompe les indicateurs techniques (ils supposent un cours qui reflète
          l'offre et la demande du jour). Le signal a donc été ramené de « fort » à « simple ».
        </p>
      )}

      {signal.liquidity && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Liquidité du titre : <strong>{signal.liquidity}</strong>
          {signal.atr_14 !== null && signal.atr_14 !== undefined && ` · agitation récente (ATR) : ${signal.atr_14}`}
        </p>
      )}

      <p className="rounded-md bg-gray-50 px-2 py-1.5 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300">
        <strong>Ce que ce badge n'est pas.</strong> Ce n'est ni un conseil d'achat ou de vente, ni une prévision.
        Il résume uniquement ce que disent des formules appliquées aux cours passés — il ignore complètement les
        résultats de l'entreprise, ses dividendes, l'actualité et le contexte de marché. Un « Vente forte » sur une
        entreprise solide peut simplement signaler un titre qui vient de beaucoup monter et qui souffle.
      </p>
    </div>
  )
}
