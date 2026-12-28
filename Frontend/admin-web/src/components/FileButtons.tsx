import { useState, type ReactNode } from 'react'
import { downloadProtectedFile, openPdf } from '../lib/files'
import { reportActionError } from '../lib/toast'
import { EyeIcon } from './icons'

const BUTTON_CLASS =
  'inline-flex w-fit items-center gap-2 rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:cursor-wait disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800'

/** Ouvre un PDF protégé dans un nouvel onglet (token en en-tête, jamais dans l'URL). */
export function OpenPdfButton({
  path,
  externalUrl,
  className = BUTTON_CLASS,
  children = (
    <>
      <EyeIcon /> Ouvrir le PDF original
    </>
  ),
}: {
  path: string
  externalUrl?: string | null
  className?: string
  children?: ReactNode
}) {
  const [pending, setPending] = useState(false)
  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={() => {
        setPending(true)
        openPdf(path, externalUrl).catch(reportActionError).finally(() => setPending(false))
      }}
    >
      {children}
    </button>
  )
}

/** Télécharge un fichier protégé, avec un libellé d'attente pendant le transfert. */
export function DownloadButton({
  path,
  filename,
  pendingLabel = 'Téléchargement…',
  children,
}: {
  path: string
  filename: string
  pendingLabel?: string
  children: ReactNode
}) {
  const [pending, setPending] = useState(false)
  return (
    <button
      type="button"
      className={BUTTON_CLASS}
      disabled={pending}
      onClick={() => {
        setPending(true)
        downloadProtectedFile(path, filename).catch(reportActionError).finally(() => setPending(false))
      }}
    >
      {pending ? pendingLabel : children}
    </button>
  )
}
