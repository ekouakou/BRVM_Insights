import { fmt } from '../lib/format'
import { CONFIDENCE, VERDICTS } from '../lib/theoreticalValue'
import type { DcfResult, DdmResult, ValuationModel } from '../lib/types'

function signed(n: number | null) {
  return n === null ? '—' : `${n > 0 ? '+' : ''}${fmt(n, 0)} %`
}

function Method({ title, explanation, result }: { title: string; explanation: string; result: DcfResult | DdmResult }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <h4 className="text-sm font-medium">{title}</h4>
      {result.applicable ? (
        <>
          <p className="mt-1 text-lg font-semibold tabular-nums">{fmt(result.value_per_share, 0)} FCFA</p>
          <p className="text-sm text-ink-2 tabular-nums">{signed(result.upside_percent)} par rapport au cours</p>
          <p className="mt-1 text-xs text-ink-3">{explanation}</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-ink-2">{result.reason}</p>
      )}
    </div>
  )
}

/** Verdict, confiance, résultat des deux méthodes et réserves. Partagé par « Étude » et « Fondamentaux ». */
export function TheoreticalValueSummary({ model }: { model: ValuationModel }) {
  const { summary, inputs, dcf, ddm } = model
  const date = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('fr-FR') : null)
  return (
    <div className="flex flex-col gap-4">
      {summary.verdict === null || summary.confidence === null ? (
        <p className="text-sm text-ink-2">Aucune des deux méthodes ne peut s’appliquer à cette société. La raison est donnée pour chacune.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className={`rounded-md px-3 py-1 text-sm font-semibold ${VERDICTS[summary.verdict].className}`}>{VERDICTS[summary.verdict].label}</span>
          <span className="text-sm text-ink-2">
            <span className="font-medium">{CONFIDENCE[summary.confidence].label}</span> : {CONFIDENCE[summary.confidence].help}
          </span>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-line p-3">
          <h4 className="text-sm font-medium">Cours de Bourse</h4>
          <p className="mt-1 text-lg font-semibold tabular-nums">{inputs.market_price !== null ? `${fmt(inputs.market_price, 0)} FCFA` : '—'}</p>
          {inputs.price_date && <p className="text-xs text-ink-3">le {date(inputs.price_date)}</p>}
        </div>
        <Method title="Selon la trésorerie (DCF)" explanation="Argent que l’activité devrait laisser dans les années à venir, ramené à aujourd’hui." result={dcf} />
        <Method title="Selon les dividendes (DDM)" explanation="Dividendes nets à venir, ramenés à aujourd’hui." result={ddm} />
      </div>
      {ddm.applicable && ddm.implied_growth_percent !== null && (
        <p className="text-sm text-ink-2">
          Pour justifier le cours actuel, le dividende devrait {ddm.implied_growth_percent >= 0 ? 'augmenter' : 'baisser'} de{' '}
          <strong className="text-ink">{fmt(Math.abs(ddm.implied_growth_percent), 1)} % par an</strong>, sans fin. Le calcul en retient {fmt(ddm.growth_rate_percent, 1)} %.
        </p>
      )}
      {summary.warnings.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          <h4 className="font-medium">Pourquoi s’en méfier</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {summary.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-ink-3">
        {inputs.report_title && `Comptes : ${inputs.report_title}. `}
        {ddm.applicable &&
          inputs.dividend_per_share !== null &&
          `Dividende${inputs.dividend_source === 'bulletin' ? ' net' : ''} : ${fmt(inputs.dividend_per_share, 2)} FCFA par action${inputs.dividend_date ? `, versé le ${date(inputs.dividend_date)}` : ''} (${inputs.dividend_source === 'bulletin' ? 'bulletin officiel' : 'rapport de la société'}). `}
        {inputs.shares_outstanding !== null && `${fmt(inputs.shares_outstanding, 0)} actions.`}
      </p>
    </div>
  )
}
