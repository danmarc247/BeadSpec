import { useId, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { Fold } from '../shared/Panel'
import { CopyCommand } from '../shared/CopyCommand'
import { shellCommand } from '../shared/commands'

type Change = { name: string; source: string | null }

/** These are the local user's CLI settings, independent of the public browser below. */
export function RegistrySettings() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [pending, setPending] = useState<Change | null>(null)
  const id = useId()
  const list = useQuery({
    queryKey: ['local-pack-registries'],
    queryFn: () => unwrap(commands.listPackRegistries()),
    enabled: open, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const change = useMutation({
    networkMode: 'always',
    mutationFn: ({ name, source }: Change) => unwrap(commands.changePackRegistry(name, source)),
    onSuccess: async (_, action) => {
      if (action.source) { setName(''); setSource('') }
      setPending(null)
      await list.refetch()
    },
    retry: false,
  })
  const ask = (action: Change | null) => {
    change.reset()
    setPending(action)
  }
  const busy = list.isFetching || change.isPending
  const duplicate = list.data?.some(row => row.name === name.trim())
  return (
    <Fold summary="Local registries and publishing">
      <div className="space-y-4 p-4 text-sm">
        <p className="text-(--color-fg-muted)">These settings apply to all cities on this computer. Gas City may create its default registry file on first use. The pack browser below always shows the public catalogue.</p>
        <Button size="sm" loading={list.isFetching} disabled={!!pending || change.isPending} onClick={() => open ? void list.refetch() : setOpen(true)}>
          {open ? 'Reload registries' : 'Show local registries'}
        </Button>
        {list.isError && <p role="alert">{errorMessage(list.error)}</p>}
        {open && list.isSuccess && (
          <>
            {list.data.length === 0 && <p>No registries configured.</p>}
            <ul className="divide-y divide-(--color-border)">
              {list.data.map(row => (
                <li key={row.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0 flex-1 break-all"><strong>{row.name}</strong><p className="text-xs text-(--color-fg-muted)">{row.source}</p></div>
                  <Button size="sm" disabled={busy || !!pending} aria-label={`Remove registry ${row.name}`} onClick={() => ask({ name: row.name, source: null })}>Remove…</Button>
                </li>
              ))}
            </ul>
            {pending ? (
              <div className="space-y-2 rounded-md border border-(--color-border) p-3">
                <p className="break-all">{pending.source
                  ? <>Register <strong>{pending.name}</strong> at {pending.source}? Gas City will save the address without fetching or validating the catalogue.</>
                  : <>Remove <strong>{pending.name}</strong> from this computer’s registry settings? Installed packs stay in place.</>}</p>
                {change.isError && <p role="alert">{errorMessage(change.error)}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={() => ask(null)}>Cancel</Button>
                  <Button variant={pending.source ? 'primary' : 'danger'} loading={change.isPending} onClick={() => change.mutate(pending)}>
                    {pending.source ? 'Confirm registration' : 'Confirm removal'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Field id={id} label="Registry name" error={duplicate ? 'This name is in use.' : undefined}>
                  <TextInput id={id} maxLength={64} value={name} onChange={event => setName(event.target.value)} placeholder="team" />
                </Field>
                <Field id={id + '-source'} label="Catalogue address" helper="Use an HTTPS URL without credentials or parameters, or an absolute local path.">
                  <TextInput id={id + '-source'} maxLength={2048} value={source} onChange={event => setSource(event.target.value)} placeholder="https://example.org/registry.toml" />
                </Field>
                <Button size="sm" disabled={busy || duplicate || !name.trim() || !source.trim()} onClick={() => ask({ name: name.trim(), source: source.trim() })}>Add registry…</Button>
                {change.isSuccess && <p role="status">Registry settings updated.</p>}
              </div>
            )}
          </>
        )}
        <PublishPreview />
      </div>
    </Fold>
  )
}

function PublishPreview() {
  const id = useId()
  const [path, setPath] = useState('')
  const [confirm, ask] = useState(false)
  const publish = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: (reviewed: string) => unwrap(commands.submitPackPublish(path.trim(), reviewed)),
    onSettled: () => { ask(false); preview.reset() },
  })
  const preview = useMutation({
    networkMode: 'always',
    mutationFn: (folder: string) => unwrap(commands.previewPackPublish(folder)),
    retry: false,
  })
  return (
    <div className="space-y-2 border-t border-(--color-border) pt-3">
      <h3 className="font-semibold">Preview a publish request</h3>
      <p className="text-(--color-fg-muted)">Use a trusted local Git checkout with a clean, pushed branch. Set the pack name to github-owner/pack and specify a version in pack.toml. The preview runs gc with --dry-run. Nothing is submitted.</p>
      <Field id={id} label="Pack folder">
        <TextInput id={id} value={path} disabled={preview.isPending || publish.isPending} onChange={event => { ask(false); publish.reset(); preview.reset(); setPath(event.target.value) }} placeholder="/path/to/pack" />
      </Field>
      <Button size="sm" loading={preview.isPending} disabled={!path.trim() || publish.isPending} onClick={() => { ask(false); publish.reset(); preview.mutate(path.trim()) }}>Preview request</Button>
      {publish.isError && <p role="alert">{errorMessage(publish.error)}</p>}
      {publish.isSuccess && <pre role="status" className="whitespace-pre-wrap break-all">{publish.data}</pre>}
      {preview.isError && <p role="alert">{errorMessage(preview.error)}</p>}
      {preview.isSuccess && (
        <div className="space-y-2">
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-(--color-bg) p-3 text-xs">{preview.data}</pre>
          {confirm ? <div className="space-y-2">
            <p>This sends the repository, commit and pack details above to the registry using your local credentials. Accepted versions can become public.</p>
            <Button size="sm" loading={publish.isPending} onClick={() => publish.mutate(preview.data)}>Confirm submission</Button>
            <Button size="sm" disabled={publish.isPending} onClick={() => ask(false)}>Cancel</Button>
          </div> : <Button size="sm" onClick={() => ask(true)}>Submit request…</Button>}
          <CopyCommand label="To submit after review, run this in your terminal" command={shellCommand('gc', 'pack', 'registry', 'publish', '--', path.trim())} />
        </div>
      )}
    </div>
  )
}
