const API_BASE_URL = import.meta.env.VITE_API_BASE_URL as string
const TOKEN_STORAGE_KEY = 'brvm_admin_token'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY)
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token)
}

export function clearToken() {
  localStorage.removeItem(TOKEN_STORAGE_KEY)
}

/** Nom de l'événement DOM émis quand une requête échoue en 401, pour que AuthContext resynchronise son état. */
export const SESSION_EXPIRED_EVENT = 'brvm:session-expired'

/**
 * Un 401 peut arriver longtemps après le login initial (token expiré côté
 * serveur), bien après le montage de AuthContext : son state React ne le
 * saurait jamais sans ce signal, et ProtectedRoute continuerait de laisser
 * passer l'utilisateur vers des écrans qui échoueraient silencieusement.
 */
function handleUnauthorized(): never {
  clearToken()
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  throw new ApiError('Session expirée, reconnecte-toi', 401)
}

/**
 * Chemins des fichiers protégés (PDF, dump SQL, modèles CSV). Aucun token
 * ici : une URL finit dans l'historique du navigateur, les journaux Apache et
 * l'en-tête Referer. Ces chemins se consomment via lib/files.ts, qui envoie
 * le token dans l'en-tête X-Auth-Token comme callApi().
 */
export const reportFilePath = (reportId: number) => `api_reports.php?action=download&id=${reportId}`
export const bulletinFilePath = (bulletinId: number) => `api_bulletins.php?action=download&id=${bulletinId}`
export const companyDocumentFilePath = (documentId: number) => `api_company_documents.php?action=download&id=${documentId}`
export const announcementFilePath = (announcementId: number) => `api_issuer_announcements.php?action=download&id=${announcementId}`

/** Dump complet de la base (voir RESET_DATABASE.md). */
export const DB_DUMP_PATH = 'api_db_dump.php?action=download'

/**
 * Une réponse non-JSON (page d'erreur HTML) arrive surtout quand MAMP coupe
 * la connexion après 30s d'inactivité côté client (mod_fastcgi) alors que le
 * script PHP continue de tourner côté serveur — voir GUIDE.md. Le traitement
 * a pu réussir malgré tout : on le signale plutôt que de laisser passer une
 * erreur de parsing JSON brute.
 */
async function parseJsonBody(response: Response): Promise<{ success: boolean; data?: unknown; message?: string }> {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiError(
      "Réponse invalide du serveur (délai probablement dépassé). Le traitement a pu tout de même se terminer côté serveur — recharge la liste pour vérifier avant de réessayer.",
      response.status,
    )
  }
}

/** Modèle de saisie (CSV) d'un format d'état financier — à télécharger via lib/files.ts. */
export function statementTemplatePath(
  statementType: string | null,
  rows = 5,
  prefill?: { reportId?: number; companyId?: number; reportIds?: number[] },
): string {
  // `rows` = nombre de lignes vierges préparées, une par état à saisir.
  const parts = [`action=import_template`, `rows=${rows}`]
  if (statementType) parts.push(`statement_type=${encodeURIComponent(statementType)}`)
  // Pré-remplissage depuis les analyses IA : le fichier arrive déjà rempli,
  // à vérifier puis réimporter.
  if (prefill?.reportId) parts.push(`prefill_report_id=${prefill.reportId}`)
  if (prefill?.companyId) parts.push(`prefill_company_id=${prefill.companyId}`)
  if (prefill?.reportIds?.length) parts.push(`prefill_report_ids=${prefill.reportIds.join(',')}`)
  return `api_financial_statements.php?${parts.join('&')}`
}

function authHeaders(): Record<string, string> {
  const token = getToken()
  return token ? { 'X-Auth-Token': token } : {}
}

/**
 * Appels simultanés au serveur, au plus. Un écran chargé peut demander 50
 * réponses d'un coup, et l'export du dossier davantage : envoyées toutes
 * ensemble, elles saturent un hébergement mutualisé (erreurs 503, délais
 * dépassés). Les suivantes attendent leur tour, dans l'ordre d'arrivée.
 */
export const MAX_CONCURRENT_CALLS = 6
let running = 0
const waiting: (() => void)[] = []

async function queued<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT_CALLS) await new Promise<void>((resolve) => waiting.push(resolve))
  running++
  try {
    return await task()
  } finally {
    running--
    waiting.shift()?.()
  }
}

/**
 * Chaque endpoint PHP suit la même convention : POST JSON {action, ...params}
 * -> {success, data?, message?}. On centralise ça ici, avec le header
 * X-Auth-Token (pas "Authorization", voir class/AuthGuard.php côté backend).
 */
export async function callApi<T = unknown>(
  endpoint: string,
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const response = await queued(() =>
    fetch(`${API_BASE_URL}/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ action, ...params }),
    }),
  )

  // Un 401 à la connexion signifie « identifiants invalides », pas « session
  // expirée » : on laisse passer le message du serveur.
  const isLogin = endpoint === 'api_auth.php' && action === 'login'
  if (response.status === 401 && !isLogin) handleUnauthorized()

  const body = await parseJsonBody(response)

  if (!body.success) {
    throw new ApiError(body.message ?? 'Erreur inconnue', response.status)
  }

  return body.data as T
}

/**
 * Récupère un fichier protégé. `redirect: 'manual'` : sans copie locale, le
 * serveur redirige vers brvm.org, que fetch ne peut pas suivre (pas de CORS)
 * — on renvoie alors null et l'appelant ouvre lui-même l'URL source.
 */
export async function fetchProtectedFile(path: string): Promise<{ blob: Blob; filename: string | null } | null> {
  const response = await fetch(`${API_BASE_URL}/${path}`, { headers: authHeaders(), redirect: 'manual' })

  if (response.type === 'opaqueredirect') return null
  if (response.status === 401) handleUnauthorized()

  // Les erreurs arrivent en JSON {success:false} (parfois en HTTP 200) ou en
  // texte brut : ne jamais les enregistrer comme si c'était le fichier.
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.ok || contentType.includes('application/json')) {
    const text = await response.text()
    let message = text.length > 0 && text.length < 200 && !text.includes('<') ? text : `Fichier indisponible (HTTP ${response.status})`
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? message
    } catch {
      // Corps non JSON : le message ci-dessus convient.
    }
    throw new ApiError(message, response.status)
  }

  const match = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')
  return { blob: await response.blob(), filename: match?.[1] ?? null }
}

/**
 * Variante de callApi() pour les actions qui envoient un fichier (multipart/
 * form-data au lieu de JSON) — ex: remplacement manuel d'un PDF de rapport.
 * Ne pas fixer Content-Type soi-même : le navigateur doit poser la boundary.
 */
export async function uploadFile<T = unknown>(
  endpoint: string,
  action: string,
  file: File,
  params: Record<string, string | number> = {},
): Promise<T> {
  const formData = new FormData()
  formData.append('action', action)
  formData.append('file', file)
  Object.entries(params).forEach(([key, value]) => formData.append(key, String(value)))

  const response = await fetch(`${API_BASE_URL}/${endpoint}`, {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
  })

  if (response.status === 401) handleUnauthorized()

  const body = await parseJsonBody(response)

  if (!body.success) {
    throw new ApiError(body.message ?? 'Erreur inconnue', response.status)
  }

  return body.data as T
}
