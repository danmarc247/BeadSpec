import { useState } from 'react'
import { commands } from '../../ipc'
import type { CliRun } from '../../stores/cliRuns'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { Fold } from '../gas-city/shared/Panel'
import { Pill } from '../gas-city/shared/StatePill'
import { Button } from '../ui/Button'
import { readable } from './form'

function result({ state, outcome }: CliRun): { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' } {
  if (state === 'running') return { label: 'Running', tone: 'info' }
  if (state === 'failed' || !outcome) return { label: 'Did not run', tone: 'danger' }
  if (outcome.end === 'stopped') return { label: 'Stopped', tone: 'neutral' }
  if (outcome.end === 'timed_out') return { label: 'Took too long', tone: 'danger' }
  return outcome.exit_code === 0 ? { label: 'Ended without an error', tone: 'success' } : { label: `Ended with code ${outcome.exit_code ?? 'unknown'}`, tone: 'warning' }
}

/** One command that was started, with what it wrote. */
export function RunResult({ run, open }: { run: CliRun; open: boolean }) {
  const [stopping, setStopping] = useState(false)
  const { label, tone } = result(run)
  const output = run.outcome ? readable(run.outcome.output) : ''
  return (
    <Fold open={open} summary={<><span className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{run.name}</span><span role="status"><Pill tone={tone}>{label}</Pill></span></>}>
      <div className="space-y-3 p-3">
        <CopyCommand command={run.line} />
        {run.state === 'running' && (
          <Button size="sm" loading={stopping} onClick={() => { setStopping(true); void commands.cancelCliCommand(run.token) }}>Stop</Button>
        )}
        {run.outcome?.end === 'timed_out' && <p role="alert">The result is unknown. Check what changed before trying again.</p>}
        {run.error && <p role="alert">{run.error}</p>}
        {run.outcome?.truncated && <p className="text-xs text-(--color-fg-muted)">Only the end of the output is shown.</p>}
        {output && (
          // Long output scrolls, so the keyboard has to reach it.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <pre tabIndex={0} aria-label="Output" className="max-h-96 select-text overflow-auto rounded-md bg-(--color-bg) p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{output}</pre>
        )}
        {run.state === 'ended' && !output && <p className="text-(--color-fg-muted)">The command wrote nothing.</p>}
      </div>
    </Fold>
  )
}
