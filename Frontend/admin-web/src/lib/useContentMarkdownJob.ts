import { useEffect, useState } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import {
  contentFormatMarkdown,
  contentFormatMarkdownBatch,
  genericJob,
  type ContentMarkdownBatchResult,
  type ContentTypeName,
} from './ocrClient'

/**
 * Déclenche et suit le formatage markdown via le service Python (bouton
 * "Formater via Python"), pour un item seul ou pour un lot traité en
 * parallèle — même logique répétée à l'identique sur les écrans Rapports,
 * Annonces et Documents, d'où ce hook partagé plutôt que la dupliquer trois
 * fois.
 *
 * `invalidateKeys` : les query keys React Query à invalider une fois la
 * tâche terminée, pour que l'écran relise `markdown_status` depuis la base
 * (le job Python écrit directement dedans — pas de payload à propager ici).
 */
export function useContentMarkdownJob(contentType: ContentTypeName, invalidateKeys: QueryKey[]) {
  const queryClient = useQueryClient()

  const [singleJobId, setSingleJobId] = useState<string | null>(null)
  const [singlePending, setSinglePending] = useState(false)
  const [singleError, setSingleError] = useState<string | null>(null)

  const [batchJobId, setBatchJobId] = useState<string | null>(null)
  const [batchResult, setBatchResult] = useState<ContentMarkdownBatchResult | null>(null)
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null)
  const [batchStatus, setBatchStatus] = useState<string | null>(null)
  const [batchError, setBatchError] = useState<string | null>(null)

  function invalidateAll() {
    invalidateKeys.forEach((key) => queryClient.invalidateQueries({ queryKey: key }))
  }

  useEffect(() => {
    if (!singleJobId) return
    let cancelled = false
    const timer = setInterval(async () => {
      try {
        const job = await genericJob(singleJobId)
        if (cancelled) return
        if (job.status === 'termine' || job.status === 'echec' || job.status === 'annule') {
          clearInterval(timer)
          setSingleJobId(null)
          setSinglePending(false)
          if (job.status === 'echec') setSingleError(job.error ?? 'Échec inconnu')
          invalidateAll()
        }
      } catch {
        clearInterval(timer)
        setSinglePending(false)
      }
    }, 2500)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleJobId])

  useEffect(() => {
    if (!batchJobId) return
    let cancelled = false
    const timer = setInterval(async () => {
      try {
        const job = await genericJob(batchJobId)
        if (cancelled) return
        setBatchStatus(job.status)
        const progress = job.progress as { done?: number; total?: number } | null
        if (progress && typeof progress.done === 'number' && typeof progress.total === 'number') {
          setBatchProgress({ done: progress.done, total: progress.total })
        }
        const result = job.result as ContentMarkdownBatchResult | null
        if (result && Array.isArray(result.items)) setBatchResult(result)
        if (job.status === 'termine' || job.status === 'echec' || job.status === 'annule') {
          clearInterval(timer)
          setBatchJobId(null)
          if (job.status === 'echec') setBatchError(job.error ?? 'Échec inconnu')
          invalidateAll()
        }
      } catch {
        clearInterval(timer)
      }
    }, 2500)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchJobId])

  async function runSingle(id: number) {
    setSingleError(null)
    setSinglePending(true)
    try {
      const r = await contentFormatMarkdown(contentType, id)
      setSingleJobId(r.job_id)
    } catch (e) {
      setSinglePending(false)
      setSingleError((e as Error).message)
    }
  }

  async function runBatch(limit: number, maxWorkers: number) {
    setBatchError(null)
    setBatchResult(null)
    setBatchProgress(null)
    setBatchStatus(null)
    try {
      const r = await contentFormatMarkdownBatch(contentType, limit, maxWorkers)
      if (r.job_id) {
        setBatchJobId(r.job_id)
        setBatchStatus('en_cours')
      } else {
        setBatchStatus(r.message ?? 'rien_a_faire')
      }
    } catch (e) {
      setBatchError((e as Error).message)
    }
  }

  return {
    runSingle,
    singlePending,
    singleError,
    runBatch,
    batchPending: batchJobId !== null,
    batchResult,
    batchProgress,
    batchStatus,
    batchError,
  }
}
