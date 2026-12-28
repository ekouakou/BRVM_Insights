import type { ReactNode } from 'react'
import { daysAgoIso, todayIso } from '../../lib/format'
import { NumberField } from '../NumberField'
import { Card, Input, Select } from '../ui'
import type { BacktestRule, BacktestSettings } from './useBacktestSettings'

const SMA_PERIODS = ['10', '20', '50', '200']
const PERIODS = [{ days: 182, label: '6 mois' }, { days: 365, label: '1 an' }, { days: 730, label: '2 ans' }]

/**
 * Règle, période et conditions d'exécution. `children` : champ supplémentaire
 * en tête (choix de l'entreprise). `showDatePickers` (défaut true) : à
 * désactiver quand la période est déjà réglable ailleurs sur la page (voir
 * l'onglet Backtesting du tableau de bord entreprise, qui suit l'unique
 * filtre de dates de la page) — les boutons de période rapide restent
 * affichés, ils agissent alors directement sur ce filtre commun.
 */
export function BacktestSettingsCard({ settings, children, showDatePickers = true }: { settings: BacktestSettings; children?: ReactNode; showDatePickers?: boolean }) {
  const {
    startDate, setStartDate, endDate, setEndDate, rule, setRule, buyThreshold, setBuyThreshold, sellThreshold, setSellThreshold,
    fastSma, setFastSma, slowSma, setSlowSma, capital, setCapital, feePercent, setFeePercent, participation, setParticipation,
  } = settings

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-4">
        {children}
        <label className="w-44">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Règle</span>
          <Select value={rule} onChange={(e) => setRule(e.target.value as BacktestRule)}>
            <option value="signal_score">Signal composite</option>
            <option value="golden_cross">Golden/death cross</option>
          </Select>
        </label>
        {showDatePickers && (
          <>
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début</span>
              <Input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label className="w-40">
              <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin</span>
              <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </>
        )}
        <div className="flex gap-1 pb-0.5">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={endDate === todayIso() && startDate === daysAgoIso(p.days)}
              onClick={() => {
                setStartDate(daysAgoIso(p.days))
                setEndDate(todayIso())
              }}
              className="rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-700 hover:border-gray-400 aria-pressed:border-gray-900 aria-pressed:bg-gray-900 aria-pressed:text-white dark:border-gray-700 dark:text-gray-200 dark:aria-pressed:border-gray-100 dark:aria-pressed:bg-gray-100 dark:aria-pressed:text-gray-900"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {rule === 'signal_score' ? (
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="w-40">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Seuil d'achat (≥)</span>
            <Select value={buyThreshold} onChange={(e) => setBuyThreshold(Number(e.target.value))}>
              {[2, 1, 0, -1].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
            </Select>
          </label>
          <label className="w-40">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Seuil de vente (≤)</span>
            <Select value={sellThreshold} onChange={(e) => setSellThreshold(Number(e.target.value))}>
              {[1, 0, -1, -2].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
            </Select>
          </label>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="w-40">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">SMA rapide</span>
            <Select value={fastSma} onChange={(e) => setFastSma(e.target.value)}>
              {SMA_PERIODS.map((p) => <option key={p} value={p}>SMA {p}</option>)}
            </Select>
          </label>
          <label className="w-40">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">SMA lente</span>
            <Select value={slowSma} onChange={(e) => setSlowSma(e.target.value)}>
              {SMA_PERIODS.map((p) => <option key={p} value={p}>SMA {p}</option>)}
            </Select>
          </label>
          {fastSma === slowSma && (
            <p className="pb-2 text-xs text-red-600 dark:text-red-400">Les deux moyennes doivent être différentes.</p>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <NumberField label="Capital de départ (FCFA)" value={capital} onChange={setCapital} min={10000} className="w-48" />
        <NumberField label="Frais par ordre (%)" value={feePercent} onChange={setFeePercent} min={0} max={10} />
        <NumberField label="Part du volume du jour (%)" value={participation} onChange={setParticipation} min={1} max={100} className="w-48" />
      </div>
    </Card>
  )
}
