import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CliCommand, CliOutcome, CliPreview, CliProgram, CliRequest_Deserialize } from '../../bindings'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { useCliRuns } from '../../stores/cliRuns'
import { addressOf, riskOf, type CliDraft, type CliPlace } from './form'

/** A command that asks before it runs. It was checked, and its token runs exactly this. */
export interface CommandQuestion {
  preview: CliPreview
  request: CliRequest_Deserialize
}

/** Says why a command cannot run where the project or city is View only, or null. */
export function useRefusal(place: CliPlace) {
  const isViewOnly = useIsViewOnly(addressOf(place))
  return (command: CliCommand, draft: CliDraft) =>
    isViewOnly && command.scope !== 'machine' && command.mode !== 'agent' && riskOf(command, draft) !== 'read' ? viewOnlyExplanation() : null
}

/**
 * The way from an entered command to its result: check it, ask, then run it here or open a terminal.
 * `onEnd` hears about every command that ran, also about one that failed.
 */
export function useCommandRun(program: CliProgram, command: CliCommand | undefined, onEnd?: (outcome: CliOutcome) => void) {
  const queryClient = useQueryClient()
  const { add, end } = useCliRuns.getState()
  const [question, setQuestion] = useState<CommandQuestion | null>(null)
  const [line, setLine] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)

  const run = async ({ preview, request }: CommandQuestion) => {
    setQuestion(null)
    setToken(preview.token)
    add({ token: preview.token, name: [program, ...request.command].join(' '), line: preview.command, state: 'running' })
    try {
      const outcome = await unwrap(commands.runCliCommand(request, preview.token))
      end(preview.token, { state: 'ended', outcome })
      onEnd?.(outcome)
    } catch (error) {
      end(preview.token, { state: 'failed', error: errorMessage(error) })
    }
    // Any part of the app can show what the command has changed, also when it failed halfway.
    if (preview.risk !== 'read') void queryClient.invalidateQueries()
  }
  const check = useMutation({
    mutationFn: (request: CliRequest_Deserialize) => unwrap(commands.previewCliCommand(request)),
    onSuccess: (preview, request) => {
      setLine(preview.command)
      if (command?.mode === 'agent') return
      if (preview.mode === 'terminal' || preview.asks) setQuestion({ preview, request })
      else void run({ preview, request })
    },
  })
  const terminal = useMutation({
    mutationFn: ({ preview, request }: CommandQuestion) => unwrap(commands.openCliInTerminal(request, preview.token)),
    onSettled: () => setQuestion(null),
  })
  const reset = () => { setQuestion(null); setLine(null); setToken(null); check.reset(); terminal.reset() }
  return { check, terminal, run, question, setQuestion, line, setLine, token, reset }
}
