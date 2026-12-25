import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SetupStep, ToolActionResult, ToolSetup } from '../../bindings'
import { useRefreshTools } from '../../hooks/useTools'
import { cancelToolAction, planToolSetup, runToolAction } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { ExternalLink } from '../agent-environments/SupportTable'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { ACTION_LABELS } from './labels'
import { ActionOutput, CommandText, DemoNotice } from './parts'

type StepProgress =
  | { state: 'waiting' | 'running' | 'skipped' | 'manual' }
  | { state: 'blocked'; by: string[] }
  | { state: 'done'; result: ToolActionResult }
  | { state: 'refused'; reason: string }

interface Props {
  targetPath: string | null
  toolIds: string[]
  onRunning: (running: boolean) => void
  onClose: () => void
}

function stepNames(steps: readonly SetupStep[]): Map<string, string> {
  return new Map(steps.map(step => [step.tool_id, step.name]))
}

/** Steps that cannot run automatically because they or an earlier required step must run in a terminal. */
function blockedByManual(steps: readonly SetupStep[]): Map<string, string[]> {
  const names = stepNames(steps)
  const blocked = new Map<string, string[]>()
  const unavailable = new Set<string>()
  for (const step of steps) {
    if (!step.plan.supported) {
      unavailable.add(step.tool_id)
      continue
    }
    const waitingOn = step.after.filter(dep => unavailable.has(dep))
    if (waitingOn.length > 0) {
      unavailable.add(step.tool_id)
      blocked.set(step.tool_id, waitingOn.map(dep => names.get(dep) ?? dep))
    }
  }
  return blocked
}

