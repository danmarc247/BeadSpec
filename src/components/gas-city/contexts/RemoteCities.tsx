import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { RemoteCityContext } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Panel } from '../shared/Panel'

/** These are named contexts on this computer, independent of the current
 * project and local city. Opening the list never contacts a remote host. */
export function RemoteCities() {
  const [open, setOpen] = useState(false)
  const list = useQuery({
    queryKey: ['remote-city-contexts'], enabled: open, retry: false,
    queryFn: () => unwrap(commands.listRemoteCities()),
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  return (
    <Panel title="Remote cities" icon="Globe" aside={<Button size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
      {open ? 'Hide contexts' : 'Saved contexts'}
    </Button>}>
      {open && <div className="space-y-3 p-4 text-sm">
        <p className="text-(--color-fg-muted)">These contexts come from this computer’s Gas City settings. Use Check status to contact a city. Your default context stays the same.</p>
        {list.isPending && <p role="status">Reading contexts…</p>}
        {list.error && <p role="alert">{errorMessage(list.error)}</p>}
        {!list.error && list.data?.length === 0 && <p>No saved contexts. Use <code>gc context add</code> in a terminal to register a city.</p>}
        {!list.error && list.data?.map(row => <RemoteCity key={row.key + (row.blocked ?? '')} row={row} />)}
        <Button size="sm" onClick={() => void list.refetch()} loading={list.isFetching}>Reload contexts</Button>
      </div>}
    </Panel>
  )
}

function RemoteCity({ row }: { row: RemoteCityContext }) {
  const [confirm, setConfirm] = useState(false)
  const [authorize, setAuthorize] = useState(false)
  const needsCredential = !!row.helper && !row.read_only
  // Use mutations for both requests so tab focus, reconnect and invalidation
  // can never initiate a remote connection without the user's action.
  const read = useMutation({
    mutationFn: () => needsCredential ? unwrap(commands.accessRemoteCity(row.key, null)) : unwrap(commands.readRemoteCity(row.key)),
    retry: false, networkMode: 'always',
  })
  const change = useMutation({
    mutationFn: (paused: boolean) => row.helper ? unwrap(commands.accessRemoteCity(row.key, paused)) : unwrap(commands.pauseRemoteCity(row.key, paused)),
    retry: false, networkMode: 'always',
    onSuccess: () => {
      setConfirm(false)
      if (needsCredential) read.reset()
      else read.mutate()
    },
  })
  const status = read.data
  const label = status?.paused ? 'Resume' : 'Pause'
  return (
    <section aria-label={row.name} className="space-y-2 border-t border-(--color-border) pt-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-medium">{row.name} · {row.city}</h4>
          <p className="text-xs text-(--color-fg-muted)">{row.origin}</p>
        </div>
        {!row.blocked && <Button size="sm" loading={read.isPending} disabled={change.isPending} onClick={() => { change.reset(); if (needsCredential) setAuthorize(true); else read.mutate() }}>Check status</Button>}
      </div>
      {row.blocked && <p>{row.blocked}</p>}
      {!row.blocked && row.read_only && !row.helper && <p>Read only. Use gc to sign changes with this context’s grant command.</p>}
      {!row.blocked && row.helper && <p className="text-xs">{needsCredential ? 'Requires a credential helper' : 'Changes require a signed grant'} · {row.helper}</p>}
      {authorize && <Dialog.Root open onOpenChange={setAuthorize}>
        <Dialog.Content>
          <Dialog.Header>Check status with a credential helper?</Dialog.Header>
          <Dialog.Body className="space-y-3 [overflow-wrap:anywhere]">
            <p>Context {row.name} · {row.city} · {row.origin}</p>
            <HelperWarning path={row.helper} />
          </Dialog.Body>
          <Dialog.Footer>
            <Button onClick={() => setAuthorize(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => { setAuthorize(false); read.mutate() }}>Run helper and check</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>}
      {!confirm && change.error && <p role="alert">{errorMessage(change.error)}</p>}
      {read.error && <p role="alert">{errorMessage(read.error)}</p>}
      {change.isSuccess && <p role="status">Remote request completed. Status may take a few seconds to catch up.</p>}
      {status && <div className="flex flex-wrap items-center gap-3">
        <p>{status.paused ? 'Paused' : 'Running'} · {status.running ?? '—'} of {status.agents ?? '—'} agents running · {status.rigs ?? '—'} rigs{status.partial && ' · Incomplete report'}</p>
        {(!row.read_only || row.helper) && !change.isError && <Button size="sm" onClick={() => setConfirm(true)}>{label} remote city…</Button>}
      </div>}
      {confirm && status && <Dialog.Root open onOpenChange={open => { if (!change.isPending) setConfirm(open) }}>
        <Dialog.Content>
          <Dialog.Header>{label} remote city {row.city}?</Dialog.Header>
          <Dialog.Body className="space-y-3 [overflow-wrap:anywhere]">
            <p>Context {row.name} · {row.origin}</p>
            <HelperWarning path={row.helper} />
            <p>{status.paused ? 'Agents can pick up work again and use paid tokens.' : 'The city will stop assigning new work. Current work can continue.'}</p>
            {change.error && <p role="alert">{errorMessage(change.error)}</p>}
          </Dialog.Body>
          <Dialog.Footer>
            <Button disabled={change.isPending} onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="primary" loading={change.isPending} disabled={change.isError} onClick={() => change.mutate(!status.paused)}>{label}</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>}
    </section>
  )
}

function HelperWarning({ path }: { path: string | null }) {
  if (!path) return null
  return <p>This runs <code>{path}</code> on this computer with arguments from <code>contexts.toml</code>. Continue only if you trust the executable and have reviewed the full saved command.</p>
}
