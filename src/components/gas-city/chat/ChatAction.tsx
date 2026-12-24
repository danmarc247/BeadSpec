import type { ReactNode } from 'react'
import type { ChatAction, ChatPlan, ChatResult } from '../../../bindings'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandText } from '../../tools/parts'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Skeleton } from '../../ui/Skeleton'
import { useChatAction } from './useChat'

/** Everything an action does, before it runs. */
export function PlanText({ plan, place }: { plan: ChatPlan; place: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="mb-1 text-xs text-(--color-fg-muted)">Runs on: {place}</p>
        <CommandText testId="chat-command" command={plan.command} />
      </div>
      {plan.changes.length > 0 && (
        <ul aria-label="What changes" className="list-disc space-y-1 pl-5 text-sm text-(--color-fg-muted)">
          {plan.changes.map(change => <li key={change}>{change}</li>)}
        </ul>
      )}
    </div>
  )
}

export function ResultText({ result }: { result: ChatResult }) {
  return (
    <div role={result.succeeded ? 'status' : 'alert'} className="flex flex-col gap-2 rounded-lg bg-(--color-surface) p-4 text-sm">
      <p className="flex flex-wrap items-center gap-2 text-(--color-fg)">
        <Badge variant={result.succeeded ? 'success' : 'danger'}>{result.succeeded ? 'Done' : 'Failed'}</Badge>
        <span>{result.message}</span>
      </p>
      {result.output && (
        <details open={!result.succeeded}>
          <summary className="cursor-pointer text-xs text-(--color-fg-muted)">Output</summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-sm border border-(--color-border) bg-(--color-bg) p-2 font-mono text-xs break-words whitespace-pre-wrap text-(--color-fg-muted)">{result.output}</pre>
        </details>
      )}
    </div>
  )
}

/** Shows the command first and runs it after the click. */
export function ChatActionDialog({ action, title, label, place, danger = false, children, onClose }: {
  action: ChatAction
  title: string
  /** The button that runs it. */
  label: string
  place: string
  danger?: boolean
  children?: ReactNode
  onClose: () => void
}) {
  const { plan, run } = useChatAction(action)
  const failure = plan.error ?? run.error
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !run.isPending) onClose() }}>
      <Dialog.Content data-tour="chat-action">
        <Dialog.Header>{title}</Dialog.Header>
        <Dialog.Body className="flex flex-col gap-4">
          {children}
          {plan.isPending && <div role="status" aria-label="Preparing the command"><Skeleton className="h-16 w-full" /></div>}
          {plan.data && !run.data?.succeeded && <PlanText plan={plan.data} place={place} />}
          {failure && <p role="alert" className="text-(--color-danger-fg)">{errorMessage(failure)}</p>}
          {run.data && <ResultText result={run.data} />}
        </Dialog.Body>
        <Dialog.Footer>
          {run.data?.succeeded
            ? <Button variant="primary" onClick={onClose}>Close</Button>
            : (
              <>
                <Button variant="ghost" disabled={run.isPending} onClick={onClose}>Cancel</Button>
                <Button
                  variant={danger ? 'danger' : 'primary'} disabled={!plan.data} loading={run.isPending}
                  onClick={() => { if (plan.data) run.mutate(plan.data.command) }}
                >
                  {run.data ? 'Try again' : label}
                </Button>
              </>
            )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
