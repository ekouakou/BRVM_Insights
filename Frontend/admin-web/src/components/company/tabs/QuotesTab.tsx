import { Link } from 'react-router-dom'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine,
  ReferenceDot,
} from 'recharts'
import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { DailyQuotesChart } from '../../DailyQuotesChart'
import { QueryState } from '../../QueryState'
import { LazyMount } from '../../progressive'
import { useRecentPoints } from '../../useProgressive'
import { Card, ErrorState, InfoPanel, Input, LoadingState } from '../../ui'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Cours » : séance en cours, clôtures, volumes et indicateurs techniques. */
export function QuotesTab({ companyId, selectedCompany, startDate, endDate, quotes }: TabProps & Pick<CompanyDashboardData, 'quotes'>) {
  const {
    showSma,
    setShowSma,
    showVwap,
    setShowVwap,
    intradayStartTime,
    setIntradayStartTime,
    intradayEndTime,
    setIntradayEndTime,
    ohlcQuery,
    indicatorsQuery,
    crossoversQuery,
    divergenceQuery,
    intradayQuery,
    intradaySingleDay,
    intradayDataAll,
    intradayData,
    priceWithSma,
    advancedIndicatorsData,
    hasAdvancedIndicator,
  } = quotes
  // Plusieurs mois de relevés toutes les 10 minutes = des milliers de points : les plus récents d'abord.
  const intradayChart = useRecentPoints(intradayData, 600)

  return (
    <div className="flex flex-col gap-6">
      <InfoPanel>
        <p>
          Cours de clôture, moyennes mobiles, volume, variation intrajournalière et indicateurs techniques
          avancés de l'entreprise sélectionnée, sur la période choisie en haut de page. Les points{' '}
          <span className="text-emerald-600 dark:text-emerald-400">verts</span>/
          <span className="text-red-600 dark:text-red-400">rouges</span> marquent un croisement de moyennes
          mobiles (golden/death cross) ou une divergence cours/RSI selon le graphe — signaux techniques
          classiques, pas un conseil d'investissement.
        </p>
      </InfoPanel>

      <Card title="Variation intrajournalière">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="w-32">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Heure début</span>
            <Input type="time" value={intradayStartTime} onChange={(e) => setIntradayStartTime(e.target.value)} />
          </label>
          <label className="w-32">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Heure fin</span>
            <Input type="time" value={intradayEndTime} onChange={(e) => setIntradayEndTime(e.target.value)} />
          </label>
          {(intradayStartTime || intradayEndTime) && (
            <button
              type="button"
              onClick={() => { setIntradayStartTime(''); setIntradayEndTime('') }}
              className="pb-2 text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            >
              Réinitialiser (toute la séance)
            </button>
          )}
        </div>

        {intradayQuery.isLoading && <LoadingState />}
        {intradayQuery.error && <ErrorState message={(intradayQuery.error as Error).message} />}
        {intradayQuery.data && intradayData.length === 0 && (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {intradayDataAll.length > 0
              ? "Aucun relevé dans le créneau horaire choisi — élargis l'heure de début/fin."
              : "Aucun relevé pour cette période (hors heures de marché, ou synchro pas encore passée)."}
          </p>
        )}
        {intradayData.length > 0 && (
          <>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={intradayChart.visible}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={30} />
              <YAxis yAxisId="percent" domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} tickFormatter={(v) => `${v}%`} />
              {/* Axe caché dédié au cours (FCFA) : sans lui, la ligne "price" (même
                  si invisible) partagerait l'axe de la variation en % et l'étirerait
                  à l'échelle du prix (des centaines/milliers de FCFA), écrasant la
                  courbe de variation à plat près de 0 — bug constaté et corrigé. */}
              <YAxis yAxisId="price" domain={['auto', 'auto']} hide />
              <ReferenceLine yAxisId="percent" y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />
              <Tooltip
                // Contenu personnalisé plutôt que `formatter` : le formatter par défaut de
                // recharts colore chaque ligne d'infobulle avec le `stroke` de la Line
                // correspondante — impossible d'avoir une couleur différente de celle du
                // graphe (ici, la ligne "price" est transparente sur le graphe lui-même).
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null
                  const variation = payload.find((p) => p.dataKey === 'variation_percent')?.value
                  const price = payload.find((p) => p.dataKey === 'price')?.value
                  const point = payload[0]?.payload as
                    | { volume_delta: number | null; volume_cumulative: number | null }
                    | undefined
                  return (
                    <div className="rounded-md border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm dark:border-gray-700 dark:bg-gray-900">
                      <div className="mb-1 font-medium text-gray-500 dark:text-gray-400">
                        {intradaySingleDay ? `Heure : ${label}` : `Date/heure : ${label}`}
                      </div>
                      {variation !== undefined && (
                        <div className="text-gray-700 underline-offset-2 dark:text-gray-200">
                          Variation : {Number(variation).toFixed(2)}%
                        </div>
                      )}
                      {price !== undefined && (
                        <div className="text-red-600 dark:text-red-400">
                          Cours : {Number(price).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} FCFA
                        </div>
                      )}
                      {point && (
                        <div className="mt-1 border-t border-gray-100 pt-1 text-gray-600 dark:border-gray-800 dark:text-gray-300">
                          <div>
                            Échangés sur ce créneau :{' '}
                            {point.volume_delta !== null
                              ? `${point.volume_delta.toLocaleString('fr-FR')} titre${point.volume_delta > 1 ? 's' : ''}`
                              : '—'}
                          </div>
                          <div className="text-gray-500 dark:text-gray-400">
                            Cumul depuis l'ouverture :{' '}
                            {point.volume_cumulative !== null
                              ? `${point.volume_cumulative.toLocaleString('fr-FR')} titres`
                              : '—'}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                }}
              />
              <Line yAxisId="percent" type="monotone" dataKey="variation_percent" stroke="var(--chart-1)" dot strokeWidth={2} />
              {/* Ligne invisible : sert uniquement à faire apparaître le cours (FCFA) à côté
                  de la variation dans l'infobulle au survol, sans tracer une 2e courbe sur
                  une échelle différente (le cours n'est pas en %, il rendrait le graphe illisible). */}
              <Line yAxisId="price" type="monotone" dataKey="price" stroke="transparent" dot={false} activeDot={false} legendType="none" isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
          {intradayChart.note}
          </>
        )}
      </Card>

      {ohlcQuery.isLoading && <LoadingState />}
      {ohlcQuery.error && <ErrorState message={(ohlcQuery.error as Error).message} />}

      <QueryState title="Indicateurs techniques" loadingLabel="Chargement des indicateurs techniques…" query={indicatorsQuery} />

      {ohlcQuery.data && ohlcQuery.data.length < 2 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Historique insuffisant pour tracer un graphique.</p>
      )}

      {ohlcQuery.data && ohlcQuery.data.length >= 2 && (
        <>
          <Card title="Cours de clôture">
            <div className="mb-3 flex flex-wrap gap-4 text-xs text-gray-600 dark:text-gray-300">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={showSma.sma_10}
                  onChange={(e) => setShowSma((s) => ({ ...s, sma_10: e.target.checked }))}
                />
                SMA 10
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={showSma.sma_20}
                  onChange={(e) => setShowSma((s) => ({ ...s, sma_20: e.target.checked }))}
                />
                SMA 20
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={showSma.sma_50}
                  onChange={(e) => setShowSma((s) => ({ ...s, sma_50: e.target.checked }))}
                />
                SMA 50
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={showVwap} onChange={(e) => setShowVwap(e.target.checked)} />
                VWAP (jour)
              </label>
            </div>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={priceWithSma}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={70} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="close" name="Clôture" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
                {showSma.sma_10 && (
                  <Line type="monotone" dataKey="sma_10" name="SMA 10" stroke="var(--chart-5)" dot={false} strokeWidth={1.5} connectNulls />
                )}
                {showSma.sma_20 && (
                  <Line type="monotone" dataKey="sma_20" name="SMA 20" stroke="var(--chart-4)" dot={false} strokeWidth={1.5} connectNulls />
                )}
                {showSma.sma_50 && (
                  <Line type="monotone" dataKey="sma_50" name="SMA 50" stroke="var(--chart-5)" dot={false} strokeWidth={1.5} connectNulls />
                )}
                {showVwap && (
                  <Line type="monotone" dataKey="vwap" name="VWAP (jour)" stroke="var(--chart-negative)" dot={false} strokeWidth={1.5} strokeDasharray="4 2" connectNulls />
                )}
                {(crossoversQuery.data ?? []).map((c, i) => {
                  const point = priceWithSma.find((p) => p.date === c.date)
                  if (!point) return null
                  return (
                    <ReferenceDot
                      key={i}
                      x={c.date}
                      y={point.close}
                      r={5}
                      fill={c.type === 'golden' ? 'var(--chart-positive)' : 'var(--chart-negative)'}
                      stroke="#fff"
                      strokeWidth={1}
                    />
                  )
                })}
              </LineChart>
            </ResponsiveContainer>

            <ChartAiAnalysis
              chartType="quotes_close_sma"
              parameters={{ company_id: companyId, start_date: startDate, end_date: endDate, sma: showSma, vwap: showVwap }}
              data={priceWithSma}
            />
          </Card>

          {/* Chandeliers + activité (valeur transigée / volume) : remplace
              l'ancienne carte "Volume" qui n'affichait que le nombre de
              titres, alors que stock_quotes contient aussi l'ouverture, le
              plus haut, le plus bas et la valeur transigée. */}
          {/* Graphiques placés sous l'écran : montés seulement quand on y descend. */}
          <LazyMount minHeight={850}>
            <DailyQuotesChart data={ohlcQuery.data} symbol={selectedCompany.symbol} />
          </LazyMount>

          <ChartAiAnalysis
            chartType="daily_ohlc"
            parameters={{ company_id: companyId, start_date: startDate, end_date: endDate }}
            data={ohlcQuery.data}
            companyIdsForReports={[companyId]}
          />

          {hasAdvancedIndicator('obv') && (
            <Card title="On-Balance Volume (OBV)">
              <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                Cumul du volume signé — seule la <strong>tendance</strong> de la courbe compte, pas sa valeur
                absolue.
              </p>
              <ResponsiveContainer width="100%" height={140}>
                <LineChart data={advancedIndicatorsData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                  <YAxis tick={{ fontSize: 11 }} width={70} />
                  <Tooltip />
                  <Line type="monotone" dataKey="obv" name="OBV" stroke="var(--chart-3)" dot={false} strokeWidth={2} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          )}

          {/* Sans données chargées, « historique insuffisant » serait faux. */}
          {indicatorsQuery.data && (
            <LazyMount minHeight={600}>
            <Card title="Indicateurs avancés (tendance & momentum)">
              {hasAdvancedIndicator('adx_14') ? (
                <div className="mb-4">
                  <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                    ADX (14j) — force de la tendance
                  </div>
                  <ResponsiveContainer width="100%" height={110}>
                    <LineChart data={advancedIndicatorsData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={40} />
                      <ReferenceLine y={25} stroke="var(--chart-muted)" strokeDasharray="3 3" />
                      <Tooltip />
                      <Line type="monotone" dataKey="adx_14" name="ADX" stroke="var(--chart-2)" dot={false} strokeWidth={2} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mb-4 text-sm text-gray-400 dark:text-gray-600">ADX : historique insuffisant.</p>
              )}

              {hasAdvancedIndicator('stoch_k') ? (
                <div className="mb-4">
                  <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Oscillateur stochastique (%K 14j / %D 3j)
                  </div>
                  <ResponsiveContainer width="100%" height={110}>
                    <LineChart data={advancedIndicatorsData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={40} />
                      <ReferenceLine y={80} stroke="var(--chart-negative)" strokeDasharray="3 3" />
                      <ReferenceLine y={20} stroke="var(--chart-4)" strokeDasharray="3 3" />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="stoch_k" name="%K" stroke="var(--chart-2)" dot={false} strokeWidth={1.5} connectNulls />
                      <Line type="monotone" dataKey="stoch_d" name="%D" stroke="var(--chart-5)" dot={false} strokeWidth={1.5} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mb-4 text-sm text-gray-400 dark:text-gray-600">Stochastique : historique insuffisant.</p>
              )}

              {hasAdvancedIndicator('roc_12') ? (
                <div className="mb-4">
                  <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">Rate of Change (12j)</div>
                  <ResponsiveContainer width="100%" height={110}>
                    <LineChart data={advancedIndicatorsData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                      <YAxis tick={{ fontSize: 11 }} width={50} tickFormatter={(v: number) => `${v}%`} />
                      <ReferenceLine y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />
                      <Tooltip formatter={(value) => [`${Number(value).toFixed(2)}%`, 'ROC']} />
                      <Line type="monotone" dataKey="roc_12" name="ROC" stroke="var(--chart-5)" dot={false} strokeWidth={2} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mb-4 text-sm text-gray-400 dark:text-gray-600">ROC : historique insuffisant.</p>
              )}

              {hasAdvancedIndicator('rsi_14') ? (
                <div>
                  <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
                    RSI (14j) et divergences cours/RSI
                  </div>
                  <ResponsiveContainer width="100%" height={110}>
                    <LineChart data={advancedIndicatorsData}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={40} />
                      <ReferenceLine y={70} stroke="var(--chart-negative)" strokeDasharray="3 3" />
                      <ReferenceLine y={30} stroke="var(--chart-4)" strokeDasharray="3 3" />
                      <Tooltip />
                      <Line type="monotone" dataKey="rsi_14" name="RSI" stroke="var(--chart-3)" dot={false} strokeWidth={2} connectNulls />
                      {(divergenceQuery.data ?? []).map((d, i) => {
                        const point = advancedIndicatorsData.find((p) => p.date === d.date)
                        if (!point || point.rsi_14 === null) return null
                        return (
                          <ReferenceDot
                            key={i}
                            x={d.date}
                            y={point.rsi_14}
                            r={5}
                            fill={d.type === 'bearish' ? 'var(--chart-negative)' : 'var(--chart-positive)'}
                            stroke="#fff"
                            strokeWidth={1}
                          />
                        )
                      })}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-sm text-gray-400 dark:text-gray-600">RSI : historique insuffisant.</p>
              )}
            </Card>
            </LazyMount>
          )}
        </>
      )}

      <Link to="/quotes" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Voir les signaux techniques de toute la cote (classement, filtres) →
      </Link>
    </div>
  )
}
