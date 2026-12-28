import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import { errorMessage } from '../lib/toast'
import type { FactorExposure, FactorPressure, MarketFactor, MarketNewsItem } from '../lib/types'
import { Button, Card, ErrorState, LoadingState, Modal } from './ui'

const PRESSURE: Record<FactorPressure, { label: string; className: string }> = {
  favorable: { label: '▲ Vent porteur', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  defavorable: { label: '▼ Vent contraire', className: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
  a_surveiller: { label: '● À surveiller', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  neutre: { label: 'Stable', className: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300' },
  inconnu: { label: '—', className: 'text-gray-400 dark:text-gray-500' },
}

const ROLE_LABELS: Record<FactorExposure['role'], string> = {
  revenu: 'Prix de vente',
  cout: 'Coût',
  economie: 'Environnement',
}

/** Par où le facteur touche la société : ce qu'elle vend, ce qu'elle achète, ou l'économie où elle opère. */
export function FactorRole({ role }: { role: FactorExposure['role'] }) {
  return <>{ROLE_LABELS[role]}</>
}

const SOURCE_LABELS: Record<string, string> = { sika_finance: 'Sika Finance', financial_afrik: 'Financial Afrik', sika_communique: 'Communiqué de la société' }

export function PressureBadge({ pressure }: { pressure: FactorPressure }) {
  const { label, className } = PRESSURE[pressure]
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>{label}</span>
}

/** Ce que les cours ont réellement fait face au facteur : sans cela, l'exposition reste une hypothèse. */
export function ObservedLink({ exposure }: { exposure: FactorExposure }) {
  const best = exposure.best_correlation
  if (!best || exposure.best_lag === null) {
    return <span className="text-gray-400 dark:text-gray-500">Historique trop court</span>
  }
  if (!best.significant) {
    return <span className="text-gray-500 dark:text-gray-400">Aucun lien net ({best.n} mois)</span>
  }
  const expected = exposure.direction === 0 || Math.sign(best.r) === exposure.direction
  return (
    <span title={`Corrélation ${fmt(best.r)} entre la variation mensuelle du titre et celle du facteur, sur ${best.n} mois`}>
      {best.r > 0 ? 'Suit le facteur' : 'Évolue à l’inverse'} ({fmt(best.r)}
      {exposure.best_lag > 0 ? `, ${exposure.best_lag} mois après` : ''})
      {!expected && <span className="block text-xs text-amber-700 dark:text-amber-400">Contraire au sens attendu</span>}
    </span>
  )
}

/** Lien vers l'onglet Actualité, déjà filtré sur une société ou un facteur ; le nombre évite d'ouvrir une liste vide. */
export function NewsLink({ filter, value, count, label = 'Actualité' }: { filter: 'company' | 'factor'; value: string; count: number; label?: string }) {
  if (count === 0) {
    return <span className="whitespace-nowrap text-gray-400 dark:text-gray-500" title="Aucun article relevé pour l'instant">{label} (0)</span>
  }
  return (
    <Link to={`/market-factors?tab=actualite&${filter}=${encodeURIComponent(value)}`} className="whitespace-nowrap underline underline-offset-2">
      {label} ({count})
    </Link>
  )
}

/** Courbe mensuelle d'un facteur, en FCFA pour une matière première : c'est ce que paie ou encaisse une société de la zone. */
export function FactorChart({ factor }: { factor: MarketFactor }) {
  const inXof = factor.category === 'matiere_premiere'
  const data = factor.series.filter((p) => !inXof || p.value_xof !== null)
  const unit = inXof ? `FCFA${factor.unit.replace('USD', '')}` : factor.unit
  return (
    <Card title={`${factor.name} — moyenne mensuelle, en ${unit}`}>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data}>
          <CartesianGrid vertical={false} className="stroke-gray-200 dark:stroke-gray-800" />
          <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={40} />
          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={70} tickFormatter={(v) => fmt(Number(v), 0)} />
          <Tooltip formatter={(value) => [`${fmt(Number(value))} ${unit}`, factor.name]} />
          <Line type="linear" dataKey={inXof ? 'value_xof' : 'value'} name={factor.name} stroke="var(--chart-1)" dot={false} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </Card>
  )
}

/** Date d'un article ; l'heure n'est affichée que si la source la donne. */
function newsDate(iso: string | null) {
  if (!iso) return ''
  const time = iso.slice(11, 16)
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}${time && time !== '00:00' ? ` ${time}` : ''}`
}

export function NewsList({ items, emptyLabel }: { items: MarketNewsItem[]; emptyLabel: string }) {
  const [openId, setOpenId] = useState<number | null>(null)
  if (items.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">{emptyLabel}</p>
  const open = items.find((item) => item.id === openId)
  return (
    <>
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:items-baseline sm:gap-3">
            <span className="w-32 shrink-0 tabular-nums text-gray-500 dark:text-gray-400">{newsDate(item.published_at)}</span>
            <span className="min-w-0 flex-1">
              <a href={item.url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">
                {item.title}
              </a>
              <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{SOURCE_LABELS[item.source] ?? item.source}</span>
              {/* La copie reste lisible même si le site retire l'article. */}
              {item.has_content ? (
                <button type="button" className="ml-2 text-xs text-blue-700 underline underline-offset-2 dark:text-blue-400" onClick={() => setOpenId(item.id)}>
                  {item.is_partial ? 'Lire l’extrait enregistré' : 'Lire la copie enregistrée'}
                </button>
              ) : item.content_status === 'echec' ? (
                <button type="button" className="ml-2 text-xs text-gray-500 underline underline-offset-2 dark:text-gray-400" onClick={() => setOpenId(item.id)}>
                  Texte non récupéré — le saisir
                </button>
              ) : item.content_status === 'en_attente' ? (
                <button type="button" className="ml-2 text-xs text-gray-500 underline underline-offset-2 dark:text-gray-400" onClick={() => setOpenId(item.id)}>
                  Copie en attente
                </button>
              ) : null}
            </span>
            <span className="flex shrink-0 flex-wrap gap-1">
              {item.symbols.map((symbol) => (
                <span key={symbol} className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                  {symbol}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {open && <ArticleModal item={open} onClose={() => setOpenId(null)} />}
    </>
  )
}

interface RefetchResult {
  result: { ok: boolean; message: string; needs_confirmation?: boolean }
  article: MarketNewsItem
}

const textareaClass =
  'w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:focus:border-gray-300'

/**
 * Copie d'un article gardée par l'application (api_market_factors.php, action 'article').
 * Elle se corrige à la main (texte complet d'un article réservé aux abonnés,
 * relevé mal découpé), se relève à nouveau sur le site, et ses sociétés
 * rattachées se modifient.
 */
function ArticleModal({ item, onClose }: { item: MarketNewsItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const queryKey = ['market-news-article', item.id]
  const query = useQuery({
    queryKey,
    queryFn: () => callApi<MarketNewsItem>('api_market_factors.php', 'article', { id: item.id }),
    staleTime: Infinity,
  })
  const [draft, setDraft] = useState<{ content: string; partial: boolean; symbols: string } | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  // Après un changement : la copie affichée est à jour tout de suite, et les listes d'articles se rechargent.
  const applied = (article: MarketNewsItem) => {
    queryClient.setQueryData(queryKey, article)
    void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'market-news-article' })
  }

  const saveMutation = useMutation({
    mutationFn: (state: { content: string; partial: boolean; symbols: string }) =>
      callApi<MarketNewsItem>('api_market_factors.php', 'article_update', {
        id: item.id,
        content: state.content,
        is_partial: state.partial,
        symbols: state.symbols.split(/[\s,;]+/).map((symbol) => symbol.trim().toUpperCase()).filter((symbol) => symbol !== ''),
      }),
    onSuccess: (article) => {
      applied(article)
      setDraft(null)
      setNotice({ ok: true, text: 'Texte enregistré.' })
    },
    onError: (e) => setNotice({ ok: false, text: errorMessage(e) }),
  })

  const refetchMutation = useMutation({
    mutationFn: (overwriteManual: boolean) => callApi<RefetchResult>('api_market_factors.php', 'article_refetch', { id: item.id, overwrite_manual: overwriteManual }),
    onSuccess: ({ result, article }) => {
      // Texte corrigé à la main : le serveur demande une confirmation avant de le remplacer.
      if (result.needs_confirmation) {
        if (window.confirm('Ce texte a été corrigé à la main. Le remplacer par ce que le site publie aujourd’hui ?')) refetchMutation.mutate(true)
        return
      }
      applied(article)
      setNotice({ ok: result.ok, text: result.ok ? `Nouveau relevé : ${result.message}.` : result.message })
    },
    onError: (e) => setNotice({ ok: false, text: errorMessage(e) }),
  })

  const article = query.data
  const symbols = article?.symbols ?? item.symbols
  const partial = article?.is_partial ?? item.is_partial
  const busy = saveMutation.isPending || refetchMutation.isPending

  return (
    <Modal title={item.title} onClose={onClose}>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {SOURCE_LABELS[item.source] ?? item.source}
        {item.published_at ? ` — publié le ${newsDate(item.published_at)}` : ''}
        {article?.content_stored_at ? ` — copie enregistrée le ${article.content_stored_at.slice(0, 10)}` : ''}
        {article?.is_manual ? ` — corrigée à la main${article.content_updated_at ? ` le ${article.content_updated_at.slice(0, 10)}` : ''}` : ''}
        {symbols.length > 0 ? ` — ${symbols.join(', ')}` : ''}
      </p>
      {partial && !draft && (
        <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Article réservé aux abonnés du site : seul l'extrait public a pu être enregistré. Si tu as accès au texte complet, colle-le avec « Modifier le texte ».
        </p>
      )}
      {notice && <p role="status" className={`mt-2 text-sm ${notice.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{notice.text}</p>}

      <div className="mt-3">
        {query.isLoading && <LoadingState label="Chargement de l'article…" />}
        {query.isError && <ErrorState message={errorMessage(query.error)} />}

        {article && draft && (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setNotice(null); saveMutation.mutate(draft) }}>
            <label>
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Texte de l'article (une ligne vide entre deux paragraphes)</span>
              <textarea className={textareaClass} rows={16} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.partial} onChange={(e) => setDraft({ ...draft, partial: e.target.checked })} />
              Ce texte n'est qu'un extrait de l'article
            </label>
            <label>
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Sociétés rattachées (codes séparés par des virgules, ex. SNTS, ORAC)</span>
              <input className={textareaClass} value={draft.symbols} onChange={(e) => setDraft({ ...draft, symbols: e.target.value })} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || draft.content.trim() === ''}>{saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer le texte'}</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => { setDraft(null); setNotice(null) }}>Annuler</Button>
            </div>
          </form>
        )}

        {article && !draft && (
          <>
            {!article.content && <p className="text-sm text-gray-500 dark:text-gray-400">Aucun texte enregistré pour cet article{article.content_error ? ` (${article.content_error})` : ''}.</p>}
            {article.content && (
              <div className="flex flex-col gap-3 text-sm leading-relaxed">
                {article.content.split(/\n{2,}/).map((paragraph, index) => (
                  <p key={index} className="whitespace-pre-wrap">{paragraph}</p>
                ))}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => { setNotice(null); setDraft({ content: article.content ?? '', partial: article.is_partial ?? false, symbols: article.symbols.join(', ') }) }}>
                {article.content ? 'Modifier le texte' : 'Saisir le texte'}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => { setNotice(null); refetchMutation.mutate(false) }}>
                {refetchMutation.isPending ? 'Relevé en cours…' : 'Relever à nouveau sur le site'}
              </Button>
            </div>
          </>
        )}
      </div>
      <p className="mt-4 text-xs">
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Ouvrir l'article sur le site d'origine</a>
      </p>
    </Modal>
  )
}
