import { Link, useLocation } from 'react-router-dom'

export function NotFound() {
  const { pathname } = useLocation()
  return (
    <div className="flex flex-col items-start gap-3">
      <h2 className="text-xl font-semibold">Page introuvable</h2>
      <p className="break-all text-sm text-gray-500 dark:text-gray-400">
        L'adresse <code>{pathname}</code> ne correspond à aucun écran.
      </p>
      <Link to="/" className="text-sm font-medium text-gray-700 underline dark:text-gray-200">
        Retour à la vue d'ensemble
      </Link>
    </div>
  )
}
