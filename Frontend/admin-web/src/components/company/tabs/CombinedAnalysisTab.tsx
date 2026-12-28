import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts'
import type { CombinedAnalysisResult } from '../../../lib/types'
import { AI_MODELS } from '../../../lib/aiModels'
import { Button, Card, ErrorState, InfoPanel, Input, LoadingState, Modal, Select, StarRating } from '../../ui'
import { BoltIcon, IconButton, TrashIcon } from '../../icons'
import { AnalysisHistoryList } from '../../AnalysisHistoryList'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

const INDEX_COLORS: Record<string, string> = {
  'BRVM-COMPOSITE': '#4f46e5',
  'BRVM-30': '#0ea5e9',
  'BRVM-PRESTIGE': '#f59e0b',
  'BRVM-PRINCIPAL': '#10b981',
}
const FALLBACK_COLORS = ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6']

/**
 * Rendu du résultat d'une analyse combinée — extrait en composant pour
 * l'instancier deux fois côte à côte en mode "Comparer 2 analyses".
 */
function CombinedResultView({
  result,
  onRate,
  onDelete,
}: {
  result: CombinedAnalysisResult
  onRate?: (id: number, rating: number) => void
  onDelete?: (id: number) => void
}) {
  if (result.status === 'failed') {
    return <ErrorState message={result.error_message ?? "Échec de l'analyse combinée"} />
  }
  if (!result.analysis) return null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
        <span>
          {result.reports.length} rapport(s), {result.bulletins.length} bulletin(s)
        </span>
        <span className="flex items-center gap-2">
          {result.provider}/{result.model} {result.cached && '· depuis le cache'}
          {onRate && <StarRating value={result.rating} onChange={(rating) => onRate(result.id, rating)} />}
          {onDelete && (
            <IconButton
              title="Supprimer cette analyse"
              tone="danger"
              onClick={() => {
                if (window.confirm('Supprimer définitivement cette analyse ? Cette action est irréversible.')) {
                  onDelete(result.id)
                }
              }}
            >
              <TrashIcon />
            </IconButton>
          )}
        </span>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-gray-500 dark:text-gray-400">Vue d'ensemble</h3>
        <p className="text-sm leading-relaxed text-gray-800 dark:text-gray-200">{result.analysis.combined_overview}</p>
      </div>

      {result.analysis.key_takeaways.length > 0 && (
        <div className="rounded-md border border-gray-300 bg-gray-100 p-3 dark:border-gray-700 dark:bg-gray-800/60">
          <h3 className="mb-1 text-sm font-semibold text-gray-800 dark:text-gray-200">Points clés pour la décision</h3>
          <ul className="list-disc pl-4 text-sm text-gray-800 dark:text-gray-200">
            {result.analysis.key_takeaways.map((k, i) => <li key={i}>{k}</li>)}
          </ul>
        </div>
      )}

      {result.analysis.company_performance_notes.length > 0 && (
        <Card title="Performance par entreprise">
          <div className="flex flex-col gap-3">
            {result.analysis.company_performance_notes.map((n) => (
              <div key={n.company_symbol}>
                <div className="text-sm font-semibold">{n.company_symbol} — {n.company_name}</div>
                <p className="text-sm text-gray-700 dark:text-gray-300">{n.narrative}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {result.chart_data && result.chart_data.index_series.length > 0 && (
        <Card title="Évolution des indices">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="date" type="category" allowDuplicatedCategory={false} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} width={70} />
              <Tooltip />
              <Legend />
              {result.chart_data.index_series.map((serie, i) => (
                <Line
                  key={serie.code}
                  data={serie.data}
                  dataKey="close_value"
                  name={serie.name}
                  stroke={INDEX_COLORS[serie.code] ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length]}
                  dot
                  strokeWidth={2}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </Card>
      )}

      {result.chart_data && result.chart_data.price_series.some((s) => s.data.length >= 2) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {result.chart_data.price_series.filter((s) => s.data.length >= 2).map((serie) => (
            <Card key={serie.company_id} title={`Cours — ${serie.symbol}`}>
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={serie.data}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={70} />
                  <Tooltip />
                  <Line type="monotone" dataKey="close" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          ))}
        </div>
      )}

      <div>
        <h3 className="mb-1 text-sm font-semibold text-gray-500 dark:text-gray-400">Contexte de marché</h3>
        <p className="text-sm leading-relaxed text-gray-800 dark:text-gray-200">{result.analysis.market_context_summary}</p>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-gray-500 dark:text-gray-400">Corrélation entreprise / marché</h3>
        <p className="text-sm leading-relaxed text-gray-800 dark:text-gray-200">{result.analysis.correlation_analysis}</p>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-gray-500 dark:text-gray-400">Chronologie</h3>
        <p className="text-sm leading-relaxed text-gray-800 dark:text-gray-200">{result.analysis.timeline_narrative}</p>
      </div>

      {result.analysis.decision_support_notes.length > 0 && (
        <Card title="Points d'appui à la décision">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {result.analysis.decision_support_notes.map((d) => (
              <div key={d.company_symbol} className="rounded-md border border-gray-200 p-3 dark:border-gray-800">
                <div className="mb-1 text-sm font-semibold">{d.company_symbol}</div>
                <div className="mb-1 text-sm"><span className="font-medium text-emerald-600 dark:text-emerald-400">Bull:</span> {d.bull_case}</div>
                <div className="mb-1 text-sm"><span className="font-medium text-red-600 dark:text-red-400">Bear:</span> {d.bear_case}</div>
                <ul className="mt-1 list-disc pl-4 text-xs text-gray-600 dark:text-gray-400">
                  {d.key_watch_points.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {result.analysis.glossary.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-gray-500 dark:text-gray-400">Glossaire</h3>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {result.analysis.glossary.map((g, i) => (
              <div key={i}><dt className="font-medium">{g.term}</dt><dd className="text-gray-600 dark:text-gray-400">{g.explanation}</dd></div>
            ))}
          </dl>
        </div>
      )}

      {(result.skipped_reports.length > 0 || result.skipped_bulletins.length > 0) && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          {result.skipped_reports.length} rapport(s) et {result.skipped_bulletins.length} bulletin(s) n'ont pas pu être inclus (analyse individuelle en échec).
        </p>
      )}

      <p className="text-xs italic text-gray-400">{result.disclaimer}</p>
    </div>
  )
}

/** Onglet « Analyse combinée » : croise les rapports de l'entreprise affichée avec des bulletins de marché. */
export function CombinedAnalysisTab({
  selectedCompany,
  combinedAnalysis,
}: TabProps & Pick<CompanyDashboardData, 'combinedAnalysis'>) {
  const {
    selectedReports, setSelectedReports,
    selectedBulletinIds,
    showResult, setShowResult,
    setHistoryOverride,
    compareMode, setCompareMode,
    compareLeftId, setCompareLeftId,
    compareRightId, setCompareRightId,
    provider, setProvider,
    model, setModel,
    modelListId,
    reportTypeFilter, setReportTypeFilter,
    bulletinsQuery,
    bulletins,
    eligibleReports,
    selectableReports,
    selectedReportIds,
    allReportsSelected,
    toggleReport,
    toggleAllReports,
    selectableBulletinIds,
    allBulletinsSelected,
    toggleBulletin,
    toggleAllBulletins,
    compareMutation,
    history,
    compareLeft,
    compareRight,
    rateMutation,
    deleteMutation,
    openAnalysis,
    result,
  } = combinedAnalysis

  return (
    <div className="flex flex-col gap-6">
      <InfoPanel>
        <p>
          Croise librement les rapports de <strong>{selectedCompany.name}</strong> avec des bulletins de marché
          (BRVM) dans une même analyse IA — utile pour situer les résultats de l'entreprise dans leur contexte
          de marché (indices, autres entreprises citées) plutôt que de les lire isolément.
        </p>
      </InfoPanel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Rapports sélectionnés">
          <div className="flex flex-col gap-3">
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Type de rapport</span>
              <Select value={reportTypeFilter} onChange={(e) => setReportTypeFilter(e.target.value)}>
                <option value="">Tous les types</option>
                <option value="annuel">Annuel</option>
                <option value="semestriel">Semestriel</option>
                <option value="trimestriel">Trimestriel</option>
                <option value="etats_financiers">États financiers</option>
                <option value="attestation_cac">Attestation CAC</option>
              </Select>
            </label>

            <div className="flex max-h-52 flex-col gap-1 overflow-y-auto rounded-md border border-gray-200 p-2 dark:border-gray-800">
              {eligibleReports.length === 0 && (
                <p className="p-2 text-xs text-gray-500 dark:text-gray-400">
                  {reportTypeFilter
                    ? 'Aucun rapport de ce type avec texte extrait pour cette entreprise.'
                    : 'Aucun rapport avec texte extrait pour cette entreprise.'}
                </p>
              )}
              {eligibleReports.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 rounded border-b border-gray-100 px-2 py-1 text-xs font-medium text-gray-500 dark:border-gray-800 dark:text-gray-400">
                  <input
                    type="checkbox"
                    checked={allReportsSelected}
                    onChange={() => toggleAllReports(selectedCompany.symbol)}
                    disabled={selectableReports.length === 0}
                  />
                  Tout sélectionner / tout désélectionner ({selectableReports.length} avec markdown)
                </label>
              )}
              {eligibleReports.map((r) => {
                const hasMarkdown = r.markdown_status === 'success'
                return (
                  <label
                    key={r.id}
                    className={`flex items-center gap-2 rounded px-2 py-1 text-sm ${
                      hasMarkdown ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800' : 'cursor-not-allowed text-gray-400 dark:text-gray-600'
                    }`}
                    title={hasMarkdown ? undefined : "Pas encore de markdown généré pour ce rapport — indisponible pour l'analyse combinée"}
                  >
                    <input
                      type="checkbox"
                      checked={selectedReportIds.has(r.id)}
                      onChange={() => toggleReport(r, selectedCompany.symbol)}
                      disabled={!hasMarkdown}
                    />
                    <span className="truncate">{r.report_type} — {r.publish_date ?? '?'} — {r.title}</span>
                  </label>
                )
              })}
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">
                Rapports retenus ({selectedReports.length})
              </span>
              <div className="flex flex-wrap gap-1">
                {selectedReports.map((r) => (
                  <span key={r.id} className="inline-flex items-center gap-1 rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                    {r.label}
                    <button type="button" onClick={() => setSelectedReports((prev) => prev.filter((x) => x.id !== r.id))} className="font-bold">×</button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card title="Bulletins sélectionnés">
          {bulletinsQuery.isLoading && <LoadingState />}
          {bulletinsQuery.data && (
            <div className="flex max-h-72 flex-col gap-1 overflow-y-auto rounded-md border border-gray-200 p-2 dark:border-gray-800">
              {bulletins.length === 0 && (
                <p className="p-2 text-xs text-gray-500 dark:text-gray-400">Aucun bulletin avec texte extrait.</p>
              )}
              {bulletins.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 rounded border-b border-gray-100 px-2 py-1 text-xs font-medium text-gray-500 dark:border-gray-800 dark:text-gray-400">
                  <input type="checkbox" checked={allBulletinsSelected} onChange={toggleAllBulletins} disabled={selectableBulletinIds.length === 0} />
                  Tout sélectionner / tout désélectionner ({selectableBulletinIds.length} avec markdown)
                </label>
              )}
              {bulletins.map((b) => {
                const hasMarkdown = b.markdown_status === 'success'
                return (
                  <label
                    key={b.id}
                    className={`flex items-center gap-2 rounded px-2 py-1 text-sm ${
                      hasMarkdown ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800' : 'cursor-not-allowed text-gray-400 dark:text-gray-600'
                    }`}
                    title={hasMarkdown ? undefined : "Pas encore de markdown généré pour ce bulletin — indisponible pour l'analyse combinée"}
                  >
                    <input type="checkbox" checked={selectedBulletinIds.includes(b.id)} onChange={() => toggleBulletin(b.id)} disabled={!hasMarkdown} />
                    <span className="truncate">{b.publish_date} — {b.title}</span>
                  </label>
                )
              })}
            </div>
          )}
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{selectedBulletinIds.length} bulletin(s) retenu(s)</p>
        </Card>
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="w-40">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Fournisseur</span>
            <Select value={provider} onChange={(e) => { setProvider(e.target.value as typeof provider); setModel('') }}>
              <option value="gemini">Gemini</option>
              <option value="anthropic">Anthropic</option>
              <option value="grok">Grok</option>
            </Select>
          </label>
          <label className="w-56">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Modèle (optionnel)</span>
            <Input list={modelListId} value={model} onChange={(e) => setModel(e.target.value)} placeholder="défaut du fournisseur" />
            <datalist id={modelListId}>
              {AI_MODELS[provider].map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </datalist>
          </label>
          <Button onClick={openAnalysis} disabled={selectedReports.length === 0 || selectedBulletinIds.length === 0}>
            <span className="flex items-center gap-2">
              <BoltIcon />
              {`Analyser conjointement (${selectedReports.length} rapport(s), ${selectedBulletinIds.length} bulletin(s))`}
            </span>
          </Button>
        </div>

        <AnalysisHistoryList
          items={history}
          selectedId={result?.id ?? null}
          onSelect={(h) => { setHistoryOverride(h); setShowResult(true) }}
          onRate={(id, rating) => rateMutation.mutate({ id, rating })}
          onDelete={(id) => deleteMutation.mutate(id)}
          preview={(h) => h.analysis?.combined_overview}
          title="Historique des analyses pour cette sélection"
        />

        {history.length >= 2 && (
          <div className="mt-3">
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={compareMode}
                onChange={(e) => {
                  setCompareMode(e.target.checked)
                  if (e.target.checked) {
                    setCompareLeftId((prev) => prev ?? history[0].id)
                    setCompareRightId((prev) => prev ?? history[1].id)
                    setShowResult(true)
                  }
                }}
              />
              Comparer 2 analyses de l'historique côte à côte
            </label>

            {compareMode && (
              <div className="mt-2 flex flex-wrap gap-4">
                <label className="min-w-[220px] flex-1">
                  <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Analyse A</span>
                  <Select value={compareLeftId ?? ''} onChange={(e) => setCompareLeftId(e.target.value ? Number(e.target.value) : null)}>
                    {history.map((h) => (
                      <option key={h.id} value={h.id}>{h.created_at} — {h.provider}/{h.model}</option>
                    ))}
                  </Select>
                </label>
                <label className="min-w-[220px] flex-1">
                  <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Analyse B</span>
                  <Select value={compareRightId ?? ''} onChange={(e) => setCompareRightId(e.target.value ? Number(e.target.value) : null)}>
                    {history.map((h) => (
                      <option key={h.id} value={h.id}>{h.created_at} — {h.provider}/{h.model}</option>
                    ))}
                  </Select>
                </label>
              </div>
            )}
          </div>
        )}
      </div>

      {showResult && (
        <Modal title="Analyse combinée" onClose={() => setShowResult(false)}>
          {compareMutation.isPending && <LoadingState label="Analyse combinée en cours (peut prendre du temps si des éléments n'ont pas encore été analysés individuellement)…" />}
          {compareMutation.isError && <ErrorState message={(compareMutation.error as Error).message} />}

          {compareMode ? (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div>{compareLeft ? <CombinedResultView result={compareLeft} onRate={(id, rating) => rateMutation.mutate({ id, rating })} onDelete={(id) => deleteMutation.mutate(id)} /> : <p className="text-sm text-gray-400">Choisis une analyse A.</p>}</div>
              <div>{compareRight ? <CombinedResultView result={compareRight} onRate={(id, rating) => rateMutation.mutate({ id, rating })} onDelete={(id) => deleteMutation.mutate(id)} /> : <p className="text-sm text-gray-400">Choisis une analyse B.</p>}</div>
            </div>
          ) : (
            result && (
              <div className="flex flex-col gap-4">
                <div className="flex justify-end">
                  <Button variant="secondary" onClick={() => { setHistoryOverride(null); compareMutation.mutate(true) }} disabled={compareMutation.isPending}>
                    Forcer un nouvel appel
                  </Button>
                </div>
                <CombinedResultView result={result} onRate={(id, rating) => rateMutation.mutate({ id, rating })} onDelete={(id) => deleteMutation.mutate(id)} />
              </div>
            )
          )}
        </Modal>
      )}
    </div>
  )
}
