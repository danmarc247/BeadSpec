import { useQuery } from '@tanstack/react-query'
import type { LifecycleAction, LifecycleOperation, OperationActions } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { hookLabel, modeLabel } from '../../lib/openspec/lifecycle'
import { Button } from '../ui/Button'
import { Chip, Notice, Section } from './parts'

/** What an agent does before and after one step of a change. */
export const useOperationActions = (project: string, operation: LifecycleOperation, enabled = true) => useQuery({
  queryKey: ['openspec-lifecycle-actions', project, operation],
  queryFn: () => unwrap(commands.listLifecycleActions(project, operation)),
  enabled, retry: false, staleTime: 30_000,
})

export const ModeChip = ({ mode }: { mode: string }) => <Chip tone={mode === 'auto' ? 'info' : 'neutral'}>{modeLabel(mode)}</Chip>

/** Title, description and instructions of one action. */
export function ActionText({ action }: { action: Pick<LifecycleAction, 'title' | 'instructions'> & { description: string | null } }) {
  return (
    <>
      {action.description && <p className="text-(--color-fg-muted)">{action.description}</p>}
      <details className="text-xs">
        <summary className="cursor-pointer text-(--color-fg-muted)">Instructions for the agent</summary>
        <p className="mt-1 whitespace-pre-wrap text-(--color-fg) select-text [overflow-wrap:anywhere]">{action.instructions}</p>
      </details>
    </>
  )
}

const stepsOf = (operation: 'create' | 'apply' | 'archive', { before, completed }: OperationActions) =>
  [[`change.${operation}.before`, before], [`change.${operation}.completed`, completed]] as const

/** The actions of the steps that are ahead of a change. Nothing is shown when there are none. */
export function ChangeActions({ project, change }: { project: string; change: string }) {
  const apply = useOperationActions(project, { operation: 'apply', change })
  const archive = useOperationActions(project, { operation: 'archive', change })
  if (!apply.data || !archive.data) return null
  const steps = [...stepsOf('apply', apply.data), ...stepsOf('archive', archive.data)].filter(([, actions]) => actions.length > 0)
  const problem = apply.data.problem ?? archive.data.problem
  if (steps.length === 0 && !problem) return null
  return (
    <Section title="Actions for agents">
      {problem && <Notice tone="warning" className="mb-2"><span className="whitespace-pre-wrap">OpenSpec cannot use the actions. {problem}</span></Notice>}
      <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border) text-sm">
        {steps.map(([hook, actions]) => (
          <li key={hook} className="px-3 py-2">
            <p className="text-xs text-(--color-fg-subtle)">{hookLabel(hook)}</p>
            <ul className="mt-1 space-y-2">
              {actions.map(action => (
                <li key={action.id} className="space-y-1">
                  <p className="flex flex-wrap items-center gap-2 text-(--color-fg)">{action.title}<ModeChip mode={action.mode} /></p>
                  <ActionText action={action} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** The actions of several changes, each one once. */
export function allActions(lists: readonly OperationActions[]): OperationActions {
  const once = (actions: LifecycleAction[]) => [...new Map(actions.map(action => [action.id, action])).values()]
  return { before: once(lists.flatMap(({ before }) => before)), completed: once(lists.flatMap(({ completed }) => completed)), problem: null }
}

/** Says which actions are left out when BeadSpec+, and no agent, does the step. */
export function SkippedActions({ operation, actions, onPrompt }: {
  operation: 'create' | 'archive'; actions: OperationActions | undefined; onPrompt?: () => void
}) {
  const skipped = actions ? stepsOf(operation, actions).flatMap(([hook, list]) => list.map(action => ({ hook, action }))) : []
  if (skipped.length === 0) return null
  return (
    <Notice tone="info" action={onPrompt && <Button size="xs" onClick={onPrompt}>Prompt for an agent…</Button>}>
      <p>BeadSpec+ does not run the actions of this project for this step. An agent runs them when it does the step.</p>
      <ul className="mt-1 list-disc pl-5 text-(--color-fg-muted)">
        {skipped.map(({ hook, action }) => <li key={`${hook} ${action.id}`}>{action.title} ({hookLabel(hook).toLowerCase()})</li>)}
      </ul>
    </Notice>
  )
}
