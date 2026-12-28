import { useState } from 'react'

/**
 * Exécute `reset` quand `key` change, pendant le rendu et non dans un effet :
 * l'état de l'entreprise précédente n'est ainsi jamais affiché, même un instant.
 */
export function useResetOnChange(key: unknown, reset: () => void) {
  const [previousKey, setPreviousKey] = useState(key)
  if (previousKey !== key) {
    setPreviousKey(key)
    reset()
  }
}
