/** Déclenche le téléchargement d'un contenu texte généré côté client (CSV, Markdown...), sans aller-retour serveur. */
export function triggerDownload(filename: string, content: string, mime: string) {
  triggerBlobDownload(filename, new Blob([content], { type: mime }))
}

export function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // Différé : révoquée tout de suite, l'URL peut disparaître avant que le
  // navigateur ait commencé à lire un gros fichier.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
