import { useId, useState } from 'react'
import type { CityPatch, CitySettings, PatchKind, PatchOffer } from '../../../bindings'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { PackChangeDialog } from '../packs/PackChangeDialog'
import { useCity } from '../shared/cityContext'
import { Nothing, Panel } from '../shared/Panel'
import { EditSettings } from './EditSettings'
import { FIELD } from './SettingField'
import { PATCH_KINDS, patchTitle, setIn, targetText, wordsFor } from './settingsModel'

type Action = { kind: 'edit' | 'remove'; patch: CityPatch } | { kind: 'add' }

/** Changes that the city makes to its agents, rigs and providers, also to those of packs. */
export function PatchPanel({ settings, canEdit }: { settings: CitySettings; canEdit: boolean }) {
  const { city } = useCity()
  const [action, setAction] = useState<Action | null>(null)
  const close = () => setAction(null)
  const { patches, offers } = settings
  return (
    <Panel title="Patches" icon="Pencil">
      <p className="px-4 pt-3 text-sm text-(--color-fg-muted)">A patch changes single settings of an agent, rig, provider or session without a change to the pack it comes from. It stays when the pack is updated.</p>
      {patches.length === 0
        ? <Nothing icon="Pencil">This city has no patches.</Nothing>
        : (
          <ul aria-label="Patches" className="divide-y divide-(--color-border) pt-1">
            {patches.map(patch => {
              const isEditable = canEdit && EDITABLE.includes(patch.place.file)
              return (
                <li key={`${patch.place.file} ${patch.place.kind} ${patch.place.at}`} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1 basis-60 [overflow-wrap:anywhere]">
                    <p><span className="font-medium">{patchTitle(patch.place)}</span> <code className="font-mono text-xs text-(--color-fg-muted)">{patch.place.file}</code></p>
                    <ul className="mt-1 space-y-0.5 text-(--color-fg-muted)">
                      {setIn(patch).map(setting => <li key={setting.key}>{setting.label}: {wordsFor(setting, setting.value!)}</li>)}
                      {patch.others.length > 0 && <li>Only in the file: {patch.others.join(', ')}</li>}
                    </ul>
                  </div>
                  {isEditable && (
                    <div className="flex gap-2">
                      <Button size="sm" aria-label={`Change patch for ${patchTitle(patch.place)}`} onClick={() => setAction({ kind: 'edit', patch })}>Change…</Button>
                      <Button size="sm" variant="ghost" aria-label={`Remove patch for ${patchTitle(patch.place)}`} onClick={() => setAction({ kind: 'remove', patch })}>Remove…</Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      {canEdit && (
        <div className="border-t border-(--color-border) px-4 py-3">
          <Button size="sm" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => setAction({ kind: 'add' })}>Add a patch…</Button>
        </div>
      )}
      {action?.kind === 'add' && <NewPatch offers={offers} files={EDITABLE.filter(file => settings.files.some(path => path.split(/[/\\]/).pop() === file))} onClose={close} />}
      {action?.kind === 'edit' && (
        <EditSettings
          city={city} onClose={close}
          form={{ title: `Patch for ${patchTitle(action.patch.place)}`, settings: action.patch.settings, edits: values => [{ kind: 'patch', place: action.patch.place, values }] }}
        />
      )}
      {action?.kind === 'remove' && (
        <PackChangeDialog
          city={city} rows={[]} onClose={close}
          request={{ kind: 'settings', title: `Patch for ${patchTitle(action.patch.place)}`, edits: [{ kind: 'remove_patch', place: action.patch.place }] }}
        />
      )}
    </Panel>
  )
}

/** Files that the city includes can belong to others, so they are only shown. */
const EDITABLE = ['city.toml', 'pack.toml']

function NewPatch({ offers, files, onClose }: { offers: PatchOffer[]; files: string[]; onClose: () => void }) {
  const { city } = useCity()
  const id = useId()
  const usable = offers.filter(({ targets }) => targets.length > 0)
  const [kind, setKind] = useState<PatchKind>(usable[0]?.kind ?? 'agent')
  const [at, setAt] = useState('')
  const [file, setFile] = useState(files[0] ?? 'city.toml')
  const offer = usable.find(other => other.kind === kind)
  const target = offer?.targets.find(other => targetText(other) === at)
  return (
    <EditSettings
      city={city} onClose={onClose}
      form={{
        title: target ? `Patch for ${PATCH_KINDS[kind]} ${targetText(target)}` : 'New patch', settings: offer?.settings ?? [],
        missing: target ? null : 'Choose what the patch is about first.',
        edits: values => (target ? [{ kind: 'patch', place: { file, kind, at: null, ...target }, values }] : []),
        children: (
          <>
            <Field id={`${id}-kind`} label="Changes">
              <select id={`${id}-kind`} className={FIELD} value={kind} onChange={event => { setKind(event.target.value as PatchKind); setAt('') }}>
                {usable.map(other => <option key={other.kind} value={other.kind}>{PATCH_KINDS[other.kind]}</option>)}
              </select>
            </Field>
            <Field id={`${id}-target`} label="Which one">
              <select id={`${id}-target`} className={FIELD} value={at} onChange={event => setAt(event.target.value)}>
                <option value="">Choose…</option>
                {offer?.targets.map(targetText).map(text => <option key={text} value={text}>{text}</option>)}
              </select>
            </Field>
            {files.length > 1 && (
              <Field id={`${id}-file`} label="File" helper="city.toml holds what applies to this city on this computer. pack.toml is shared when the city is used as a pack.">
                <select id={`${id}-file`} className={FIELD} aria-describedby={`${id}-file-helper`} value={file} onChange={event => setFile(event.target.value)}>
                  {files.map(name => <option key={name} value={name}>{name}</option>)}
                </select>
              </Field>
            )}
          </>
        ),
      }}
    />
  )
}
