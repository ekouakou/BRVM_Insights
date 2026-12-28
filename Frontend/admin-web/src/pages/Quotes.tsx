import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import { todayIso, fmtCompact } from '../lib/format'
import type { CompanyLiquidity, CompanySignal } from '../lib/types'
import { Card, ErrorState, InfoPanel, Input, LoadingState } from '../components/ui'
import { ChartAiAnalysis } from '../components/ChartAiAnalysis'

/** Couleur badge par score de signal composite (-2 à +2, voir api_signals.php). */
function signalBadgeClass(score: number | null) {
  if (score === null) return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  if (score >= 2) return 'bg-emerald-600 text-white'
  if (score === 1) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
  if (score === 0) return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  if (score === -1) return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  return 'bg-red-600 text-white'
}

/** Couleur badge par niveau de liquidité (api_quotes.php, action liquidity). */
function liquidityBadgeClass(liquidity: string) {
  switch (liquidity) {
    case 'Élevée':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
    case 'Moyenne':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    case 'Faible':
      return 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
    default:
      return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  }
}

export function Quotes() {
  const navigate = useNavigate()

  // Dates pour la comparaison de signaux. Un signal est une lecture à un
  // instant donné (pas une série continue sur une période) — "entre deux
  // dates" se traduit donc par une COMPARAISON de deux instantanés (signal
  // au début vs signal à la fin), pas par un calcul continu. signalsEndDate
  // vide = dernière séance pour laquelle les indicateurs techniques ont été
  // calculés (voir api_signals.php::getLatestIndicatorsDate()) ;
  // signalsStartDate vide = pas de comparaison, le tableau affiche
  // uniquement l'état à la date de fin.
  const [signalsStartDate, setSignalsStartDate] = useState('')
  const [signalsEndDate, setSignalsEndDate] = useState('')
  const [signalsSelected, setSignalsSelected] = useState<number[]>([])

  // Signaux de toutes les entreprises actives, triés par force côté backend.
  // Sans `date`, le backend retient automatiquement la dernière séance
  // disponible — ne jamais envoyer la date du jour explicitement : si les
  // indicateurs du jour ne sont pas encore calculés, une correspondance
  // exacte sur "aujourd'hui" renverrait une liste vide au lieu de la
  // dernière séance connue. Avec `start_date`, chaque entreprise reçoit en
  // plus son score à cette date de début et l'évolution jusqu'à la date de
  // fin (voir api_signals.php::listSignals()).
  const signalsListQuery = useQuery({
    queryKey: ['signals-list', signalsStartDate, signalsEndDate],
    queryFn: () =>
      callApi<CompanySignal[]>('api_signals.php', 'list', {
        ...(signalsEndDate ? { date: signalsEndDate } : {}),
        ...(signalsStartDate ? { start_date: signalsStartDate } : {}),
      }),
    enabled: !signalsStartDate || !signalsEndDate || signalsStartDate <= signalsEndDate,
  })

  // Score de liquidité (volume moyen / part de jours sans transaction) sur
  // 30 jours glissants — un signal technique sur un titre illiquide (cours
  // figé faute d'acheteur/vendeur) est trompeur, ce badge donne le contexte.
  const liquidityQuery = useQuery({
    queryKey: ['liquidity-list'],
    queryFn: () => callApi<CompanyLiquidity[]>('api_quotes.php', 'liquidity', { days: 30 }),
  })
  const liquidityByCompany = useMemo(
    () => new Map((liquidityQuery.data ?? []).map((l) => [l.company_id, l])),
    [liquidityQuery.data],
  )

  // true dès qu'au moins une entreprise a un score_start non nul — sinon la
  // date de début choisie n'a produit aucune donnée exploitable (voir le
  // message d'avertissement ci-dessous).
  const signalsHasStartData = (signalsListQuery.data ?? []).some(
    (s) => s.score_start !== null && s.score_start !== undefined,
  )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Signaux techniques</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">Vue d'ensemble de toute la cote, triée par force du signal technique</p>
      </div>

      <InfoPanel>
        <p>
          <strong>À quoi sert cet écran.</strong> Il donne une vue d'ensemble de toute la cote, triée par force du
          signal technique — utile pour repérer rapidement les entreprises qui « se démarquent » techniquement.
          Clique sur une entreprise dans le tableau pour ouvrir son Tableau de bord complet (cours, moyennes
          mobiles, indicateurs avancés, rapport, fondamentaux…).
        </p>
        <p>
          <strong>Colonne Signal.</strong> Score composite de -2 (vente forte) à +2 (achat fort), moyenne arrondie
          de jusqu'à 4 indicateurs techniques disponibles (RSI, MACD, tendance vs moyenne mobile, Bandes de
          Bollinger — détail au survol de l'en-tête de colonne). C'est une <strong>synthèse mécanique</strong>
          d'indicateurs de marché, pas un conseil financier ni une prédiction.
        </p>
        <p>
          <strong>Colonne Liquidité — à vérifier avant de se fier à un signal.</strong> Basée sur le volume moyen et
          la part de jours sans transaction sur les 30 derniers jours. Un titre « Illiquide » peut afficher un cours
          figé (donc des indicateurs techniques comme le RSI ou les Bollinger qui semblent « extrêmes ») simplement
          parce que personne n'a tradé récemment — pas parce que le marché juge le titre stable ou en tendance. Un
          signal fort sur un titre illiquide est donc moins fiable qu'un signal fort sur un titre activement
          échangé — le score le prend maintenant en compte automatiquement : un « Achat fort »/« Vente forte »
          sur un titre illiquide est plafonné à « Achat »/« Vente » simple, avec un{' '}
          <span className="text-amber-600 dark:text-amber-400">⚠︎</span> à côté du badge pour le signaler
          explicitement. Survole un badge Signal pour voir l'ATR relatif (agitation récente du titre en % de son
          cours) — un signal identique mérite plus de prudence sur un titre très agité que sur un titre stable.
        </p>
        <p>
          <strong>Comment l'utiliser.</strong> Coche des entreprises et lance une analyse IA en bas de tableau pour
          obtenir une synthèse en langage clair du pourquoi de chaque score.
        </p>
        <p>
          <strong>Dates.</strong> Un signal est une lecture à un instant donné (pas une série sur une période) —
          « entre deux dates » se traduit donc par une <strong>comparaison</strong> de deux instantanés, pas par un
          calcul continu. Par défaut (aucune date renseignée), le tableau montre uniquement l'état à la dernière
          séance pour laquelle les indicateurs ont été calculés. Renseigne une <strong>date de début</strong> pour
          voir aussi le score à cette date-là et son évolution jusqu'à la date de fin (ou jusqu'à la dernière
          séance si la date de fin est laissée vide).
        </p>
        <p>
          <strong>Signal « Indéterminé ».</strong> Un score RSI/MACD/tendance/Bollinger a besoin d'un minimum de
          jours de cotation précédents pour être calculable (ex: le RSI a besoin de 14 jours d'historique). Juste
          après le tout premier jour de synchronisation de l'application pour une entreprise, aucun indicateur n'est
          encore calculable — le signal affiche alors « Indéterminé » pour tout le marché, ce qui est normal et se
          résorbe automatiquement à mesure que l'historique s'accumule au fil des jours. Ce n'est pas un bug ni un
          problème de données.
        </p>
      </InfoPanel>

      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <label className="w-44">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début (comparaison)</span>
            <Input
              type="date"
              value={signalsStartDate}
              max={signalsEndDate || todayIso()}
              onChange={(e) => setSignalsStartDate(e.target.value)}
            />
          </label>
          <label className="w-44">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin (référence)</span>
            <Input
              type="date"
              value={signalsEndDate}
              min={signalsStartDate}
              max={todayIso()}
              onChange={(e) => setSignalsEndDate(e.target.value)}
            />
          </label>
          {(signalsStartDate || signalsEndDate) && (
            <button
              type="button"
              onClick={() => {
                setSignalsStartDate('')
                setSignalsEndDate('')
              }}
              className="pb-2 text-sm text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            >
              Revenir à la dernière séance (sans comparaison)
            </button>
          )}
          {!signalsStartDate && !signalsEndDate && (
            <p className="pb-2 text-xs text-gray-500 dark:text-gray-400">Dernière séance disponible, sans comparaison (par défaut).</p>
          )}
        </div>
        {signalsStartDate && signalsEndDate && signalsStartDate > signalsEndDate && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">La date de début doit précéder la date de fin.</p>
        )}
      </Card>

      {signalsListQuery.isLoading && <LoadingState label="Chargement des signaux…" />}
      {signalsListQuery.error && <ErrorState message={(signalsListQuery.error as Error).message} />}

      {signalsListQuery.data && signalsListQuery.data.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {signalsEndDate
            ? `Aucun indicateur technique calculé pour le ${signalsEndDate} (jour non coté ou synchro pas encore passée).`
            : "Aucun indicateur technique calculé pour l'instant."}
        </p>
      )}

      {signalsStartDate && signalsListQuery.data && signalsListQuery.data.length > 0 && !signalsHasStartData && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          Aucun indicateur calculé pour la date de début choisie ({signalsStartDate}) — colonnes « Signal (
          {signalsStartDate}) » et « Évolution » vides ci-dessous. Soit ce n'était pas un jour de bourse, soit cette
          date est antérieure au tout premier jour couvert par les données actuellement synchronisées. Essaie une
          date plus récente.
        </p>
      )}

      {signalsListQuery.data && signalsListQuery.data.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
            <span>{signalsSelected.length} sélectionnée(s)</span>
            <button
              type="button"
              onClick={() =>
                setSignalsSelected(
                  signalsSelected.length === signalsListQuery.data!.length
                    ? []
                    : signalsListQuery.data!.map((s) => s.company_id),
                )
              }
              className="underline hover:text-gray-700 dark:hover:text-gray-200"
            >
              {signalsSelected.length === signalsListQuery.data.length ? 'Tout décocher' : 'Tout sélectionner'}
            </button>
            <span className="ml-auto text-gray-400 dark:text-gray-600">
              Clique sur une ligne pour ouvrir le Tableau de bord complet de l'entreprise →
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <th className="pb-2 pr-3"></th>
                  <th className="pb-2 pr-3" title="Code de cotation à la BRVM">
                    Symbole
                  </th>
                  <th className="pb-2 pr-3">Entreprise</th>
                  <th className="pb-2 pr-3" title="Secteur d'activité (classification interne, voir migrations/007_seed_company_sectors.sql)">
                    Secteur
                  </th>
                  <th className="pb-2 pr-3 text-right" title="Dernier cours de clôture connu (FCFA)">
                    Cours
                  </th>
                  <th className="pb-2 pr-3 text-right" title="Variation du cours par rapport à la clôture de la veille">
                    Variation
                  </th>
                  <th
                    className="pb-2 pr-3"
                    title="Basée sur le volume moyen et la part de jours sans transaction sur les 30 derniers jours — un titre 'Illiquide' peut afficher un cours figé faute d'acheteur/vendeur, pas parce que le marché le juge stable"
                  >
                    Liquidité
                  </th>
                  <th
                    className="pb-2 pr-3"
                    title="Score composite (-2 à +2) basé sur RSI, MACD, tendance (cours vs moyenne mobile) et Bandes de Bollinger — synthèse mécanique, pas un conseil financier"
                  >
                    Signal{signalsStartDate ? ` (${signalsEndDate || 'dernière séance'})` : ''}
                  </th>
                  {signalsStartDate && (
                    <>
                      <th className="pb-2 pr-3" title={`Même score, calculé à la date de début (${signalsStartDate})`}>
                        Signal ({signalsStartDate})
                      </th>
                      <th className="pb-2" title="Score à la date de fin moins score à la date de début — positif = signal qui s'est amélioré (vers l'achat), négatif = qui s'est dégradé (vers la vente)">
                        Évolution
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {signalsListQuery.data.map((s) => {
                  const liquidity = liquidityByCompany.get(s.company_id)
                  return (
                  <tr
                    key={s.company_id}
                    onClick={() => navigate(`/company?symbol=${s.symbol}&tab=cours`)}
                    className="cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/60"
                  >
                    <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={signalsSelected.includes(s.company_id)}
                        onChange={() =>
                          setSignalsSelected((prev) =>
                            prev.includes(s.company_id) ? prev.filter((id) => id !== s.company_id) : [...prev, s.company_id],
                          )
                        }
                      />
                    </td>
                    <td className="py-2 pr-3 font-medium">{s.symbol}</td>
                    <td className="py-2 pr-3 text-gray-600 dark:text-gray-300">{s.name}</td>
                    <td className="py-2 pr-3 text-gray-500 dark:text-gray-400">{s.sector ?? '—'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{s.close_price ?? '—'}</td>
                    <td
                      className={`py-2 pr-3 text-right tabular-nums ${
                        Number(s.variation_percent) > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : Number(s.variation_percent) < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-gray-500'
                      }`}
                    >
                      {s.variation_percent !== null ? `${Number(s.variation_percent) > 0 ? '+' : ''}${Number(s.variation_percent).toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-2 pr-3">
                      {liquidity ? (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${liquidityBadgeClass(liquidity.liquidity)}`}
                          title={`Échanges médians : ${fmtCompact(liquidity.median_turnover)} FCFA par séance · volume moyen : ${liquidity.avg_volume} · ${liquidity.zero_volume_ratio}% de jours sans transaction sur ${liquidity.total_days} jours`}
                        >
                          {liquidity.liquidity}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${signalBadgeClass(s.score)}`}
                        title={
                          s.atr_relative_percent != null
                            ? `Agitation récente (ATR 14j) : ${s.atr_relative_percent}% du cours`
                            : undefined
                        }
                      >
                        {s.label}
                      </span>
                      {s.confidence_penalized_by_liquidity && (
                        <span
                          className="ml-1 text-amber-600 dark:text-amber-400"
                          title="Score plafonné : ce titre est illiquide, un signal 'fort' n'y serait pas fiable — voir la colonne Liquidité"
                        >
                          ⚠︎
                        </span>
                      )}
                    </td>
                    {signalsStartDate && (
                      <>
                        <td className="py-2 pr-3">
                          {s.score_start !== null && s.score_start !== undefined ? (
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${signalBadgeClass(s.score_start)}`}>
                              {s.label_start}
                            </span>
                          ) : (
                            <span className="text-gray-400 dark:text-gray-600">—</span>
                          )}
                        </td>
                        <td
                          className={`py-2 text-right tabular-nums font-semibold ${
                            s.score_change === null || s.score_change === undefined || s.score_change === 0
                              ? 'text-gray-500'
                              : s.score_change > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {s.score_change !== null && s.score_change !== undefined
                            ? `${s.score_change > 0 ? '+' : ''}${s.score_change}`
                            : '—'}
                        </td>
                      </>
                    )}
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ChartAiAnalysis
            chartType="quotes_signals"
            parameters={{
              selected_company_ids: [...signalsSelected].sort((a, b) => a - b),
              date: signalsEndDate || 'dernière séance disponible',
              start_date: signalsStartDate || undefined,
            }}
            data={signalsListQuery.data
              .filter((s) => signalsSelected.includes(s.company_id))
              .map((s) => ({
                symbol: s.symbol,
                name: s.name,
                sector: s.sector,
                close_price: s.close_price,
                variation_percent: s.variation_percent,
                score: s.score,
                label: s.label,
                indicators_used: s.indicators_used,
                details: s.details,
                liquidity: liquidityByCompany.get(s.company_id)?.liquidity ?? null,
                confidence_penalized_by_liquidity: s.confidence_penalized_by_liquidity ?? false,
                atr_relative_percent: s.atr_relative_percent ?? null,
              }))}
            disabled={signalsSelected.length === 0}
            disabledReason="Coche au moins une entreprise pour l'analyser."
          />
        </Card>
      )}
    </div>
  )
}
