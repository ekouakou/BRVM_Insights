import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchProtectedFile } from './apiClient'
import { triggerBlobDownload } from './download'
import { downloadProtectedFile, openPdf } from './files'

vi.mock('./apiClient', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchProtectedFile: vi.fn() }))
vi.mock('./download', () => ({ triggerBlobDownload: vi.fn() }))

function fakeTab() {
  return { opener: {}, document: { title: '', body: { textContent: '' } }, location: { replace: vi.fn() }, close: vi.fn() }
}
const stubOpen = (tab: ReturnType<typeof fakeTab> | null) => vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window | null)
const file = { blob: new Blob(['<script>'], { type: 'text/html' }), filename: null }

beforeEach(() => {
  vi.mocked(fetchProtectedFile).mockReset()
  vi.mocked(triggerBlobDownload).mockReset()
  URL.createObjectURL = vi.fn(() => 'blob:pdf')
  URL.revokeObjectURL = vi.fn()
})

describe('openPdf', () => {
  it('ouvre l’onglet avant la réponse du serveur, puis y charge un PDF', async () => {
    vi.useFakeTimers()
    const tab = fakeTab()
    const open = stubOpen(tab)
    vi.mocked(fetchProtectedFile).mockResolvedValue(file)
    const done = openPdf('x')
    expect(open).toHaveBeenCalledOnce()
    await done
    expect(tab.opener).toBeNull()
    expect(tab.location.replace).toHaveBeenCalledWith('blob:pdf')
    expect(vi.mocked(URL.createObjectURL).mock.calls[0][0]).toHaveProperty('type', 'application/pdf')
    vi.advanceTimersByTime(60_000)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf')
    vi.useRealTimers()
  })

  it('ferme l’onglet et remonte l’erreur en cas d’échec', async () => {
    const tab = fakeTab()
    stubOpen(tab)
    vi.mocked(fetchProtectedFile).mockRejectedValue(new Error('Rapport non trouvé'))
    await expect(openPdf('x')).rejects.toThrow('Rapport non trouvé')
    expect(tab.close).toHaveBeenCalled()
  })

  it('sans copie locale, ouvre l’adresse d’origine — http(s) uniquement', async () => {
    const tab = fakeTab()
    stubOpen(tab)
    vi.mocked(fetchProtectedFile).mockResolvedValue(null)
    await openPdf('x', async () => 'https://www.brvm.org/a.pdf')
    expect(tab.location.replace).toHaveBeenCalledWith('https://www.brvm.org/a.pdf')
    await expect(openPdf('x', 'javascript:alert(1)')).rejects.toThrow("adresse d'origine")
  })

  it('télécharge le PDF si le navigateur bloque l’onglet', async () => {
    stubOpen(null)
    vi.mocked(fetchProtectedFile).mockResolvedValue(file)
    await openPdf('x')
    expect(triggerBlobDownload).toHaveBeenCalledWith('document.pdf', expect.any(Blob))
  })
})

it('downloadProtectedFile préfère le nom donné par le serveur', async () => {
  vi.mocked(fetchProtectedFile).mockResolvedValueOnce({ ...file, filename: 'serveur.csv' }).mockResolvedValueOnce(file)
  await downloadProtectedFile('x', 'defaut.csv')
  await downloadProtectedFile('x', 'defaut.csv')
  expect(vi.mocked(triggerBlobDownload).mock.calls.map(([name]) => name)).toEqual(['serveur.csv', 'defaut.csv'])
})
