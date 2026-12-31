import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmt } from '../lib/format'
import { compareNullable, type SortDir } from '../lib/sort'
import { CONFIDENCE, VERDICTS, type TheoreticalValue } from '../lib/theoreticalValue'
import { useCompanies } from '../lib/useCompanies'
import { useTheoreticalValues } from '../lib/useTheoreticalValues'
import { QueryState } from './QueryState'
import { TheoreticalValueExport } from './TheoreticalValueExport'
import { TheoreticalValueSummary } from './TheoreticalValueSummary'
import { Card, InfoPanel, Modal, SortableTh } from './ui'

type SortKey = 'symbol' | 'sector' | 'price' | 'dcf' | 'ddm' | 'verdict' | 'confidence'
const CONFIDENCE_RANK = { faible: 1, limitée: 2, correcte: 3 } as const

const VALUE: Record<SortKey, (v: TheoreticalValue) => string | number | null> = {
  symbol: (v) => v.symbol,
  sector: (v) => v.sector,
  price: (v) => v.model.inputs.market_price,
  dcf: (v) => v.model.dcf.upside_percent,
  ddm: (v) => v.model.ddm.upside_percent,
  verdict: (v) => (v.model.summary.verdict ? VERDICTS[v.model.summary.verdict].label : null),
  confidence: (v) => (v.model.summary.confidence ? CONFIDENCE_RANK[v.model.summary.confidence] : null),
}

function MethodCell({ result }: { result: { value_per_share: number | null; upside_percent: number | null; reason: string | null } }) {
  if (result.value_per_share === null) {
    return (
      <span className="text-ink-3" title={result.reason ?? undefined}>
        —
      </span>
    )
  }
  return (
    <>
      <span className="block tabular-nums">{fmt(result.value_per_share, 0)}</span>
      {result.upside_percent !== null && (
        <span className="block text-xs text-ink-2 tabular-nums">
          {result.upside_percent > 0 ? '+' : ''}
          {fmt(result.upside_percent, 0)} %
        </span>
      )}
    </>
  )
}

