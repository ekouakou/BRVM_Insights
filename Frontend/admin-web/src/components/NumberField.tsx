import { useState } from 'react'
import { Input } from './ui'

/**
 * Réglage numérique d'un calcul fait par l'API : la valeur n'est transmise
 * qu'à la sortie du champ ou sur Entrée, pas à chaque chiffre tapé. Une
 * saisie vide ou hors limites revient à la dernière valeur valable.
 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  className = 'w-40',
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min: number
  max?: number
  step?: number | 'any'
  className?: string
}) {
  const [draft, setDraft] = useState(String(value))

  function commit() {
    const parsed = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(parsed) || parsed < min || (max !== undefined && parsed > max)) {
      setDraft(String(value))
      return
    }
    onChange(parsed)
  }

  return (
    <label className={className}>
      <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <Input
        type="number"
        min={min}
        max={max}
        step={step ?? 'any'}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  )
}
