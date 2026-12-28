import { useState } from 'react'
import { daysAgoIso, todayIso } from '../../lib/format'

export type BacktestRule = 'signal_score' | 'golden_cross'

/**
 * Réglages d'une simulation, communs à la page Backtesting et à l'onglet du
 * tableau de bord entreprise. `period` : à fournir depuis le tableau de bord
 * pour que la simulation suive l'unique filtre de dates de la page au lieu
 * d'avoir sa propre période indépendante (la page Backtesting autonome,
 * elle, n'a pas de filtre global à suivre et garde sa propre période, un an
 * par défaut — en dessous de 60 séances, un résultat n'est pas exploitable).
 */
export function useBacktestSettings(period?: { startDate: string; setStartDate: (v: string) => void; endDate: string; setEndDate: (v: string) => void }) {
  const [ownStartDate, setOwnStartDate] = useState(daysAgoIso(365))
  const [ownEndDate, setOwnEndDate] = useState(todayIso())
  const startDate = period?.startDate ?? ownStartDate
  const setStartDate = period?.setStartDate ?? setOwnStartDate
  const endDate = period?.endDate ?? ownEndDate
  const setEndDate = period?.setEndDate ?? setOwnEndDate
  const [rule, setRule] = useState<BacktestRule>('signal_score')
  const [buyThreshold, setBuyThreshold] = useState(1)
  const [sellThreshold, setSellThreshold] = useState(-1)
  const [fastSma, setFastSma] = useState('10')
  const [slowSma, setSlowSma] = useState('20')
  const [capital, setCapital] = useState(1_000_000)
  const [feePercent, setFeePercent] = useState(1.2)
  const [participation, setParticipation] = useState(20)

  return {
    startDate, setStartDate, endDate, setEndDate, rule, setRule, buyThreshold, setBuyThreshold, sellThreshold, setSellThreshold,
    fastSma, setFastSma, slowSma, setSlowSma, capital, setCapital, feePercent, setFeePercent, participation, setParticipation,
    valid: startDate <= endDate && (rule !== 'golden_cross' || fastSma !== slowSma),
    /** Paramètres envoyés tels quels à api_backtest.php. */
    params: {
      rule,
      start_date: startDate,
      end_date: endDate,
      ...(rule === 'signal_score'
        ? { buy_threshold: buyThreshold, sell_threshold: sellThreshold }
        : { fast_sma: fastSma, slow_sma: slowSma }),
      capital,
      fee_percent: feePercent,
      participation_percent: participation,
    },
  }
}

export type BacktestSettings = ReturnType<typeof useBacktestSettings>