/** « Analyses BRVM » : la valeur théorique de toutes les sociétés, et la confiance à lui accorder. */
export function TheoreticalValueTable() {
  const query = useTheoreticalValues()
  const companies = useCompanies()
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'confidence', dir: 'desc' })
  const [hideDoubtful, setHideDoubtful] = useState(false)
  const [opened, setOpened] = useState<TheoreticalValue | null>(null)
  const header = (key: SortKey) => ({
    active: sort.key === key,
    dir: sort.dir,
    onClick: () => setSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' })),
  })

  const all = useMemo(() => query.data ?? [], [query.data])
  const computable = all.filter((v) => v.model.summary.verdict !== null)
  const missing = all.filter((v) => v.model.summary.verdict === null)
  const known = new Set(all.map((v) => v.company_id))
  const withoutReport = query.data ? (companies.data ?? []).filter((c) => !known.has(c.company_id)) : []
  const doubtful = computable.filter((v) => v.model.summary.confidence === 'faible').length
  const rows = computable
    .filter((v) => !hideDoubtful || v.model.summary.confidence !== 'faible')
    .sort((a, b) => compareNullable(VALUE[sort.key](a), VALUE[sort.key](b), sort.dir) || a.symbol.localeCompare(b.symbol))
  const a = all[0]?.model.assumptions

  return (
    <>
      <InfoPanel>
        <p>
          La <strong>valeur théorique</strong> estime ce que devrait valoir une action, de deux façons : d’après la trésorerie que l’activité dégage (DCF) et
          d’après les dividendes versés (DDM). Le DCF ne s’applique ni aux banques ni aux assurances.
        </p>
        <p>
          <strong>C’est un ordre de grandeur, pas un prix juste.</strong> Changer une hypothèse d’un point déplace beaucoup le résultat.
          {a && ` Hypothèses : ${fmt(a.risk_free_rate_percent)} % pour une obligation d’État, ${fmt(a.market_risk_premium_percent)} % de plus pour le risque des actions, ${fmt(a.terminal_growth_rate_percent)} % de croissance à long terme.`}
        </p>
        <p>
          <strong>La plupart des cours dépassent la valeur par les dividendes, et c’est attendu.</strong> Cette méthode suppose une hausse lente du dividende ; le
          marché en espère souvent une plus forte. Compare les sociétés entre elles plutôt que de lire chaque écart seul.
        </p>
      </InfoPanel>
      <QueryState query={query} title="Valeurs théoriques" loadingLabel="Calcul de la valeur de chaque société…" />
      {query.data && all.length === 0 && <p className="text-sm text-ink-2">Aucun rapport annuel analysé : aucune valeur ne peut être calculée.</p>}
      {all.length > 0 && <TheoreticalValueExport />}
      {computable.length > 0 && (
        <Card title={`Valeur théorique et cours (${rows.length} sociétés)`}>
          <label className="mb-3 flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" checked={hideDoubtful} onChange={(e) => setHideDoubtful(e.target.checked)} />
            Masquer les résultats douteux ({doubtful})
          </label>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs text-ink-3">
                  <SortableTh label="Titre" align="left" {...header('symbol')} />
                  <SortableTh label="Secteur" align="left" {...header('sector')} />
                  <SortableTh label="Cours" {...header('price')} />
                  <SortableTh label="Trésorerie (DCF)" help="Valeur par action en FCFA, et écart avec le cours." {...header('dcf')} />
                  <SortableTh label="Dividendes (DDM)" help="Valeur par action en FCFA, et écart avec le cours." {...header('ddm')} />
                  <SortableTh label="Résultat" align="left" {...header('verdict')} />
                  <SortableTh label="Confiance" align="left" {...header('confidence')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => {
                  const s = v.model.summary
                  return (
                    <tr key={v.company_id} className="border-t border-line align-top">
                      <td className="py-2 pr-3">
                        <button type="button" onClick={() => setOpened(v)} className="text-left hover:underline" title="Voir le calcul et ses réserves">
                          <span className="font-medium">{v.symbol}</span> <span className="text-ink-2">{v.name}</span>
                        </button>
                      </td>
                      <td className="py-2 pr-3 text-ink-2">{v.sector ?? '—'}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmt(v.model.inputs.market_price, 0)}</td>
                      <td className="py-2 pr-3 text-right"><MethodCell result={v.model.dcf} /></td>
                      <td className="py-2 pr-3 text-right"><MethodCell result={v.model.ddm} /></td>
                      <td className="py-2 pr-3">
                        <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${VERDICTS[s.verdict!].className}`}>{VERDICTS[s.verdict!].label}</span>
                      </td>
                      <td className="py-2 text-xs" title={s.warnings.join('\n') || CONFIDENCE[s.confidence!].help}>
                        {CONFIDENCE[s.confidence!].label}
                        {s.warnings.length > 0 && (
                          <span className="block text-ink-3">
                            {s.warnings.length} réserve{s.warnings.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {missing.length + withoutReport.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Valeur non calculable ({missing.length + withoutReport.length})</summary>
          <ul className="mt-2 flex flex-col gap-1 text-ink-2">
            {missing.map((v) => (
              <li key={v.company_id}>
                <button type="button" onClick={() => setOpened(v)} className="font-medium text-ink hover:underline">
                  {v.symbol}
                </button>{' '}
                : {v.model.dcf.reason} {v.model.ddm.reason}
              </li>
            ))}
            {withoutReport.map((c) => (
              <li key={c.company_id}>
                <span className="font-medium text-ink">{c.symbol}</span> : aucun rapport couvrant une année entière n’a été analysé.
              </li>
            ))}
          </ul>
        </details>
      )}
      {opened && (
        <Modal title={`${opened.symbol} — ${opened.name}`} onClose={() => setOpened(null)}>
          <div className="flex flex-col gap-4">
            <TheoreticalValueSummary model={opened.model} />
            <Link to={`/company?symbol=${opened.symbol}&tab=etude`} className="text-sm font-medium text-signal underline-offset-2 hover:underline">
              Étudier {opened.symbol}
            </Link>
          </div>
        </Modal>
      )}
    </>
  )
}
