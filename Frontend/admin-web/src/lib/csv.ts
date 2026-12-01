import { triggerDownload } from './download'

/**
 * Export CSV générique côté client (sans aller-retour serveur) — point-
 * virgule comme séparateur (Excel FR l'ouvre nativement sans assistant
 * d'import) et BOM UTF-8 pour que les accents s'affichent correctement.
 */
export function downloadCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const escape = (v: string | number | null | undefined): string => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [headers.map(escape).join(';'), ...rows.map((row) => row.map(escape).join(';'))]
  triggerDownload(filename, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8;')
}
