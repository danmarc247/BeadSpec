import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { PackCatalogue, PackRegistry } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { formatRelative } from '../../../lib/format/date'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { Fold } from '../shared/Panel'
import { CATALOGUE } from './usePacks'

interface Change { name: string; source: string | null; check: boolean }

/** The registries in the settings of Gas City on this computer. Their packs are in the list below. */
export function RegistrySettings({ catalogue }: { catalogue: PackCatalogue }) {
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const client = useQueryClient()
  const id = useId()
  const change = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: ({ name, source, check }: Change) => unwrap(commands.changePackRegistry(name, source, check)),
    onSuccess: async (_, action) => {
      if (action.source) { setName(''); setSource('') }
      setRemoving(null)
      await client.invalidateQueries({ queryKey: CATALOGUE })
    },
  })
  const { registries, registries_problem: problem } = catalogue
  const asked = change.variables
  const failed = change.isError ? asked : undefined
  const isDuplicate = registries.some(entry => entry.name === name.trim())
  const isEmpty = !name.trim() || !source.trim()
  const add = (check: boolean) => change.mutate({ name: name.trim(), source: source.trim(), check })

  return (
    <Fold summary={`Registries (${1 + registries.filter(({ preset }) => !preset).length})`}>
      <div className="space-y-4 p-4 text-sm">
        <p className="text-(--color-fg-muted)">A registry is a list of packs. The list below contains the public registry and the ones added here. They apply to all cities on this computer.</p>
        {problem && <Notice tone="danger" role="alert">{problem}</Notice>}
        <ul aria-label="Registries" className="divide-y divide-(--color-border)">
          <li className="py-2"><strong>Public registry</strong><p className="text-xs text-(--color-fg-muted)">registry.gascity.com</p></li>
          {registries.map(entry => (
            <li key={entry.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 flex-1 basis-60 [overflow-wrap:anywhere]">
                <strong>{entry.name}</strong>
                <p className="text-xs text-(--color-fg-muted)">{entry.source ?? 'The address is hidden, because it contains access data'}</p>
                <p className="text-xs text-(--color-fg-muted)">{stateOf(entry)}</p>
              </div>
              <Button size="sm" disabled={change.isPending} aria-label={`Remove registry ${entry.name}`} onClick={() => { change.reset(); setRemoving(entry.name) }}>Remove…</Button>
              {removing === entry.name && (
                <div className="basis-full space-y-2 rounded-md border border-(--color-border) p-3">
                  <p>Remove {entry.name} from the settings of Gas City? Its packs are then no longer listed. Packs that a city already has stay.</p>
                  {failed?.source === null && <p role="alert">{errorMessage(change.error)}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={change.isPending} onClick={() => setRemoving(null)}>Cancel</Button>
                    <Button size="sm" variant="danger" loading={change.isPending} onClick={() => change.mutate({ name: entry.name, source: null, check: false })}>Remove</Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        <form className="space-y-3 border-t border-(--color-border) pt-3" onSubmit={event => { event.preventDefault(); if (!isEmpty && !isDuplicate) add(true) }}>
          <h3 className="font-semibold">Add a registry</h3>
          <Field id={id} label="Registry name" error={isDuplicate ? 'This name is in use.' : undefined}>
            <TextInput id={id} maxLength={64} value={name} spellCheck={false} autoCapitalize="none" onChange={event => { change.reset(); setName(event.target.value) }} placeholder="team" />
          </Field>
          <Field id={`${id}-source`} label="Address" helper="An HTTPS address without credentials or parameters, or the full path of a folder or registry.toml.">
            <TextInput id={`${id}-source`} maxLength={2048} value={source} spellCheck={false} autoCapitalize="none" onChange={event => { change.reset(); setSource(event.target.value) }} placeholder="https://example.org/registry.toml" />
          </Field>
          {failed?.source && <Notice tone="danger" role="alert">{errorMessage(change.error)}{failed.check && ' Nothing was saved.'}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" type="submit" loading={change.isPending && asked?.source !== null} disabled={isEmpty || isDuplicate || change.isPending}>Check and add</Button>
            {failed?.source && failed.check && <Button size="sm" onClick={() => add(false)}>Save without a check</Button>}
          </div>
          {change.isSuccess && <p role="status">{asked?.source ? 'The registry was added.' : 'The registry was removed.'}</p>}
        </form>
      </div>
    </Fold>
  )
}

function stateOf({ preset, count, read_at, problem }: PackRegistry): string {
  if (preset) return 'The preset of Gas City. The public registry contains its packs.'
  const packs = `${count} ${count === 1 ? 'pack' : 'packs'}`
  if (problem) return read_at ? `${problem}. Saved list with ${packs} from ${formatRelative(read_at)}` : problem
  return `${packs}, read ${formatRelative(read_at!)}`
}
