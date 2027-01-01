import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fmt, fmtCompact } from '../../lib/format'
import { keyFigureRank, useCompanyKeyFigures } from '../../lib/useCompanyKeyFigures'
import { CompanyTags } from '../CompanyTags'
import { QueryState } from '../QueryState'
import { Modal } from '../ui'
import { signalBadgeClass, frDate } from './dashboardFormat'
import { BannerStat } from './BannerStat'
import type { TabId } from './dashboardTabs'
import type { CompanyDashboardData, TabProps } from './hooks/useCompanyDashboard'
import { SignalExplanation } from './SignalExplanation'

/** Bandeau résumé — toujours visible quel que soit l'onglet actif. */
export function CompanyBanner({
  selectedCompany,
  startDate,
  endDate,
  banner,
  setActiveTab,
}: Omit<TabProps, 'companyId'> & Pick<CompanyDashboardData, 'banner'> & { setActiveTab: (tab: TabId) => void }) {
  const navigate = useNavigate()
  const [showSignalHelp, setShowSignalHelp] = useState(false)
  // Mêmes chiffres que la carte de la société dans le carrousel : PER et rendement net officiels du bulletin BRVM.
  const keyFigures = useCompanyKeyFigures()
  const official = keyFigures.get(selectedCompany.company_id)
  const capRank = keyFigureRank(keyFigures, selectedCompany.company_id, (f) => f.market_cap)
  const perRank = keyFigureRank(keyFigures, selectedCompany.company_id, (f) => f.per, false)
  const yieldRank = keyFigureRank(keyFigures, selectedCompany.company_id, (f) => f.yield_percent)
  const officialDate = official?.valuation_date ? ` du ${frDate(official.valuation_date)}` : ''
  const {
    signalQuery,
    dividendRankingQuery,
    dividendStanding,
    liquidityRankingQuery,
    liquidityStanding,
    forSaleStanding,
    tradedStanding,
    myLiquidityRow,
    marketPerfQuery,
    perfStanding,
    volatilityStanding,
  } = banner

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <div>
          <div className="text-lg font-semibold">
            {selectedCompany.symbol} <span className="font-normal text-gray-500 dark:text-gray-400">— {selectedCompany.name}</span>
          </div>
          {selectedCompany.sector_name && (
            <div className="text-xs text-gray-500 dark:text-gray-400">{selectedCompany.sector_name}</div>
          )}
          <CompanyTags companyId={selectedCompany.company_id} symbol={selectedCompany.symbol} />
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-4">
          {/* Capitalisation boursière (valorisation), PER et rendement : chiffres
              officiels du bulletin BRVM, identiques à ceux du carrousel. À défaut
              de rendement officiel, on retombe sur le dernier dividende connu ÷
              dernier cours, en le disant. Le détail des versements vit dans
              Opérations sur titres, onglet « dividendes ». */}
          {official && official.market_cap !== null && (
            <BannerStat
              label="Capitalisation"
              value={fmtCompact(official.market_cap)}
              rank={capRank?.rank}
              total={capRank?.total}
              tone="neutral"
              title={`Capitalisation boursière (valorisation de l'entreprise) au dernier cours : ${fmt(official.market_cap, 0)} FCFA (cours × nombre d'actions). Rang 1 = la plus grosse capitalisation du marché.`}
              onClick={() => setActiveTab('fondamentaux')}
            />
          )}
          {official && official.per !== null && (
            <BannerStat
              label="PER"
              value={fmt(official.per, 1)}
              rank={perRank?.rank}
              total={perRank?.total}
              title={`PER officiel du bulletin BRVM${officialDate} : cours ÷ bénéfice net par action. Rang 1 = le PER le plus bas de la cote.${official.sector_per !== null ? ` PER médian du secteur : ${fmt(official.sector_per)}.` : ''} Le PER de l'onglet Fondamentaux, lui, est figé à la date du rapport analysé.`}
              onClick={() => setActiveTab('fondamentaux')}
            />
          )}
          {official && official.yield_percent !== null ? (
            <BannerStat
              label="Rendement"
              value={`${fmt(official.yield_percent, 1)} %`}
              rank={yieldRank?.rank}
              total={yieldRank?.total}
              tone="positive"
              title={`Rendement net officiel du bulletin BRVM${officialDate}.${dividendStanding ? ` Dernier dividende : ${dividendStanding.row.last_amount} FCFA par action, versé le ${dividendStanding.row.last_date}.` : ''} Cliquer pour voir le détail dans Opérations sur titres.`}
              onClick={() => navigate(`/corporate-actions?tab=dividendes&symbol=${selectedCompany.symbol}`)}
            />
          ) : dividendStanding ? (

            <BannerStat
              label="Rendement (estimé)"
              value={`${fmt(dividendStanding.row.yield_percent, 1)} %`}
              tone="positive"
              title={`Pas de rendement officiel dans le dernier bulletin BRVM : estimation à partir du dernier dividende connu (${dividendStanding.row.last_amount} FCFA par action, versé le ${dividendStanding.row.last_date}) ÷ dernier cours. Cliquer pour voir le détail dans Opérations sur titres.`}
              onClick={() => navigate(`/corporate-actions?tab=dividendes&symbol=${selectedCompany.symbol}`)}
            />
          ) : (
            dividendRankingQuery.data && (
              <div
                className="rounded-md border border-dashed border-gray-200 px-3 py-1 text-right dark:border-gray-800"
                title="Aucun dividende trouvé dans les bulletins déjà analysés — ce qui ne prouve pas que l'entreprise n'en verse pas."
              >
                <div className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-gray-500">Rendement</div>
                <div className="text-lg font-semibold tabular-nums text-gray-400 dark:text-gray-500">—</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">dividende non connu</div>
              </div>
            )
          )}

          {/* Titres ÉCHANGÉS lors de la dernière séance : des transactions
              CONCLUES. À ne pas confondre avec « Titres en vente »
              ci-dessous, qui compte des ordres encore EN ATTENTE et
              provient d'un carnet publié à une autre date — d'où la date
              affichée dans les deux libellés. */}
          {tradedStanding && (
            <BannerStat
              label={`Titres échangés${myLiquidityRow?.last_session_date ? ` (${frDate(myLiquidityRow.last_session_date)})` : ''}`}
              value={new Intl.NumberFormat('fr-FR').format(tradedStanding.value)}
              rank={tradedStanding.rank}
              total={tradedStanding.total}
              tone="neutral"
              title={`Actions qui ont RÉELLEMENT changé de mains lors de la séance du ${myLiquidityRow?.last_session_date ?? '—'} : des transactions conclues. Rang 1 = le titre le plus échangé du marché. À ne pas confondre avec « Titres en vente », qui compte des ordres encore en attente. Cliquer pour ouvrir Flux & pression.`}
              onClick={() => setActiveTab('flux')}
            />
          )}

          {/* Titres proposés à la vente au dernier carnet publié : la file
              de vendeurs devant vous si vous vouliez vendre. Rang 1 = le
              plus de titres en attente (ton neutre : ce n'est ni bon ni
              mauvais en soi, cela dépend si l'on achète ou si l'on vend). */}
          {forSaleStanding ? (
            <BannerStat
              label={`Titres en vente${myLiquidityRow?.last_book_date ? ` (${frDate(myLiquidityRow.last_book_date)})` : ''}`}
              value={new Intl.NumberFormat('fr-FR').format(forSaleStanding.value)}
              rank={forSaleStanding.rank}
              total={forSaleStanding.total}
              tone="neutral"
              title={`Actions qui ATTENDENT un acheteur au meilleur prix de vente, d'après le carnet d'ordres publié le soir du ${myLiquidityRow?.last_book_date ?? '—'} : des intentions de vente, pas des transactions. C'est la file de vendeurs devant vous si vous vouliez vendre. Rang 1 = la plus grosse file du marché. Cliquer pour ouvrir le carnet.`}
              onClick={() => setActiveTab('carnet')}
            />
          ) : (
            liquidityRankingQuery.data && (
              <div
                className="rounded-md border border-dashed border-gray-200 px-3 py-1 text-right dark:border-gray-800"
                title="Aucun vendeur en attente au dernier carnet publié, ou aucun carnet disponible pour ce titre."
              >
                <div className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-gray-500">Titres en vente</div>
                <div className="text-lg font-semibold tabular-nums text-gray-400 dark:text-gray-500">—</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">aucun vendeur en attente</div>
              </div>
            )
          )}

          {/* Performance et volatilité SUR LA PÉRIODE choisie en haut de
              page — elles changent donc avec le sélecteur de dates,
              contrairement au rendement et à la liquidité. */}
          {perfStanding && (
            <BannerStat
              label="Perf. période"
              value={`${perfStanding.value > 0 ? '+' : ''}${perfStanding.value}%`}
              rank={perfStanding.rank}
              total={perfStanding.total}
              tone={perfStanding.value > 0 ? 'positive' : perfStanding.value < 0 ? 'negative' : 'neutral'}
              title={`Évolution du cours du ${startDate} au ${endDate} : (dernier cours − premier cours) ÷ premier cours. Rang 1 = la meilleure performance du marché sur cette même période. Change avec le sélecteur de dates ci-dessus. Cliquer pour ouvrir Performance & risque.`}
              onClick={() => setActiveTab('risque')}
            />
          )}

          {volatilityStanding && (
            <BannerStat
              label="Volatilité"
              value={`${volatilityStanding.value}%`}
              rank={volatilityStanding.rank}
              total={volatilityStanding.total}
              tone={volatilityStanding.rank <= Math.ceil(volatilityStanding.total / 3) ? 'warning' : 'neutral'}
              title={`Volatilité totale sur la période : somme des variations de cours enregistrées séance après séance, du ${startDate} au ${endDate}. Mesure l'agitation du titre, pas sa direction. Rang 1 = le titre le plus agité du marché. Cliquer pour ouvrir Performance & risque.`}
              onClick={() => setActiveTab('risque')}
            />
          )}

          {liquidityStanding ? (
            <BannerStat
              label="Liquidité"
              value={`${liquidityStanding.value}/100`}
              rank={liquidityStanding.rank}
              total={liquidityStanding.total}
              tone={liquidityStanding.value >= 70 ? 'positive' : liquidityStanding.value >= 45 ? 'warning' : 'neutral'}
              title={`Facilité à revendre ce titre sans attendre ni brader (score estimé 0-100, couverture ${myLiquidityRow?.coverage_percent ?? '—'}%). Rang 1 = le titre le plus liquide du marché. Cliquer pour ouvrir le détail.`}
              onClick={() => setActiveTab('carnet')}
            />
          ) : (
            liquidityRankingQuery.data && (
              <div
                className="rounded-md border border-dashed border-gray-200 px-3 py-1 text-right dark:border-gray-800"
                title="Pas assez d'historique récent pour calculer un score de liquidité pour ce titre."
              >
                <div className="text-[11px] uppercase tracking-wide text-gray-400 dark:text-gray-500">Liquidité</div>
                <div className="text-lg font-semibold tabular-nums text-gray-400 dark:text-gray-500">—</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">non calculable</div>
              </div>
            )
          )}

          {signalQuery.data && (
            <>
              <div className="text-right">
                <div className="text-lg font-semibold tabular-nums">{signalQuery.data.close_price ?? '—'} FCFA</div>
                <div
                  className={`text-sm tabular-nums ${
                    Number(signalQuery.data.variation_percent) > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : Number(signalQuery.data.variation_percent) < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-gray-500'
                  }`}
                >
                  {signalQuery.data.variation_percent !== null
                    ? `${Number(signalQuery.data.variation_percent) > 0 ? '+' : ''}${Number(signalQuery.data.variation_percent).toFixed(2)}%`
                    : '—'}
                </div>
              </div>
              <div className="flex flex-col items-end gap-0.5">
                <button
                  type="button"
                  onClick={() => setShowSignalHelp(true)}
                  title={`${signalQuery.data.label}${signalQuery.data.signal_date ? ` au ${frDate(signalQuery.data.signal_date)}` : ''}${signalQuery.data.label_start ? ` (au début de la période : ${signalQuery.data.label_start})` : ''} — signal technique calculé à partir des cours passés. Cliquer pour comprendre ce que ça veut dire.`}
                  className={`rounded-full px-3 py-1 text-sm font-semibold ${signalBadgeClass(signalQuery.data.score)}`}
                >
                  {signalQuery.data.label}
                  <span className="ml-1.5 opacity-70" aria-hidden="true">?</span>
                </button>
                {(signalQuery.data.label_start || signalQuery.data.signal_date) && (
                  <span className="text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                    {signalQuery.data.label_start
                      ? `${signalQuery.data.label_start} → ${signalQuery.data.label}`
                      : signalQuery.data.signal_date
                        ? `au ${frDate(signalQuery.data.signal_date)}`
                        : null}
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Sans ces lignes, une tuile absente se confond avec une donnée inexistante. */}
        {(signalQuery.isLoading || signalQuery.error || marketPerfQuery.isLoading || marketPerfQuery.error) && (
          <div className="flex w-full flex-col gap-2">
            <QueryState title="Signal technique" loadingLabel="Chargement du signal technique…" query={signalQuery} />
            <QueryState title="Performance et volatilité" loadingLabel="Chargement de la performance…" query={marketPerfQuery} />
          </div>
        )}
      </div>

      {showSignalHelp && signalQuery.data && (
        <Modal title="Comprendre le signal technique" onClose={() => setShowSignalHelp(false)}>
          <SignalExplanation signal={signalQuery.data} />
        </Modal>
      )}
    </>
  )
}
