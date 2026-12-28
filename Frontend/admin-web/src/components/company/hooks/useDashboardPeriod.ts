import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import { daysAgoIso, todayIso } from '../../../lib/format'
import type { RecentTradingDates } from '../../../lib/types'

/** Période commune à tous les onglets : par défaut, les 3 dernières séances réelles. */
export function useDashboardPeriod() {
  // Valeur de repli le temps que recentTradingDatesQuery ci-dessous réponde
  // (voir l'effet plus bas) — remplacée par les 3 derniers jours de
  // cotation RÉELS dès que connus (voir Quotes.tsx pour le détail : un
  // calcul calendaire "aujourd'hui - N jours" se trompe dès qu'un jour
  // férié tombe dans la fenêtre, constaté en base).
  const [startDate, setStartDate] = useState(daysAgoIso(7))
  const [endDate, setEndDate] = useState(todayIso())

  // Calendrier de bourse réel (marché entier, pas par entreprise) pour fixer
  // par défaut la période sur les 3 derniers jours de cotation — voir
  // api_quotes.php::getRecentTradingDates().
  const recentTradingDatesQuery = useQuery({
    queryKey: ['recent-trading-dates'],
    queryFn: () => callApi<RecentTradingDates>('api_quotes.php', 'recent_trading_dates', { count: 3 }),
  })
  // N'applique la période par défaut qu'une seule fois au chargement — ne
  // doit jamais écraser un choix de date fait ensuite par l'utilisateur.
  const appliedDefaultPeriod = useRef(false)
  useEffect(() => {
    if (!appliedDefaultPeriod.current && recentTradingDatesQuery.data?.start_date) {
      setStartDate(recentTradingDatesQuery.data.start_date)
      setEndDate(recentTradingDatesQuery.data.end_date ?? todayIso())
      appliedDefaultPeriod.current = true
    }
  }, [recentTradingDatesQuery.data])

  return { startDate, setStartDate, endDate, setEndDate }
}
