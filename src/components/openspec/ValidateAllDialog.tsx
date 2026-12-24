import { useQuery } from '@tanstack/react-query'
import type { ValidationItem } from '../../bindings'
import type { OpenSpecState } from '../../hooks/useHashState'
import { commands, unwrap } from '../../ipc'
import { explainItem } from '../../lib/openspec/validation'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Skeleton } from '../ui/Skeleton'
import { Chip, IssueNotice, Notice } from './parts'
import { StoreLine } from './PlanningStore'

interface ValidateAllDialogProps { project: string; onClose: () => void; onOpen: (state: OpenSpecState) => void }

export function ValidateAllDialog({ project, onClose, onOpen }: ValidateAllDialogProps) {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['spec-validation-all', project],
    queryFn: () => unwrap(commands.validateSpecs(project, null)),
    staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })
  const failed = data?.items.filter(item => !item.valid) ?? []
  const hints = data?.items.filter(item => item.valid) ?? []
  const open = ({ id, kind }: ValidationItem) => onOpen(kind === 'spec' ? { tab: 'specs', spec: id } : { change: id, section: 'overview' })

  return (
    <Dialog.Root open onOpenChange={next => { if (!next) onClose() }}>
      <Dialog.Content className="flex max-h-[85vh] max-w-3xl flex-col">
        <Dialog.Header>Check all changes and specs</Dialog.Header>
        <Dialog.Body className="min-h-0 flex-1 space-y-5 overflow-y-auto">
          <StoreLine project={project} />
          {isFetching ? (
            <div role="status" className="space-y-3">
              <p>Checking…</p>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : error ? (
            <Notice tone="danger" role="alert">{String(error)}</Notice>
          ) : data && (
            <>
              <Notice tone={failed.length > 0 ? 'danger' : 'success'} role="status">
                {data.total === 0 ? 'There is nothing to check yet.'
                  : failed.length === 0 ? `All ${data.total} changes and specs follow the OpenSpec format.`
                  : `${failed.length} of ${data.total} have errors. The others follow the OpenSpec format.`}
              </Notice>
              <Results title="Errors" items={failed} onOpen={open} />
              <Results title="Hints" items={hints} onOpen={open} />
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

function Results({ title, items, onOpen }: { title: string; items: ValidationItem[]; onOpen: (item: ValidationItem) => void }) {
  if (items.length === 0) return null
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-(--color-fg)">{title}</h3>
      <ul className="space-y-4">
        {items.map(item => (
          <li key={`${item.kind} ${item.id}`}>
            <div className="mb-1.5 flex items-center gap-2">
              <Button variant="link" size="xs" className="px-0 h-6 truncate font-mono" onClick={() => onOpen(item)}>{item.id}</Button>
              <Chip>{item.kind === 'spec' ? 'Main spec' : 'Change'}</Chip>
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
        ))}
      </ul>
    </section>
  )
}
