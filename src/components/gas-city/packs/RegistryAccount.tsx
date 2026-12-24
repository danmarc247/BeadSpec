import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PublishRequest } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { formatRelative } from '../../../lib/format/date'
import { CommandAction } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Fold } from '../shared/Panel'
import { Pill } from '../shared/StatePill'

const KEY = 'pack-registry-account'
/** Steps that the maker of the pack has to take. */
const OWN_STEPS = ['fix_validation', 'respond_to_feedback', 'resubmit']
const STEPS: Record<string, string> = {
  await_validation: 'Waits for the check', fix_validation: 'Fix the errors and submit again', respond_to_feedback: 'Your answer is needed',
  await_registry_review: 'Waits for the registry', published: 'Published', resubmit: 'Work on the decision and submit again',
}

/** Who is signed in at the registry, and what became of the publish requests. Asks the registry only after a click. */
export function RegistryAccount({ registry }: { registry: string | null }) {
  const [asked, setAsked] = useState<{ registry: string | null } | null>(null)
  const isAsked = asked !== null && asked.registry === registry
  const place = { projectPath: useActiveProject() }
  const account = useQuery({
    queryKey: [KEY, registry], queryFn: () => unwrap(commands.getRegistryAccount(registry)),
    enabled: isAsked, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const show = () => { if (isAsked) void account.refetch(); else setAsked({ registry }) }
  const data = isAsked ? account.data : undefined
  return (
    <section aria-label="Account" className="space-y-3">
      <h3 className="font-semibold">Account at the registry</h3>
      <p className="text-(--color-fg-muted)">A publish request needs an account. The sign-in opens the page of the registry in the browser, and Gas City keeps its token on this computer.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={account.isFetching} onClick={show}>{data ? 'Ask again' : 'Show account and requests'}</Button>
        <CommandAction program="gc" command="pack registry login" place={place} preset={registry ? { flags: { 'registry-url': registry } } : undefined} fields={['label', 'device', 'no-browser', 'timeout']}>Sign in…</CommandAction>
      </div>
      {isAsked && account.isError && <Notice tone="danger" role="alert">{errorMessage(account.error)}</Notice>}
      {data && (
        <div role="status">
          {data.handle ? <p>Signed in as <strong>@{data.handle}</strong>.</p> : <p>Not signed in.</p>}
          {data.problem && <p className="mt-1 text-(--color-fg-muted) [overflow-wrap:anywhere]">Answer of Gas City: {data.problem}</p>}
        </div>
      )}
      {data?.handle && !data.problem && (data.requests.length === 0
        ? <p>This account has no publish requests.</p>
        : (
          <>
            {data.unread > 0 && <p>{data.unread === 1 ? 'One request has news.' : `${data.unread} requests have news.`}</p>}
            <div role="group" aria-label="Publish requests" className="space-y-2">{data.requests.map(request => <Request key={request.id} request={request} registry={registry} />)}</div>
          </>
        ))}
    </section>
  )
}

function Request({ request, registry }: { request: PublishRequest; registry: string | null }) {
  const [open, setOpen] = useState(false)
  const details = useQuery({
    queryKey: [KEY, registry, request.id, request.updated_at], queryFn: () => unwrap(commands.getPublishRequest(request.id, registry)),
    enabled: open, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const shown = details.data ?? request
  return (
    <Fold
      onToggle={setOpen}
      summary={(
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium text-(--color-fg) [overflow-wrap:anywhere]">{request.name} {request.version}</span>
          <Pill tone={request.next_step === 'published' ? 'success' : OWN_STEPS.includes(request.next_step) ? 'warning' : 'neutral'}>{STEPS[request.next_step] ?? (request.next_step || request.status)}</Pill>
          {request.unread && <Pill tone="info">News</Pill>}
          {request.updated_at && <span className="text-xs">{formatRelative(request.updated_at)}</span>}
        </span>
      )}
    >
      <div className="space-y-2 px-4 py-3 [overflow-wrap:anywhere]">
        {details.isFetching && <p role="status">Reading the request…</p>}
        {details.isError && <Notice tone="danger" role="alert">{errorMessage(details.error)}</Notice>}
        {shown.reason && <p>{shown.reason}</p>}
        {shown.validation_error && <p>Result of the check: {shown.validation_error}</p>}
        <p className="text-xs text-(--color-fg-muted)">{[`Request ${shown.id}`, `Status ${shown.status}`, shown.repository, shown.commit?.slice(0, 12)].filter(Boolean).join(' · ')}</p>
        {details.data && (details.data.comments.length === 0 ? <p className="text-(--color-fg-muted)">There are no comments.</p> : (
          <ul aria-label="Comments" className="space-y-2">
            {details.data.comments.map((comment, i) => (
              <li key={i} className="rounded-md bg-(--color-bg) px-3 py-2">
                <p className="text-xs text-(--color-fg-muted)">@{comment.author}{comment.at && `, ${formatRelative(comment.at)}`}</p>
                <p className="whitespace-pre-wrap">{comment.text}</p>
              </li>
            ))}
          </ul>
        ))}
        {request.next_step === 'respond_to_feedback' && <p className="text-(--color-fg-muted)">Gas City cannot send an answer. Write it on the account page of the registry.</p>}
      </div>
    </Fold>
  )
}
