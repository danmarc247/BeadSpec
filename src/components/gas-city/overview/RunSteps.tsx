import { useQuery } from '@tanstack/react-query'
import type { RunRow, RunStep } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandAction } from '../../cli/CommandAction'
import { Skeleton } from '../../ui/Skeleton'
import { ActionButton } from '../control/ActionButtons'
import { cancelRunAction } from '../control/cityActions'
import { useCityControls } from '../control/controls'
import { BeadButton } from '../shared/BeadButton'
import { useCity, useCityPlace } from '../shared/cityContext'
import { PlainButton } from '../shared/PlainButton'
import { Pill } from '../shared/StatePill'
import { GAS_CITY_KEY, useAgents } from '../useGasCity'
import { inOrder, isOver, runStatus } from './runText'

const POLL_MS = 15_000

const CELL: Record<string, string> = {
  completed: 'border-(--color-success) bg-(--color-success)',
  active: 'border-(--color-info) bg-(--color-info)',
  failed: 'border-(--color-danger) bg-(--color-danger)',
}

/** The steps of one run: how far it is, who works on what, and a way to cancel it. */
export function RunSteps({ run }: { run: RunRow }) {
  const { city } = useCity()
  const place = useCityPlace()
  const { canChange } = useCityControls()
  const { data, error } = useQuery({
    queryKey: [GAS_CITY_KEY, 'run', city.path, run.bead.id],
    queryFn: () => unwrap(commands.lookAtRun(city.path, run.bead.id)),
    refetchInterval: isOver(run.status) ? false : POLL_MS,
    staleTime: 0, retry: false,
  })
  if (error) return <p role="alert" className="mt-2 break-words text-xs text-(--color-danger-fg)">{errorMessage(error)}</p>
  if (!data) return <Skeleton className="mt-2 h-16 w-full" />
  const steps = inOrder(data.steps)
  const name = run.bead.title ?? run.bead.id
  const done = steps.filter(({ status }) => status === 'completed').length
  return (
    <div className="mt-2 space-y-2">
      {steps.length > 0 && (
        <div role="img" aria-label={`${done} of ${steps.length} steps done`} className="flex gap-1">
          {steps.map(({ bead, status }) => <span key={bead.id} className={cn('h-2.5 max-w-10 flex-1 rounded-xs border', CELL[status] ?? 'border-(--color-border-strong) bg-(--color-bg)')} />)}
        </div>
      )}
      {steps.length === 0
        ? <p className="text-xs text-(--color-fg-muted)">Gas City lists no steps for this run.</p>
        : <ul className="divide-y divide-(--color-border)">{steps.map(step => <Step key={step.bead.id} step={step} />)}</ul>}
      {canChange && (
        <div className="flex flex-wrap gap-2">
          {!isOver(data.run.status) && <ActionButton action={cancelRunAction(run)} size="sm" about={name} />}
          <CommandAction
            program="gc" command="convoy delete" place={place} variant="ghost" preset={{ args: { 'convoy-id': run.bead.id } }} aria-label={`Clean up… ${name}`}
            next={[
              { label: 'Close steps…', preset: { flags: { force: 'true' } }, intro: <p>All steps of this run are closed, also unfinished ones.</p> },
              { label: 'Delete steps…', preset: { flags: { force: 'true', delete: 'true' } }, intro: <p>All steps of this run are deleted from the database.</p> },
            ]}
          >
            Clean up…
          </CommandAction>
        </div>
      )}
    </div>
  )
}

function Step({ step: { bead, status, assignee } }: { step: RunStep }) {
  const { openSession } = useCityControls()
  const { label, tone } = runStatus(status)
  // gc names the session. The list of agents knows whose it is.
  const session = useAgents().data?.agents.find(agent => agent.session?.id === assignee)?.session
  return (
    <li className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <BeadButton bead={bead} />
        {session && (
          <p className="text-xs text-(--color-fg-muted)">
            <PlainButton onClick={() => openSession(session)} className="underline-offset-2 hover:text-(--color-accent) hover:underline">{session.title ?? session.id}</PlainButton>
          </p>
        )}
      </div>
      <Pill tone={tone}>{label}</Pill>
    </li>
  )
}