/** Shows every required setup command in dependency order, asks for confirmation, then runs them one by one. */
export function SetupAll({ targetPath, toolIds, onRunning, onClose }: Props) {
  const [setup, setSetup] = useState<ToolSetup | null>(null)
  const [planError, setPlanError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<Record<string, StepProgress>>({})
  const [phase, setPhase] = useState<'confirm' | 'running' | 'stopping' | 'finished'>('confirm')
  const stopped = useRef(false)
  const running = useRef(false)
  const refresh = useRefreshTools(targetPath)
  const idsKey = toolIds.join(',')

  const loadPlan = useCallback(async () => {
    setLoading(true)
    setPlanError(null)
    try {
      const planned = await planToolSetup(targetPath, toolIds)
      setSetup(planned)
    } catch (err) {
      setPlanError(errorMessage(err))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetPath, idsKey])

  useEffect(() => {
    void loadPlan()
  }, [loadPlan])

  useEffect(() => () => {
    if (!running.current) return
    stopped.current = true
    void cancelToolAction()
  }, [])

  const names = useMemo(() => stepNames(setup?.steps ?? []), [setup])
  const manualBlockers = useMemo(() => blockedByManual(setup?.steps ?? []), [setup])
  const runnableSteps = useMemo(
    () => (setup?.steps ?? []).filter(step => step.plan.supported && !manualBlockers.has(step.tool_id)),
    [setup, manualBlockers],
  )

  const run = async () => {
    if (!setup || setup.read_only || runnableSteps.length === 0) return
    const update = (id: string, next: StepProgress) => setProgress(old => ({ ...old, [id]: next }))
    const initial: Record<string, StepProgress> = {}
    for (const step of setup.steps) {
      const blocked = manualBlockers.get(step.tool_id)
      if (!step.plan.supported) initial[step.tool_id] = { state: 'manual' }
      else if (blocked) initial[step.tool_id] = { state: 'blocked', by: blocked }
      else initial[step.tool_id] = { state: 'waiting' }
    }
    setProgress(initial)
    stopped.current = false
    setPhase('running')
    onRunning(true)
    running.current = true

    const failed = new Set<string>()
    for (const step of setup.steps) {
      if (!step.plan.supported) {
        failed.add(step.tool_id)
        continue
      }
      const blockedBy = step.after.filter(dep => failed.has(dep))
      if (blockedBy.length > 0) {
        failed.add(step.tool_id)
        update(step.tool_id, { state: 'blocked', by: blockedBy.map(dep => names.get(dep) ?? dep) })
        continue
      }
      if (stopped.current) {
        update(step.tool_id, { state: 'skipped' })
        failed.add(step.tool_id)
        continue
      }
      update(step.tool_id, { state: 'running' })
      try {
        const result = await runToolAction(targetPath, {
          tool_id: step.tool_id,
          action: step.action,
          command: step.plan.command_preview,
          accepts_interruption: step.warnings.some(warning => warning.kind === 'running'),
        })
        update(step.tool_id, { state: 'done', result })
        if (result.outcome !== 'succeeded') failed.add(step.tool_id)
      } catch (err) {
        update(step.tool_id, { state: 'refused', reason: errorMessage(err) })
        failed.add(step.tool_id)
      }
    }

    running.current = false
    onRunning(false)
    setPhase('finished')
    refresh()
  }

  const stop = () => {
    stopped.current = true
    setPhase('stopping')
    void cancelToolAction()
  }

  if (loading) {
    return (
      <section aria-label="Set up all" data-testid="setup-all" className="flex flex-col gap-3 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-4" aria-busy="true">
        <p role="status" className="text-xs text-(--color-fg-muted)">Planning setup commands…</p>
        <Skeleton className="h-14 w-full rounded-md" />
        <Skeleton className="h-14 w-full rounded-md" />
      </section>
    )
  }

  if (planError || !setup) {
    return (
      <section aria-label="Set up all" data-testid="setup-all" className="flex flex-col gap-3 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-4">
        <ErrorState
          title="Could not plan the setup"
          description="BeadSpec+ could not inspect the target computer to plan the commands."
          details={planError ?? undefined}
          retry={() => void loadPlan()}
        />
        <div className="flex justify-end">
          <Button size="sm" onClick={onClose}>Close</Button>
        </div>
      </section>
    )
  }

  if (setup.steps.length === 0) {
    return (
      <section aria-label="Set up all" data-testid="setup-all" className="flex flex-col gap-3 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-4">
        <div>
          <h4 className="text-sm font-medium text-(--color-fg)">Set up all</h4>
          <p className="mt-0.5 text-xs text-(--color-fg-muted)">Every required tool is already installed on: {setup.environment_label}.</p>
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={onClose}>Close</Button>
        </div>
      </section>
    )
  }

  const active = phase === 'running' || phase === 'stopping'
  const runnableCount = runnableSteps.length
  const manualCount = setup.steps.filter(step => !step.plan.supported).length

  return (
    <section aria-label="Set up all" data-testid="setup-all" className="flex flex-col gap-3 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-4">
      <div>
        <h4 className="text-sm font-medium text-(--color-fg)">Set up tools in order</h4>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">
          These commands run in order on: {setup.environment_label}. Required dependencies come first.
          If a step fails, later steps that depend on it are skipped.
        </p>
      </div>

      <ol className="divide-y divide-(--color-border) rounded-md border border-(--color-border) bg-(--color-surface)">
        {setup.steps.map((step, index) => (
          <li key={step.tool_id} data-testid={`setup-step-${step.tool_id}`} className="flex flex-col gap-2 px-3 py-2.5">
            <StepEntry
              index={index + 1}
              step={step}
              names={names}
              manualWaiters={manualBlockers.get(step.tool_id)}
              confirming={phase === 'confirm'}
              progress={progress[step.tool_id]}
            />
          </li>
        ))}
      </ol>

      {setup.read_only && <DemoNotice text="This is the demo. The commands are only shown and cannot be run." />}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="status" className="mr-auto text-xs text-(--color-fg-muted)">
          {phase === 'stopping' ? 'Stopping…'
            : phase === 'running' ? 'Running commands in order. Leaving this page stops the current command.'
              : phase === 'finished' ? summarizeSetup(progress, manualCount)
                : manualCount > 0 && runnableCount === 0 ? 'Run the terminal steps above first, then check again.' : ''}
        </p>
        {phase === 'confirm' && <Button size="sm" onClick={onClose}>Cancel</Button>}
        {phase === 'confirm' && (
          <Button variant="primary" size="sm" disabled={setup.read_only || runnableCount === 0} onClick={() => void run()}>
            {runnableCount === 1 ? 'Run 1 command' : `Run ${runnableCount} commands`}
          </Button>
        )}
        {active && <Button size="sm" disabled={phase === 'stopping'} onClick={stop}>Stop</Button>}
        {phase === 'finished' && <Button size="sm" onClick={onClose}>Close</Button>}
      </div>
    </section>
  )
}

function summarizeSetup(progress: Record<string, StepProgress>, manualCount: number): string {
  const steps = Object.values(progress)
  const count = (outcome: ToolActionResult['outcome']) =>
    steps.filter(step => step.state === 'done' && step.result.outcome === outcome).length
  const done = count('succeeded')
  const failed = count('failed') + steps.filter(step => step.state === 'refused').length
  const skipped = count('cancelled') + steps.filter(step => step.state === 'skipped' || step.state === 'blocked').length
  return [
    `${done} done`,
    failed > 0 && `${failed} failed`,
    skipped > 0 && `${skipped} skipped`,
    manualCount > 0 && `${manualCount} by hand`,
  ].filter(Boolean).join(', ')
}

function StepEntry({
  index,
  step,
  names,
  manualWaiters,
  confirming,
  progress,
}: {
  index: number
  step: SetupStep
  names: Map<string, string>
  manualWaiters?: string[]
  confirming: boolean
  progress?: StepProgress
}) {
  const afterNames = step.after.map(dep => names.get(dep) ?? dep)
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-(--color-border-strong) text-2xs font-medium tabular-nums text-(--color-fg-muted)">
          {index}
        </span>
        <span className="text-sm font-medium text-(--color-fg)">{step.name}</span>
        <Badge variant="default">{ACTION_LABELS[step.action]}</Badge>
        {step.plan.supported && <span className="text-2xs text-(--color-fg-subtle)">With: {step.plan.method_label}</span>}
        {step.needed_for.length > 0 && (
          <span className="text-2xs text-(--color-fg-muted)">Needed for: {step.needed_for.join(', ')}</span>
        )}
        {afterNames.length > 0 && (
          <span className="text-2xs text-(--color-fg-subtle)">After: {afterNames.join(', ')}</span>
        )}
        <span className="ml-auto">
          {confirming && !step.plan.supported ? <Badge variant="muted">By hand</Badge> : <StepProgressBadge progress={progress} />}
        </span>
      </div>

      {step.plan.supported ? (
        <>
          <CommandText testId={`setup-command-${step.tool_id}`} command={step.plan.command_preview} />
          {confirming && manualWaiters && manualWaiters.length > 0 && (
            <p className="text-xs text-(--color-warning-fg)">
              Waits for {manualWaiters.join(', ')} to be installed in a terminal first.
            </p>
          )}
          {confirming && step.warnings.map(({ kind, text }) => (
            <p key={kind} className="flex items-start gap-1.5 text-xs text-(--color-warning-fg)">
              <Icon name="TriangleAlert" size="sm" className="mt-px shrink-0" />
              <span>{text}</span>
            </p>
          ))}
          {confirming && step.plan.notes.map(note => (
            <p key={note} className="text-xs text-(--color-fg-muted)">{note}</p>
          ))}
        </>
      ) : (
        <div className="flex flex-col gap-2 text-xs text-(--color-fg-muted)" data-testid={`setup-by-hand-${step.tool_id}`}>
          {step.plan.notes.map(note => <p key={note}>{note}</p>)}
          {step.plan.manual_command && <CopyCommand command={step.plan.manual_command} label="Official command, to run in a terminal" />}
          <p><ExternalLink label="Instructions" url={step.install_help} /></p>
        </div>
      )}

      {progress?.state === 'blocked' && (
        <p className="text-xs text-(--color-fg-muted)">Skipped because {progress.by.join(', ')} did not finish.</p>
      )}
      {progress?.state === 'done' && <ActionOutput result={progress.result} />}
      {progress?.state === 'refused' && <p role="alert" className="text-xs text-(--color-danger-fg)">{progress.reason}</p>}
    </>
  )
}

function StepProgressBadge({ progress }: { progress?: StepProgress }) {
  switch (progress?.state) {
    case 'waiting':
      return <Badge variant="muted">Waiting</Badge>
    case 'running':
      return <Badge variant="info" className="gap-1"><Icon name="LoaderCircle" size="sm" className="h-3 w-3 animate-spin motion-reduce:animate-none" />Running</Badge>
    case 'manual':
      return <Badge variant="muted">By hand</Badge>
    case 'blocked':
    case 'skipped':
      return <Badge variant="muted">Skipped</Badge>
    case 'refused':
      return <Badge variant="danger">Not run</Badge>
    default:
      return null
  }
}
