import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Ne monte son contenu que lorsqu'il approche de la zone visible : un bloc
 * lourd placé loin sous l'écran ne coûte rien tant qu'on n'y descend pas.
 * `minHeight` réserve sa place pour que la page ne saute pas à son arrivée.
 */
export function LazyMount({ children, minHeight = 200 }: { children: ReactNode; minHeight?: number }) {
  // Sans IntersectionObserver (tests, vieux navigateur) : affichage immédiat.
  const [mounted, setMounted] = useState(() => typeof IntersectionObserver === 'undefined')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mounted || !ref.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setMounted(true)
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [mounted])
  if (mounted) return <>{children}</>
  return <div ref={ref} style={{ minHeight }} aria-hidden="true" />
}
