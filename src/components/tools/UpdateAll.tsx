import { useEffect, useId, useRef, useState } from 'react'
import type { ToolActionResult, ToolStatus, ToolsEnvironmentReport } from '../../bindings'
import { useRefreshTools } from '../../hooks/useTools'
import { cancelToolAction, runToolAction } from '../../ipc'
import { hasUpdate, showsInterruption } from '../../lib/toolUpdates'
import { ExternalLink } from '../agent-environments/SupportTable'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { ActionOutput, ByHand, CommandText, DemoNotice, VersionMeta, Warnings } from './parts'

type Progress =
  | { state: 'waiting' | 'running' | 'skipped' }
  | { state: 'done'; result: ToolActionResult }
  | { state: 'refused'; reason: string }

/** Whatever has a warning is only updated when the user selects it. */
const isSafe = (tool: ToolStatus) => tool.plans.update.supported && tool.update_warnings.length === 0

interface Props {
  report: ToolsEnvironmentReport
  targetPath: string | null
  onRunning: (running: boolean) => void
  onClose: () => void
}

/** All updates in one list, with one confirmation. They run one after another. */
export function UpdateAll({ report, targetPath, onRunning, onClose }: Props) {
  // The list stays as it was agreed to, also when the tools are looked at again.
  const [tools] = useState(() => report.tools.filter(hasUpdate))
  const [selected, setSelected] = useState(() => new Set(tools.filter(isSafe).map(tool => tool.id)))
  const [progress, setProgress] = useState<Record<string, Progress>>({})
  const [phase, setPhase] = useState<'choose' | 'running' | 'stopping' | 'finished'>('choose')
  const stopped = useRef(false)
  const running = useRef(false)
  const refresh = useRefreshTools(targetPath)

  useEffect(() => () => {
    if (!running.current) return
    stopped.current = true
    void cancelToolAction()
  }, [])

  const toggle = (id: string) => setSelected(old => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const run = async () => {
    const chosen = tools.filter(tool => selected.has(tool.id))
    const report = (id: string, step: Progress) => setProgress(old => ({ ...old, [id]: step }))
    setProgress(Object.fromEntries(chosen.map(tool => [tool.id, { state: 'waiting' }])))
    setPhase('running')
    onRunning(true)
    running.current = true
    for (const tool of chosen) {
      if (stopped.current) {
        report(tool.id, { state: 'skipped' })
        continue
      }
      report(tool.id, { state: 'running' })
      try {
        const result = await runToolAction(targetPath, {
          tool_id: tool.id,
          action: 'update',
          command: tool.plans.update.command_preview,
          accepts_interruption: showsInterruption(tool),
        })
        report(tool.id, { state: 'done', result })
      } catch (error) {
        report(tool.id, { state: 'refused', reason: String(error) })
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

  const active = phase === 'running' || phase === 'stopping'
  return (
    <section aria-label="Update all" data-testid="update-all" data-tour="update-all" className="flex flex-col gap-3 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-4">
      <div>
        <h4 className="text-sm font-medium text-(--color-fg)">Update several tools</h4>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">
          The selected updates run one after another on: {report.environment_label}. If one fails, the next one still runs.
          Updates with a warning are not selected at first.
        </p>
      </div>
      <ul className="divide-y divide-(--color-border) rounded-md border border-(--color-border) bg-(--color-surface)">
        {tools.map(tool => (
          <li key={tool.id} data-testid={`update-all-${tool.id}`} className="flex flex-col gap-2 px-3 py-2.5">
            <Entry tool={tool} selected={selected.has(tool.id)} choosing={phase === 'choose'} progress={progress[tool.id]} onToggle={() => toggle(tool.id)} />
          </li>
        ))}
      </ul>
      {report.read_only && <DemoNotice text="This is the demo. The commands are only shown and cannot be run." />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="status" className="mr-auto text-xs text-(--color-fg-muted)">
          {phase === 'stopping' ? 'Stopping…'
            : phase === 'running' ? 'Running. Leaving this page stops the updates.'
              : phase === 'finished' ? summaryOf(progress) : ''}
        </p>
        {phase === 'choose' && <Button size="sm" onClick={onClose}>Cancel</Button>}
        {phase === 'choose' && (
          <Button variant="primary" size="sm" disabled={report.read_only || selected.size === 0} onClick={() => void run()}>
            {selected.size === 1 ? 'Run 1 update' : `Run ${selected.size} updates`}
          </Button>
        )}
        {active && <Button size="sm" disabled={phase === 'stopping'} onClick={stop}>Stop</Button>}
        {phase === 'finished' && <Button size="sm" onClick={onClose}>Close</Button>}
      </div>
    </section>
  )
}

function summaryOf(progress: Record<string, Progress>): string {
  const steps = Object.values(progress)
  const count = (outcome: ToolActionResult['outcome']) => steps.filter(step => step.state === 'done' && step.result.outcome === outcome).length
  const failed = count('failed') + steps.filter(step => step.state === 'refused').length
  const left = count('cancelled') + steps.filter(step => step.state === 'skipped').length
  return [`${count('succeeded')} updated`, failed > 0 && `${failed} failed`, left > 0 && `${left} stopped or not started`].filter(Boolean).join(', ')
}

function Entry({ tool, selected, choosing, progress, onToggle }: { tool: ToolStatus; selected: boolean; choosing: boolean; progress?: Progress; onToggle: () => void }) {
  const plan = tool.plans.update
  const checkbox = useId()
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {choosing ? (
          <label htmlFor={checkbox} className="flex items-center gap-2 text-sm font-medium text-(--color-fg)">
            <input id={checkbox} type="checkbox" className="h-4 w-4 accent-(--color-accent)" checked={selected} disabled={!plan.supported} onChange={onToggle} />
            {tool.name}
          </label>
        ) : <span className="text-sm font-medium text-(--color-fg)">{tool.name}</span>}
        <span className="text-2xs"><VersionMeta tool={tool} /></span>
        <span className="text-2xs"><ExternalLink label="Release notes" url={tool.release_notes} /></span>
        <span className="ml-auto"><ProgressBadge progress={progress} skipped={!choosing && !progress} /></span>
      </div>
      {plan.supported ? (
        <>
          <CommandText command={plan.command_preview} />
          {choosing && <Warnings tool={tool} />}
          {choosing && plan.notes.map(note => <p key={note} className="text-xs text-(--color-fg-muted)">{note}</p>)}
        </>
      ) : <ByHand tool={tool} plan={plan} />}
      {progress?.state === 'done' && <ActionOutput result={progress.result} />}
      {progress?.state === 'refused' && <p role="alert" className="text-xs text-(--color-danger-fg)">{progress.reason}</p>}
    </>
  )
}

function ProgressBadge({ progress, skipped }: { progress?: Progress; skipped: boolean }) {
  if (skipped) return <Badge variant="muted">Not selected</Badge>
  switch (progress?.state) {
    case 'waiting':
      return <Badge variant="muted">Waiting</Badge>
    case 'running':
      return <Badge variant="info" className="gap-1"><Icon name="LoaderCircle" size="sm" className="h-3 w-3 animate-spin motion-reduce:animate-none" />Running</Badge>
    case 'skipped':
      return <Badge variant="muted">Not started</Badge>
    case 'refused':
      return <Badge variant="danger">Not run</Badge>
    default:
      return null
  }
}
