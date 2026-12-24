import { useMutation, useQueryClient } from '@tanstack/react-query'
import { usePlanningHome } from '../../hooks/usePlanningHome'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { Button } from '../ui/Button'
import { Notice } from './parts'

/** Shows the changes and specs of another store in this project, or with `null` those the project uses. */
export function useChooseStore(project: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (store: string | null) => unwrap(commands.choosePlanningStore(project, store)),
    onSuccess: async state => {
      client.setQueryData(['openspec-home', project], state)
      // Schemas, previews and reports of the other folder are no longer right.
      await Promise.all([invalidateSpecs(client, project), ...['spec-schemas', 'spec-review', 'spec-validation', 'openspec-report'].map(family =>
        client.invalidateQueries({ queryKey: [family, project] }))])
    },
  })
}

/** Above the lists: which store they come from, or why it cannot be read. */
export function StoreBanner({ project, onManage }: { project: string; onManage: () => void }) {
  const { data } = usePlanningHome(project)
  const choose = useChooseStore(project)
  if (!data || (!data.problem && !data.home?.store)) return null
  const { home, problem, chosen } = data
  return (
    <Notice
      tone={problem ? 'warning' : 'neutral'} role={problem ? 'alert' : undefined} className="mx-4 mt-3 flex-shrink-0 @sm:mx-5"
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-60 flex-1">
          {problem ? (
            <>
              <p className="font-medium">{chosen ? `The store ${chosen} cannot be read.` : 'The plans of this project are in a store that cannot be read.'}</p>
              <p className="mt-1 whitespace-pre-wrap text-(--color-fg-muted)">{problem}</p>
            </>
          ) : (
            <>
              {chosen ? 'You are working in the store' : 'The changes and specs of this project are in the store'} <strong>{home?.store}</strong>
              <span className="block break-all font-mono text-xs text-(--color-fg-muted)">{home?.folder}</span>
            </>
          )}
          {choose.error && <p role="alert" className="mt-1 text-(--color-danger-fg)">{errorMessage(choose.error)}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {chosen && <Button size="xs" loading={choose.isPending} onClick={() => choose.mutate(null)}>Leave this store</Button>}
          <Button size="xs" variant="ghost" onClick={onManage}>Stores…</Button>
        </div>
      </div>
    </Notice>
  )
}

/** For a dialog that writes: the store it writes to. Nothing for the files of the project itself. */
export function StoreLine({ project, className }: { project: string; className?: string }) {
  const home = usePlanningHome(project).data?.home
  if (!home?.store) return null
  return (
    <p className={cn('text-xs text-(--color-fg-muted)', className)}>
      In the store <strong className="text-(--color-fg)">{home.store}</strong>, <span className="break-all font-mono">{home.folder}</span>
    </p>
  )
}
