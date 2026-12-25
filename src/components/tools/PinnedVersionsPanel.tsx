import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ProjectToolPins, ToolActionResult, ToolsEnvironmentReport } from '../../bindings'
import { useRefreshTools } from '../../hooks/useTools'
import { cancelToolAction, listEnvironments, runToolAction } from '../../ipc'
import { loadSavedSshHosts } from '../../lib/environments'
import {
  comparePinnedTools,
  summarizePinDrift,
  type PinMatchStatus,
  type PinnedToolComparison,
} from '../../lib/toolPins'
import { showsInterruption } from '../../lib/toolUpdates'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Badge, type BadgeVariant } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { ActionOutput, CommandText, DemoNotice } from './parts'

type StepProgress =
  | { state: 'waiting' | 'running' | 'skipped' }
  | { state: 'done'; result: ToolActionResult }
  | { state: 'refused'; reason: string }

const STATUS_BADGE: Record<PinMatchStatus, { label: string; variant: BadgeVariant }> = {
  match: { label: 'Match', variant: 'success' },
  drift: { label: 'Drift', variant: 'warning' },
  missing: { label: 'Missing', variant: 'danger' },
}

interface Props {
  pins: ProjectToolPins
  report: ToolsEnvironmentReport
  targetPath: string | null
  busy?: boolean
  onRunning?: (running: boolean) => void
}

export function PinnedVersionsPanel({ pins, report, targetPath, busy = false, onRunning }: Props) {
  const comparisons = useMemo(() => comparePinnedTools(pins, report), [pins, report])
  const summary = useMemo(() => summarizePinDrift(comparisons), [comparisons])
  const misaligned = useMemo(
    () => comparisons.filter(item => item.status !== 'match'),
    [comparisons],
  )

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [hasRemoteEnvs, setHasRemoteEnvs] = useState(() => (
    report.environment_kind === 'ssh'
    || report.environment_kind === 'wsl'
    || loadSavedSshHosts().length > 0
  ))

  useEffect(() => {
    let active = true
    const savedHosts = loadSavedSshHosts()
    if (
      report.environment_kind === 'ssh'
      || report.environment_kind === 'wsl'
      || savedHosts.length > 0
    ) {
      setHasRemoteEnvs(true)
      return
    }
    void listEnvironments(savedHosts)
      .then(entries => {
        if (!active || !Array.isArray(entries)) return
        const remote = entries.some(entry => entry.kind === 'remote_ssh' || entry.kind === 'wsl')
        if (remote) setHasRemoteEnvs(true)
      })
      .catch(() => {
        // Ignore if environment listing is unavailable in this context.
      })
    return () => { active = false }
  }, [report.environment_kind])

  if (pins.pins.length === 0) return null

  const summaryText = summary.needsAlignment === 0
    ? `All ${summary.total} pinned ${summary.total === 1 ? 'tool matches' : 'tools match'}`
    : [
        summary.drifted > 0 && `${summary.drifted} drifted`,
        summary.missing > 0 && `${summary.missing} missing`,
        summary.matched > 0 && `${summary.matched} matched`,
      ].filter(Boolean).join(' · ')

  return (
    <section
      aria-label="Project-pinned tool versions"
      data-testid="pinned-versions-panel"
      className="flex flex-col gap-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-medium text-(--color-fg)">Project-pinned versions</h4>
          {pins.source_file && (
            <Badge variant="info" data-testid="pinned-source-file" className="font-mono">
              {pins.source_file}
            </Badge>
          )}
          <span className="text-xs text-(--color-fg-muted)" data-testid="pinned-summary">
            {summaryText}
          </span>
        </div>
        {summary.needsAlignment > 0 && !drawerOpen && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => setDrawerOpen(true)}
          >
            Align to project versions…
          </Button>
        )}
      </div>

      <ul className="divide-y divide-(--color-border) rounded-md border border-(--color-border) bg-(--color-bg)">
        {comparisons.map(item => (
          <li
            key={item.pin.tool_id}
            data-testid={`pinned-tool-${item.pin.tool_id}`}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-(--color-fg)">{item.name}</span>
              <span className="font-mono text-xs text-(--color-fg-muted)">
                pinned v{item.pinnedVersion}
              </span>
              <span className="text-xs text-(--color-fg-subtle)">·</span>
              <span className="font-mono text-xs text-(--color-fg-muted)">
                {item.installedVersion ? `installed v${item.installedVersion}` : 'Not installed'}
              </span>
            </div>
            <Badge variant={STATUS_BADGE[item.status].variant}>
              {STATUS_BADGE[item.status].label}
            </Badge>
          </li>
        ))}
      </ul>

      {drawerOpen && misaligned.length > 0 && (
        <AlignmentDrawer
          items={misaligned}
          report={report}
          targetPath={targetPath}
          onRunning={active => onRunning?.(active)}
          onClose={() => setDrawerOpen(false)}
        />
      )}

      {hasRemoteEnvs && (
        <div
          data-testid="multi-env-drift-note"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-(--color-border) bg-(--color-bg) px-3 py-2 text-xs text-(--color-fg-muted)"
        >
          <span className="flex items-center gap-2">
            <Icon name="Server" size="sm" className="shrink-0" />
            <span>
              Multi-environment drift: SSH or WSL hosts are configured. Open a remote project or check host health to align remote tools too.
            </span>
          </span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => openSettingsPage('remote')}
          >
            Environments &amp; Web View
          </Button>
        </div>
      )}
    </section>
  )
}

