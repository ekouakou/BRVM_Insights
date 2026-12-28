import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './apiClient'

const { ApiError, SESSION_EXPIRED_EVENT, callApi, fetchProtectedFile, getToken, setToken, uploadFile } = api

const fetchMock = vi.fn<typeof fetch>()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const onExpired = vi.fn()

beforeEach(() => {
  localStorage.clear()
  fetchMock.mockReset()
  onExpired.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
  return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
})

const sentHeaders = () => new Headers(fetchMock.mock.calls[0][1]?.headers)

describe('callApi', () => {
  it('envoie action, paramètres et token en en-tête, et renvoie data', async () => {
    setToken('secret')
    fetchMock.mockResolvedValue(json({ success: true, data: [1] }))
    await expect(callApi('api_x.php', 'list', { page: 2 })).resolves.toEqual([1])
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://api.test/api_x.php')
    expect(JSON.parse(String(init?.body))).toEqual({ action: 'list', page: 2 })
    expect(sentHeaders().get('X-Auth-Token')).toBe('secret')
  })

  it('remonte le message et le statut du serveur', async () => {
    fetchMock.mockResolvedValue(json({ success: false, message: 'Interdit' }, 400))
    await expect(callApi('api_x.php', 'list')).rejects.toMatchObject({ message: 'Interdit', status: 400 })
  })

  it('explique une réponse non JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 500 }))
    await expect(callApi('api_x.php', 'list')).rejects.toThrow('Réponse invalide du serveur')
  })

  it('401 : vide le token et signale la session expirée', async () => {
    setToken('vieux')
    fetchMock.mockResolvedValue(json({ success: false, message: 'x' }, 401))
    await expect(callApi('api_x.php', 'list')).rejects.toBeInstanceOf(ApiError)
    expect(getToken()).toBeNull()
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it('401 à la connexion : message du serveur, sans session expirée', async () => {
    fetchMock.mockResolvedValue(json({ success: false, message: 'Identifiants invalides' }, 401))
    await expect(callApi('api_auth.php', 'login')).rejects.toMatchObject({ message: 'Identifiants invalides', status: 401 })
    expect(onExpired).not.toHaveBeenCalled()
  })
})

it('uploadFile envoie le fichier en multipart avec le token, et gère le 401', async () => {
  setToken('secret')
  fetchMock.mockResolvedValueOnce(json({ success: true, data: { id: 1 } }))
  const file = new File(['x'], 'a.pdf')
  await uploadFile('api_x.php', 'upload', file, { id: 3 })
  const body = fetchMock.mock.calls[0][1]?.body as FormData
  expect([body.get('action'), body.get('id'), (body.get('file') as File).name]).toEqual(['upload', '3', 'a.pdf'])
  expect(sentHeaders().get('X-Auth-Token')).toBe('secret')
  expect(sentHeaders().has('Content-Type')).toBe(false)

  fetchMock.mockResolvedValueOnce(json({}, 401))
  await expect(uploadFile('api_x.php', 'upload', file)).rejects.toMatchObject({ status: 401 })
  expect(onExpired).toHaveBeenCalledOnce()
})

describe('fichiers protégés', () => {
  it('aucun chemin de fichier ne contient le token', () => {
    setToken('secret')
    const paths = [
      api.reportFilePath(1), api.bulletinFilePath(1), api.companyDocumentFilePath(1), api.announcementFilePath(1), api.DB_DUMP_PATH,
      api.statementTemplatePath('bilan', 2, { reportId: 1, companyId: 2, reportIds: [3, 4] }),
    ]
    for (const path of paths) expect(path).not.toMatch(/token|secret/)
    expect(paths.at(-1)).toContain('prefill_report_ids=3,4')
  })

  it('envoie le token en en-tête et lit le nom du fichier', async () => {
    setToken('secret')
    fetchMock.mockResolvedValue(new Response('%PDF', { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="r.pdf"' } }))
    const file = await fetchProtectedFile('api_reports.php?action=download&id=1')
    expect(file?.filename).toBe('r.pdf')
    expect(await file?.blob.text()).toBe('%PDF')
    expect(sentHeaders().get('X-Auth-Token')).toBe('secret')
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('secret')
  })

  it.each([
    ['JSON en HTTP 200', json({ success: false, message: 'PDF non téléchargé' }), 'PDF non téléchargé'],
    ['texte brut 404', new Response('Rapport non trouvé', { status: 404 }), 'Rapport non trouvé'],
    ['page HTML 500', new Response('<html>boom</html>', { status: 500 }), 'Fichier indisponible (HTTP 500)'],
  ])('traite une erreur %s comme une erreur, pas comme un fichier', async (_label, response, message) => {
    fetchMock.mockResolvedValue(response)
    await expect(fetchProtectedFile('x')).rejects.toThrow(message)
  })

  it('401 : signale la session expirée', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    await expect(fetchProtectedFile('x')).rejects.toMatchObject({ status: 401 })
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it('renvoie null quand le serveur redirige vers la source', async () => {
    fetchMock.mockResolvedValue({ type: 'opaqueredirect', status: 0, ok: false } as Response)
    await expect(fetchProtectedFile('x')).resolves.toBeNull()
  })
})
