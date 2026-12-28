import { useState } from 'react'
import type { usePeriod } from '../../lib/usePeriod'

export type BacktestRule = 'signal_score' | 'golden_cross'

/**
 * Réglages d'une simulation, communs à la page Backtesting et à l'onglet du
 * tableau de bord entreprise. La période est celle de toute l'application —
 * en dessous de 60 séances, un résultat n'est pas exploitable.
 */
export function useBacktestSettings({ startDate, setStartDate, endDate, setEndDate }: ReturnType<typeof usePeriod>) {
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