function AlignmentDrawer({
  items,
  report,
  targetPath,
  onRunning,
  onClose,
}: {
  items: readonly PinnedToolComparison[]
  report: ToolsEnvironmentReport
  targetPath: string | null
  onRunning: (running: boolean) => void
  onClose: () => void
}) {
  const [snapshot] = useState(() => items)
  const [selected, setSelected] = useState(
    () => new Set(snapshot.filter(item => item.alignment.supported).map(item => item.pin.tool_id)),
  )
  const [progress, setProgress] = useState<Record<string, StepProgress>>({})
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
    const chosen = snapshot.filter(item => selected.has(item.pin.tool_id) && item.alignment.command)
    const updateStep = (id: string, step: StepProgress) => setProgress(old => ({ ...old, [id]: step }))
    setProgress(Object.fromEntries(chosen.map(item => [item.pin.tool_id, { state: 'waiting' }])))
    setPhase('running')
    onRunning(true)
    running.current = true
    for (const item of chosen) {
      if (stopped.current) {
        updateStep(item.pin.tool_id, { state: 'skipped' })
        continue
      }
      updateStep(item.pin.tool_id, { state: 'running' })
      try {
        const result = await runToolAction(targetPath, {
          tool_id: item.pin.tool_id,
          action: item.alignment.action,
          command: item.alignment.command!,
          accepts_interruption: item.tool ? showsInterruption(item.tool) : false,
        })
        updateStep(item.pin.tool_id, { state: 'done', result })
      } catch (err) {
        updateStep(item.pin.tool_id, { state: 'refused', reason: String(err) })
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
    <div
      data-testid="pin-alignment-drawer"
      className="flex flex-col gap-3 rounded-md border border-(--color-border-strong) bg-(--color-bg) p-4"
    >
      <div>
        <h5 className="text-sm font-medium text-(--color-fg)">Align to project versions</h5>
        <p className="mt-1 text-xs text-(--color-fg-muted)">
          Review the exact version-pinned commands for {report.environment_label}. Tools managed by Homebrew or system packages show manual steps instead.
        </p>
      </div>

      <ul className="divide-y divide-(--color-border) rounded-md border border-(--color-border) bg-(--color-surface)">
        {snapshot.map(item => (
          <li
            key={item.pin.tool_id}
            data-testid={`pin-align-item-${item.pin.tool_id}`}
            className="flex flex-col gap-2 px-3 py-2"
          >
            <AlignmentRow
              item={item}
              selected={selected.has(item.pin.tool_id)}
              choosing={phase === 'choose'}
              progress={progress[item.pin.tool_id]}
              onToggle={() => toggle(item.pin.tool_id)}
            />
          </li>
        ))}
      </ul>

      {report.read_only && (
        <DemoNotice text="This is the demo. The commands are only shown and cannot be run." />
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="status" className="mr-auto text-xs text-(--color-fg-muted)">
          {phase === 'stopping'
            ? 'Stopping…'
            : phase === 'running'
              ? 'Aligning tools…'
              : phase === 'finished'
                ? summarizeAlignment(progress)
                : ''}
        </p>
        {phase === 'choose' && <Button size="sm" onClick={onClose}>Cancel</Button>}
        {phase === 'choose' && (
          <Button
            variant="primary"
            size="sm"
            disabled={report.read_only || selected.size === 0}
            onClick={() => void run()}
          >
            {selected.size === 1 ? 'Run 1 alignment' : `Run ${selected.size} alignments`}
          </Button>
        )}
        {active && <Button size="sm" disabled={phase === 'stopping'} onClick={stop}>Stop</Button>}
        {phase === 'finished' && <Button size="sm" onClick={onClose}>Close</Button>}
      </div>
    </div>
  )
}

function summarizeAlignment(progress: Record<string, StepProgress>): string {
  const steps = Object.values(progress)
  const count = (outcome: ToolActionResult['outcome']) =>
    steps.filter(step => step.state === 'done' && step.result.outcome === outcome).length
  const failed = count('failed') + steps.filter(step => step.state === 'refused').length
  const left = count('cancelled') + steps.filter(step => step.state === 'skipped').length
  return [
    `${count('succeeded')} aligned`,
    failed > 0 && `${failed} failed`,
    left > 0 && `${left} stopped`,
  ].filter(Boolean).join(', ')
}

function AlignmentRow({
  item,
  selected,
  choosing,
  progress,
  onToggle,
}: {
  item: PinnedToolComparison
  selected: boolean
  choosing: boolean
  progress?: StepProgress
  onToggle: () => void
}) {
  const checkbox = useId()
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {choosing ? (
          <label htmlFor={checkbox} className="flex items-center gap-2 text-sm font-medium text-(--color-fg)">
            <input
              id={checkbox}
              type="checkbox"
              className="h-4 w-4 accent-(--color-accent)"
              checked={selected}
              disabled={!item.alignment.supported}
              onChange={onToggle}
            />
            {item.name}
          </label>
        ) : (
          <span className="text-sm font-medium text-(--color-fg)">{item.name}</span>
        )}
        <span className="font-mono text-2xs text-(--color-fg-muted)">
          {item.installedVersion ? `v${item.installedVersion} → v${item.pinnedVersion}` : `install v${item.pinnedVersion}`}
        </span>
        <span className="ml-auto">
          {!choosing && !progress
            ? <Badge variant="muted">{item.alignment.supported ? 'Not selected' : 'Manual'}</Badge>
            : <StepBadge progress={progress} />}
        </span>
      </div>

      {item.alignment.supported && item.alignment.command ? (
        <CommandText
          testId={`pin-align-cmd-${item.pin.tool_id}`}
          command={item.alignment.command}
        />
      ) : (
        <p className="text-xs text-(--color-fg-muted)" data-testid={`pin-align-manual-${item.pin.tool_id}`}>
          {item.alignment.manualInstructions}
        </p>
      )}

      {progress?.state === 'done' && <ActionOutput result={progress.result} />}
      {progress?.state === 'refused' && (
        <p role="alert" className="text-xs text-(--color-danger-fg)">{progress.reason}</p>
      )}
    </>
  )
}

function StepBadge({ progress }: { progress?: StepProgress }) {
  switch (progress?.state) {
    case 'waiting':
      return <Badge variant="muted">Waiting</Badge>
    case 'running':
      return (
        <Badge variant="info" className="gap-1">
          <Icon name="LoaderCircle" size="sm" className="h-3 w-3 animate-spin motion-reduce:animate-none" />
          Running
        </Badge>
      )
    case 'skipped':
      return <Badge variant="muted">Not started</Badge>
    case 'refused':
      return <Badge variant="danger">Not run</Badge>
    default:
      return null
  }
}
