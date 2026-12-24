import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { PublishOptions } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandAction } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { Fold } from '../shared/Panel'
import { RegistryAccount } from './RegistryAccount'

type TextOption = 'name' | 'version' | 'revision' | 'description' | 'registry_url'

const OPTIONS: readonly { key: TextOption; label: string; helper: string; placeholder?: string }[] = [
  { key: 'name', label: 'Pack name', helper: 'Preset: the name in pack.toml. The registry refuses another one.', placeholder: 'github-owner/pack' },
  { key: 'version', label: 'Version', helper: 'Preset: the version in pack.toml.', placeholder: '1.0.0' },
  { key: 'revision', label: 'Label of the release', helper: 'Such as a tag. Preset: the name of the branch.', placeholder: 'v1.0.0' },
  { key: 'description', label: 'Description of the release', helper: 'Preset: the description in pack.toml.' },
  { key: 'registry_url', label: 'Address of the registry', helper: 'Preset: the registry of the last sign-in, then registry.gascity.com. It also applies to the account above.', placeholder: 'https://registry.gascity.com' },
]
const START: PublishOptions = { path: '', name: null, version: null, revision: null, description: null, registry_url: null, allow_unscoped_name: false, validate: true }

/** The account at the registry, a publish request with a preview, and tools for an own registry. */
export function PublishPack() {
  const id = useId()
  const [options, setOptions] = useState(START)
  const [confirm, ask] = useState(false)
  const publish = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: ({ options, reviewed }: { options: PublishOptions; reviewed: string }) => unwrap(commands.submitPackPublish(options, reviewed)),
    onSettled: () => { ask(false); preview.reset() },
  })
  const preview = useMutation({ networkMode: 'always', retry: false, mutationFn: (options: PublishOptions) => unwrap(commands.previewPackPublish(options)) })
  const isBusy = preview.isPending || publish.isPending
  const restart = () => { ask(false); publish.reset(); preview.reset() }
  const set = (part: Partial<PublishOptions>) => { restart(); setOptions(now => ({ ...now, ...part })) }
  const checkbox = (key: 'allow_unscoped_name' | 'validate', label: string, text: string) => (
    <label className="flex items-start gap-2.5">
      <input type="checkbox" checked={options[key]} disabled={isBusy} onChange={event => set({ [key]: event.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" />
      <span>{label}<span className="block text-xs text-(--color-fg-muted)">{text}</span></span>
    </label>
  )

  return (
    <div className="space-y-5">
      <RegistryAccount registry={options.registry_url?.trim() || null} />
      <section className="space-y-3 border-t border-(--color-border) pt-4">
        <h3 className="font-semibold">Publish a version</h3>
        <p className="text-(--color-fg-muted)">Use a local Git checkout whose branch is clean and pushed to GitHub. In pack.toml, the pack needs a name such as github-owner/pack and a version. The preview submits nothing.</p>
        <Field id={id} label="Pack folder">
          <TextInput id={id} value={options.path} disabled={isBusy} spellCheck={false} autoCapitalize="none" onChange={event => set({ path: event.target.value })} placeholder="/path/to/pack" />
        </Field>
        <Fold summary="More options">
          <div className="space-y-3 p-4">
            {OPTIONS.map(({ key, label, helper, placeholder }) => (
              <Field key={key} id={`${id}-${key}`} label={label} helper={helper}>
                <TextInput
                  id={`${id}-${key}`} aria-describedby={`${id}-${key}-helper`} value={options[key] ?? ''} disabled={isBusy} spellCheck={key === 'description'} autoCapitalize="none" placeholder={placeholder}
                  onChange={event => set({ [key]: event.target.value || null })}
                />
              </Field>
            ))}
            {checkbox('validate', 'Let the registry check the request at once', 'Without this, the check runs later.')}
            {checkbox('allow_unscoped_name', 'Allow a name without the GitHub owner', 'The registry takes such a name only for a pack that already has it.')}
          </div>
        </Fold>
        <Button size="sm" loading={preview.isPending} disabled={!options.path.trim() || publish.isPending} onClick={() => { restart(); preview.mutate({ ...options, path: options.path.trim() }) }}>Preview request</Button>
        {publish.isError && <Notice tone="danger" role="alert">{errorMessage(publish.error)}</Notice>}
        {publish.isSuccess && <pre role="status" className="whitespace-pre-wrap break-all">{publish.data}</pre>}
        {preview.isError && <Notice tone="danger" role="alert">{errorMessage(preview.error)}</Notice>}
        {preview.isSuccess && (
          <div className="space-y-2">
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-(--color-bg) p-3 text-xs">{preview.data}</pre>
            {confirm ? (
              <div className="space-y-2">
                <p>This sends the repository, commit and pack details above to the registry using your local credentials. Accepted versions can become public.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={publish.isPending} onClick={() => ask(false)}>Cancel</Button>
                  <Button size="sm" variant="primary" loading={publish.isPending} onClick={() => publish.mutate({ options: { ...options, path: options.path.trim() }, reviewed: preview.data })}>Confirm submission</Button>
                </div>
              </div>
            ) : <Button size="sm" onClick={() => ask(true)}>Submit request…</Button>}
          </div>
        )}
      </section>
      <ReleaseTools />
    </div>
  )
}

/** For a registry of a team, which is a file that its makers write. */
function ReleaseTools() {
  const place = { projectPath: useActiveProject() }
  return (
    <section className="space-y-3 border-t border-(--color-border) pt-4">
      <h3 className="font-semibold">Own registry</h3>
      <p className="text-(--color-fg-muted)">A registry of a team is a file registry.toml in a repository or folder. These commands of Gas City write and check it. They submit nothing.</p>
      <div className="flex flex-wrap gap-2">
        <CommandAction program="gc" command="pack release stamp" place={place} fields={['registry.toml', 'pack-name', 'version', 'ref', 'source', 'path', 'commit', 'description', 'pack-description', 'replace']}>Add a version…</CommandAction>
        <CommandAction program="gc" command="pack release validate" place={place} fields={['registry.toml', 'pack', 'include-withdrawn']}>Check a registry…</CommandAction>
        <CommandAction program="gc" command="pack release hash" place={place} fields={['source', 'commit', 'path']}>Calculate a hash…</CommandAction>
        <CommandAction program="gc" command="pack release verify" place={place} fields={['source', 'hash', 'commit', 'path']}>Compare a hash…</CommandAction>
      </div>
    </section>
  )
}
