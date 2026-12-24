import { useEffect, useRef } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { BeadsSetupPlan } from '../../bindings'
import { useToolsReport } from '../../hooks/useTools'
import { cancelToolAction, commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { ToolManager } from '../tools/ToolManager'
import { Button } from '../ui/Button'
import { Notice } from './Problem'

interface Props {
  address: string
  onDone: () => void
  onCancel: () => void
}

/** Starts a Beads work list in a folder: first the exact command, then it runs, never the other way round. */
export function SetUpBeads({ address, onDone, onCancel }: Props) {
  const plan = useQuery({
    queryKey: ['beads-setup', address],
    queryFn: () => unwrap(commands.previewBeadsSetup(address)),
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })

  if (plan.isPending) return <p role="status" className="text-sm text-(--color-fg-muted)">Looking for Beads there…</p>
  if (plan.error) {
    return (
      <Notice title="Beads cannot be set up here now" details={errorMessage(plan.error)} actions={<Button size="sm" onClick={() => void plan.refetch()}>Try again</Button>}>
        BeadSpec+ could not prepare the command. Nothing was changed.
      </Notice>
    )
  }
  return plan.data.beads_installed
    ? <Confirm plan={plan.data} onDone={onDone} onCancel={onCancel} />
    : <MissingBeads address={address} onInstalled={() => void plan.refetch()} />
}

function MissingBeads({ address, onInstalled }: { address: string; onInstalled: () => void }) {
  const installed = useToolsReport(address).data?.tools.find(tool => tool.id === 'bd')?.installed
  const announce = useRef(onInstalled)
  useEffect(() => { announce.current = onInstalled })
  useEffect(() => { if (installed) announce.current() }, [installed])

  return (
    <section aria-label="Add Beads" className="flex flex-col gap-3">
      <p className="text-sm text-(--color-fg-muted)">
        Beads is not installed there yet. BeadSpec+ uses it to read and save issues. It is free and runs only on that computer.
      </p>
      <ToolManager targetPath={address} only="bd" start="install" />
    </section>
  )
}

function Confirm({ plan, onDone, onCancel }: { plan: BeadsSetupPlan; onDone: () => void; onCancel: () => void }) {
  const run = useMutation({
    mutationFn: () => unwrap(commands.runBeadsSetup(plan.address, plan.command_preview)),
    onSuccess: result => { if (result.succeeded) onDone() },
  })
  const running = useRef(false)
  useEffect(() => { running.current = run.isPending })
  useEffect(() => () => { if (running.current) void cancelToolAction() }, [])
  const failed = run.data && !run.data.succeeded ? run.data : null

  return (
    <section aria-label="Set up Beads" className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-medium text-(--color-fg)">Set up Beads here?</h3>
        <p className="mt-1 text-sm text-(--color-fg-muted)">
          This adds a folder named .beads to the project. Issue numbers will start with <strong className="font-medium text-(--color-fg)">{plan.prefix}-</strong>.
          {plan.starts_git && ' Beads keeps its history with Git, so it also starts a Git repository in the folder.'}
        </p>
      </div>
      <div>
        <p className="mb-1 text-xs text-(--color-fg-muted)">Runs on: {plan.environment_label}</p>
        <pre className="rounded-md bg-(--color-bg) p-3 font-mono text-xs whitespace-pre-wrap text-(--color-fg) [overflow-wrap:anywhere]">{plan.command_preview}</pre>
      </div>
      {failed && <Notice title="Beads was not set up" details={failed.output || undefined}>{failed.message}</Notice>}
      {run.error && <Notice title="Beads was not set up" details={errorMessage(run.error)}>The command was not run, or its result is not known.</Notice>}
      <div className="flex items-center justify-end gap-2">
        {run.isPending && <span role="status" className="mr-auto text-xs text-(--color-fg-muted)">Setting up. This can take a minute.</span>}
        {run.isPending
          ? <Button onClick={() => void cancelToolAction()}>Stop</Button>
          : <Button onClick={onCancel}>Not now</Button>}
        <Button variant="primary" loading={run.isPending} onClick={() => run.mutate()}>Run this command</Button>
      </div>
    </section>
  )
}
