import { useEffect, useState } from 'react'
import { cn } from '../../../lib/cn'
import { evaluateBudget, parseBudgetInput, shouldAutoSuspend, todayDateKey } from '../../../lib/gas-city/budgetGuardrail'
import { useCityBudgetStore } from '../../../stores/cityBudgetStore'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Switch } from '../../ui/Switch'
import { cityAction } from '../control/cityActions'
import { useCityControls } from '../control/controls'
import { useCity } from '../shared/cityContext'
import { useOverview } from '../useGasCity'
import { money } from './usageText'

interface BudgetGuardrailProps {
  todayCostUsd: number | null
}

export function BudgetGuardrail({ todayCostUsd }: BudgetGuardrailProps) {
  const { city } = useCity()
  const { canChange, act } = useCityControls()
  const overview = useOverview()
  const pausedKnown = overview.data !== undefined
  const paused = overview.data?.suspended === true
  const dailyBudgetUsd = useCityBudgetStore(state => state.dailyBudgetUsd)
  const autoSuspendOnBudget = useCityBudgetStore(state => state.autoSuspendOnBudget)
  const lastSuspendedDate = useCityBudgetStore(state => state.lastSuspendedDate)
  const setDailyBudgetUsd = useCityBudgetStore(state => state.setDailyBudgetUsd)
  const setAutoSuspendOnBudget = useCityBudgetStore(state => state.setAutoSuspendOnBudget)
  const markCitySuspendedToday = useCityBudgetStore(state => state.markCitySuspendedToday)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [suspending, setSuspending] = useState(false)

  const evaluation = evaluateBudget(todayCostUsd, dailyBudgetUsd)
  const todayKey = todayDateKey()

  useEffect(() => {
    if (!canChange || city.state !== 'running' || !pausedKnown) return
    if (!shouldAutoSuspend(city.path, evaluation.status, autoSuspendOnBudget, paused, lastSuspendedDate, todayKey)) return

    markCitySuspendedToday(city.path, todayKey)
    const capLabel = money(dailyBudgetUsd)
    const base = cityAction(city, false)
    void act({
      ...base,
      done: `${city.name} was suspended after reaching the ${capLabel} daily budget cap.`,
    })
  }, [act, autoSuspendOnBudget, canChange, city, dailyBudgetUsd, evaluation.status, lastSuspendedDate, markCitySuspendedToday, paused, pausedKnown, todayKey])

  const openEditor = () => {
    setDraft(dailyBudgetUsd === null ? '' : String(dailyBudgetUsd))
    setError(null)
    setEditing(true)
  }

  const saveCap = (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = parseBudgetInput(draft)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    setDailyBudgetUsd(parsed.value)
    setError(null)
    setEditing(false)
  }

  const clearCap = () => {
    setDailyBudgetUsd(null)
    setDraft('')
    setError(null)
    setEditing(false)
  }

  const handleManualSuspend = async () => {
    setSuspending(true)
    try {
      await act(cityAction(city, false))
    } finally {
      setSuspending(false)
    }
  }

  const barWidth = Math.min(100, Math.max(evaluation.percentUsed > 0 ? 4 : 0, Math.round(evaluation.percentUsed)))
  const barTone = evaluation.status === 'exceeded'
    ? 'bg-(--color-danger)'
    : evaluation.status === 'warning'
      ? 'bg-(--color-warning)'
      : 'bg-(--color-chart-active)'

  return (
    <section aria-label="Daily spend guardrail" className="border-t border-(--color-border) px-(--space-panel) pt-(--space-stack) pb-(--space-panel)">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon
            name={evaluation.status === 'exceeded' || evaluation.status === 'warning' ? 'TriangleAlert' : 'ShieldCheck'}
            size="sm"
            className={cn(
              'shrink-0',
              evaluation.status === 'exceeded'
                ? 'text-(--color-danger)'
                : evaluation.status === 'warning'
                  ? 'text-(--color-warning)'
                  : 'text-(--color-fg-subtle)',
            )}
          />
          <h4 className="text-xs font-semibold text-(--color-fg)">Daily spend cap</h4>
          <span className="text-xs text-(--color-fg-muted) tabular-nums">
            {dailyBudgetUsd === null ? 'Off' : `${money(dailyBudgetUsd)}/day`}
          </span>
        </div>
        {!editing && (
          <Button
            variant="ghost"
            size="xs"
            leadingIcon={<Icon name="SlidersHorizontal" size="sm" />}
            onClick={openEditor}
          >
            {dailyBudgetUsd === null ? 'Set cap' : 'Edit'}
          </Button>
        )}
      </div>

      {evaluation.status !== 'off' && (
        <div className="mt-2">
          <div
            role="progressbar"
            aria-label="Daily spend cap usage"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.round(evaluation.percentUsed))}
            className="h-2 w-full overflow-hidden rounded-full bg-(--color-chart-rest)"
          >
            <div className={cn('h-full rounded-full transition-all', barTone)} style={{ width: `${barWidth}%` }} />
          </div>
          <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-xs text-(--color-fg-muted) tabular-nums">
            <span>{Math.round(evaluation.percentUsed)}% used</span>
            <span>
              {evaluation.overByUsd > 0
                ? `${money(evaluation.overByUsd)} over cap`
                : `${money(evaluation.remainingUsd)} remaining`}
            </span>
          </div>
        </div>
      )}

      {(evaluation.status === 'warning' || evaluation.status === 'exceeded') && (
        <div
          role={evaluation.status === 'exceeded' ? 'alert' : 'status'}
          className={cn(
            'mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-xs',
            evaluation.status === 'exceeded'
              ? 'border-(--color-danger)/40 bg-(--color-danger)/10 text-(--color-danger-fg)'
              : 'border-(--color-warning)/40 bg-(--color-warning)/10 text-(--color-warning-fg)',
          )}
        >
          <p className="min-w-0 flex-1">
            {evaluation.status === 'exceeded'
              ? `Daily spend cap reached (${money(todayCostUsd)} of ${money(dailyBudgetUsd)}).`
              : `Approaching daily spend cap (${Math.round(evaluation.percentUsed)}% of ${money(dailyBudgetUsd)}).`}
            {paused && ' City is paused.'}
          </p>
          {canChange && !paused && (
            <Button
              variant={evaluation.status === 'exceeded' ? 'danger' : 'secondary'}
              size="xs"
              loading={suspending}
              leadingIcon={<Icon name="Pause" size="sm" />}
              onClick={() => void handleManualSuspend()}
            >
              Suspend city
            </Button>
          )}
        </div>
      )}

      {editing && (
        <form onSubmit={saveCap} className="mt-3 flex flex-col gap-3 rounded-md border border-(--color-border) bg-(--color-surface) p-3 text-xs">
          <div className="flex flex-col gap-1">
            <label htmlFor="city-daily-budget-input" className="font-medium text-(--color-fg)">
              Daily cap (USD)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="city-daily-budget-input"
                type="text"
                inputMode="decimal"
                value={draft}
                onChange={event => {
                  setDraft(event.target.value)
                  if (error) setError(null)
                }}
                placeholder="e.g. 25"
                className="h-7 min-w-0 flex-1 rounded-sm border border-(--color-border-control) bg-(--color-bg) px-2 text-xs text-(--color-fg) tabular-nums"
              />
              <Button type="submit" variant="primary" size="xs" leadingIcon={<Icon name="Check" size="sm" />}>
                Save
              </Button>
              {dailyBudgetUsd !== null && (
                <Button type="button" variant="ghost" size="xs" onClick={clearCap}>
                  Clear
                </Button>
              )}
              <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
            {error && <p role="alert" className="text-(--color-danger-fg)">{error}</p>}
          </div>

          <div className="flex items-start justify-between gap-3 border-t border-(--color-border) pt-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-(--color-fg)">Auto-suspend city when daily cap is reached</p>
              <p className="mt-1 text-(--color-fg-muted)">
                Gas City itself has no spending cap. While BeadSpec+ is open, it will run <code className="font-mono">gc suspend</code> once per day if spend reaches the cap.
              </p>
            </div>
            <Switch
              label="Auto-suspend city when daily cap is reached"
              checked={autoSuspendOnBudget}
              onChange={setAutoSuspendOnBudget}
            />
          </div>
        </form>
      )}
    </section>
  )
}
