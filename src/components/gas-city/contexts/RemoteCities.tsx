import { useId, useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { RemoteCityContext } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandAction } from '../../cli/CommandAction'
import type { CliPlace } from '../../cli/form'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'

/** The contexts belong to this computer. A city or project is not needed. */
const HERE: CliPlace = { projectPath: null, cityPath: null }

const ACCESS = {
  open: { label: 'None', fields: [], explains: 'The city answers without a sign-in.' },
  credential: { label: 'Credential command', fields: ['credential-command'], explains: 'A command on this computer prints a short-lived token as JSON. Use this for a city behind a proxy that checks a sign-in.' },
  provider: { label: 'Credential provider', fields: ['credential-audience', 'credential-required-scopes', 'credential-org'], explains: 'The program in GC_CREDENTIAL_PROVIDER, or gasworks, gives a token for this audience. Enter the scopes as a JSON list, such as ["city:read"].' },
  grant: { label: 'Grant command', fields: ['grant-command'], explains: 'Reading needs no sign-in. A command on this computer signs each change.' },
} as const
const CONNECTION = ['ca-file', 'tls-server-name', 'timeout', 'insecure-skip-verify']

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
        <p className="text-(--color-fg-muted)">These contexts come from this computer’s Gas City settings. Use Check status to contact a city. In a folder without a city, <code>gc</code> uses the default context.</p>
        {list.isPending && <p role="status">Reading contexts…</p>}
        {list.error && <p role="alert">{errorMessage(list.error)}</p>}
        {!list.error && list.data?.length === 0 && <p>No saved contexts.</p>}
        {!list.error && list.data?.map(row => <RemoteCity key={row.key + (row.blocked ?? '')} row={row} />)}
        <Button size="sm" onClick={() => void list.refetch()} loading={list.isFetching}>Reload contexts</Button>
        <AddContext />
      </div>}
    </Panel>
  )
}

/** Asks how the city is reached first, so the form has only the fields for it. */
function AddContext() {
  const id = useId()
  const [access, setAccess] = useState<keyof typeof ACCESS>('open')
  const [connection, setConnection] = useState(false)
  const chosen = ACCESS[access]
  return (
    <section aria-label="Add a remote city" className="space-y-3 border-t border-(--color-border) pt-3">
      <h4 className="font-medium">Add a remote city</h4>
      <Field id={id} label="Sign-in" helper={chosen.explains}>
        <select id={id} value={access} aria-describedby={`${id}-helper`} onChange={event => setAccess(event.target.value as keyof typeof ACCESS)}
          className="h-(--control-h) w-full max-w-sm rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 text-sm text-(--color-fg)">
          {Object.entries(ACCESS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </Field>
      <label className="flex items-center gap-2"><input type="checkbox" checked={connection} onChange={event => setConnection(event.target.checked)} />Set certificate, server name or time limit</label>
      <CommandAction program="gc" command="context add" place={HERE} fields={['url', 'city', 'name', ...chosen.fields, ...(connection ? CONNECTION : [])]}
        intro={<div className="space-y-2">
          <p>Saves the address of a city on another computer in <code>contexts.toml</code>. The city is not contacted. The address must start with <code>https://</code>. Only an address of this computer, for example of a tunnel, can use <code>http://</code>.</p>
          {chosen.fields.length > 0 && <p>{chosen.explains}{access !== 'provider' && ' The command is saved as text, so do not write a token or password into it.'}</p>}
          {connection && <>
            <p>The CA file is a PEM bundle, given as an absolute path. The server name replaces the name that the certificate must have. A time limit looks like <code>120s</code>.</p>
            <InsecureWarning>With <strong>Insecure skip verify</strong>, the certificate is not checked.</InsecureWarning>
          </>}
        </div>}>Add a remote city…</CommandAction>
    </section>
  )
}

function InsecureWarning({ children }: { children: ReactNode }) {
  return <Notice tone="danger">{children} Another computer on the way can then pretend to be the city, read the credentials and change the answers. Use it only for tests in a network you control. For a private certificate, set a CA file.</Notice>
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
          <h4 className="flex flex-wrap items-center gap-2 font-medium">{row.name} · {row.city}
            {row.default && <Pill tone="info">Default</Pill>}
            {row.insecure && <Pill tone="danger">Certificate not checked</Pill>}
          </h4>
          <p className="text-xs text-(--color-fg-muted)">{row.origin}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!row.blocked && <Button size="sm" loading={read.isPending} disabled={change.isPending} onClick={() => { change.reset(); if (needsCredential) setAuthorize(true); else read.mutate() }}>Check status</Button>}
          {!row.default && <CommandAction program="gc" command="context use" place={HERE} preset={{ args: { name: row.name } }}
            intro={<p>In a folder without a city, <code>gc</code> then works on {row.city} at {row.origin}. This also applies to coding agents that run <code>gc</code> there. A city in the folder comes first. To have no default again, remove the context.</p>}>Make default…</CommandAction>}
          <CommandAction program="gc" command="context remove" place={HERE} preset={{ args: { name: row.name } }}
            intro={<p>Deletes the context {row.name} from this computer, with its address and helper settings. The city itself is not changed.{row.default && ' It is the default. Afterwards there is no default.'}</p>}>Remove…</CommandAction>
        </div>
      </div>
      {row.blocked && <p>BeadSpec+ cannot use this context. {row.blocked}</p>}
      {!row.blocked && row.read_only && !row.helper && <p>Read only. Use gc to sign changes with this context’s grant command.</p>}
      {!row.blocked && row.helper && <p className="text-xs">{needsCredential ? 'Requires a credential helper' : 'Changes require a signed grant'} · {row.helper}</p>}
      {authorize && <Dialog.Root open onOpenChange={setAuthorize}>
        <Dialog.Content>
          <Dialog.Header>Check status with a credential helper?</Dialog.Header>
          <Dialog.Body className="space-y-3 [overflow-wrap:anywhere]">
            <p>Context {row.name} · {row.city} · {row.origin}</p>
            <HelperWarning path={row.helper} />
            {row.insecure && <InsecureWarning>The certificate of this city is not checked.</InsecureWarning>}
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
            {row.insecure && <InsecureWarning>The certificate of this city is not checked.</InsecureWarning>}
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
  return <p>This runs <code>{path}</code> on this computer, with the arguments and shell syntax saved in <code>contexts.toml</code>. Continue only if you trust the program and have read the full saved command.</p>
}
