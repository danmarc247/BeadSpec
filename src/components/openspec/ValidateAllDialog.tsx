import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ValidationItem, ValidationScope } from '../../bindings'
import type { OpenSpecState } from '../../hooks/useHashState'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { explainItem } from '../../lib/openspec/validation'
import { Button } from '../ui/Button'
import { Choice } from '../ui/Choice'
import { Dialog } from '../ui/Dialog'
import { Skeleton } from '../ui/Skeleton'
import { Chip, IssueNotice, Notice } from './parts'
import { StoreLine } from './PlanningStore'
import type { OpenSpecTool } from './WorkspaceTools'

interface ValidateAllDialogProps {
  project: string
  onClose: () => void
  onOpen: (state: OpenSpecState) => void
  onOpenTool: (tool: OpenSpecTool) => void
}

export function ValidateAllDialog({ project, onClose, onOpen, onOpenTool }: ValidateAllDialogProps) {
  const [archived, setArchived] = useState(false)
  const [strict, setStrict] = useState(false)
  const scope: ValidationScope = archived ? { kind: 'archived' } : { kind: 'all', strict }
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['spec-validation-all', project, scope],
    queryFn: () => unwrap(commands.validateSpecs(project, scope)),
    staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })
  const failed = data?.items.filter(item => !item.valid) ?? []
  const hints = data?.items.filter(item => item.valid) ?? []
  /** What an item is, and where it is corrected. */
  const describe = ({ id, kind }: ValidationItem): { name: string; what: string; open: () => void } => {
    if (kind === 'spec') return { name: id, what: 'Main spec', open: () => onOpen({ tab: 'specs', spec: id }) }
    if (kind === 'change') return { name: id, what: archived ? 'Archived change' : 'Change', open: () => onOpen({ change: id, section: 'overview' }) }
    if (id === 'lifecycle') return { name: 'Lifecycle actions', what: 'Project configuration', open: () => onOpenTool('lifecycle') }
    return { name: id, what: 'Project configuration', open: () => onOpenTool('configuration') }
  }

  return (
    <Dialog.Root open onOpenChange={next => { if (!next) onClose() }}>
      <Dialog.Content className="flex max-h-[85vh] max-w-3xl flex-col">
        <Dialog.Header>Check all changes and specs</Dialog.Header>
        <Dialog.Body className="min-h-0 flex-1 space-y-5 overflow-y-auto">
          <StoreLine project={project} />
          <div className="@container space-y-3">
            <div role="radiogroup" aria-label="What to check" className="grid gap-2 @compact:grid-cols-2">
              <Choice name="check-scope" value="all" checked={!archived} onChoose={() => setArchived(false)} mark={false}>
                <span><span className="block font-medium">Active changes and specs</span><span className="block text-xs text-(--color-fg-muted)">The format of the documents and the project configuration</span></span>
              </Choice>
              <Choice name="check-scope" value="archived" checked={archived} onChoose={() => setArchived(true)} mark={false}>
                <span><span className="block font-medium">Archived changes</span><span className="block text-xs text-(--color-fg-muted)">Whether all their tasks are done</span></span>
              </Choice>
            </div>
            {!archived && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={strict} onChange={event => setStrict(event.target.checked)} className="mt-1 accent-(--color-accent)" />
                <span>Strict: a warning counts as an error</span>
              </label>
            )}
          </div>
          {isFetching ? (
            <div role="status" className="space-y-3">
              <p>Checking…</p>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : error ? (
            <Notice tone="danger" role="alert"><span className="whitespace-pre-wrap">{errorMessage(error, 'Validation failed.')}</span></Notice>
          ) : data && (
            <>
              <Notice tone={failed.length > 0 ? 'danger' : 'success'} role="status">{summary(archived, data.total, failed.length)}</Notice>
              <Results title={archived ? 'Unfinished tasks' : strict ? 'Errors and warnings' : 'Errors'} items={failed} describe={describe} />
              <Results title="Hints" items={hints} describe={describe} />
            </>
          )}
        </Dialog.Body>
        <Dialog.Footer>
          <Button variant="ghost" size="sm" disabled={isFetching} onClick={() => void refetch()}>Check again</Button>
          <Button size="sm" onClick={onClose}>Close</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function summary(archived: boolean, total: number, failed: number): string {
  if (total === 0) return archived ? 'There are no archived changes.' : 'There is nothing to check yet.'
  if (archived) return failed === 0 ? `All tasks of ${total} archived changes are done.` : `${failed} of ${total} archived changes have unfinished tasks.`
  return failed === 0 ? `All ${total} follow the OpenSpec format.` : `${failed} of ${total} have errors. The others follow the OpenSpec format.`
}

function Results({ title, items, describe }: {
  title: string; items: ValidationItem[]; describe: (item: ValidationItem) => { name: string; what: string; open: () => void }
}) {
  if (items.length === 0) return null
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-(--color-fg)">{title}</h3>
      <ul className="space-y-4">
        {items.map(item => {
          const { name, what, open } = describe(item)
          return <li key={`${item.kind} ${item.id}`}>
            <div className="mb-1.5 flex items-center gap-2">
              <Button variant="link" size="xs" className="h-6 min-w-0 justify-start truncate px-0 font-mono" onClick={open}>{name}</Button>
              <Chip>{what}</Chip>
            </div>
            <div className="space-y-1.5">
              {explainItem(item).map((issue, i) => (
                <div key={i}>
                  {issue.requirement && <p className="mb-1 text-xs text-(--color-fg-subtle)">{[issue.capability, issue.requirement].filter(Boolean).join(' / ')}</p>}
                  <IssueNotice issue={issue} />
                </div>
              ))}
            </div>
          </li>
        })}
      </ul>
    </section>
  )
}
