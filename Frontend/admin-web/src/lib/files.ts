import { fetchProtectedFile } from './apiClient'
import { triggerBlobDownload } from './download'
import { reportActionError } from './toast'

type ExternalUrl = string | null | undefined | (() => Promise<string | null | undefined>)

const REVOKE_DELAY_MS = 60_000

async function resolveExternalUrl(externalUrl: ExternalUrl): Promise<string> {
  const url = typeof externalUrl === 'function' ? await externalUrl() : externalUrl
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error("Ce PDF n'a pas de copie sur le serveur et son adresse d'origine est inconnue.")
  }
  return url
}

/**
 * Ouvre un PDF protégé dans un nouvel onglet. À appeler directement dans le
 * gestionnaire de clic : l'onglet est créé AVANT le premier await, sinon le
 * navigateur le traite comme un pop-up et le bloque.
 *
 * `externalUrl` : adresse d'origine (brvm.org), utilisée quand le serveur n'a
 * pas de copie locale.
 */
export async function openPdf(path: string, externalUrl?: ExternalUrl): Promise<void> {
  const tab = window.open('', '_blank')
  if (tab) {
    tab.opener = null
    tab.document.title = 'Chargement du PDF…'
    tab.document.body.textContent = 'Chargement du PDF…'
  }

  try {
    const file = await fetchProtectedFile(path)
    if (!file) {
      const url = await resolveExternalUrl(externalUrl)
      if (!tab) throw new Error('Ouverture bloquée par le navigateur — autorise les pop-ups pour ce site.')
      tab.location.replace(url)
      return
    }
    // Type imposé : quoi que renvoie le serveur, ce contenu ne doit jamais
    // être interprété comme du HTML dans l'origine de l'application.
    const pdf = new Blob([file.blob], { type: 'application/pdf' })
    if (!tab) {
      triggerBlobDownload(file.filename ?? 'document.pdf', pdf)
      return
    }
    const url = URL.createObjectURL(pdf)
    tab.location.replace(url)
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
  } catch (error) {
    tab?.close()
    throw error
  }
}

/** Télécharge un fichier protégé ; `fallbackName` sert quand le serveur n'expose pas Content-Disposition (CORS). */
export async function downloadProtectedFile(path: string, fallbackName: string): Promise<void> {
  const file = await fetchProtectedFile(path)
  if (!file) throw new Error('Fichier indisponible sur le serveur.')
  triggerBlobDownload(file.filename ?? fallbackName, file.blob)
}

/** Modèle CSV d'états financiers, depuis un clic : l'échec éventuel s'affiche en message global. */
export function downloadTemplate(path: string, fallbackName: string) {
  downloadProtectedFile(path, fallbackName).catch(reportActionError)
}
