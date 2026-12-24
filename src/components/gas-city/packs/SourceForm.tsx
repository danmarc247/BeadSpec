import { useId } from 'react'
import type { CitySummary, PackScope } from '../../../bindings'
import { Field, TextInput } from '../../ui/Field'
import { isPlainAddress, type SourceDraft } from './packSource'
import { ScopeChoice } from './ScopeChoice'

/** Asks for a pack that no registry lists. */
export function SourceForm({ draft, city, onChange }: { draft: SourceDraft; city: CitySummary; onChange: (draft: SourceDraft) => void }) {
  const id = useId()
  const set = (part: Partial<SourceDraft>) => onChange({ ...draft, ...part })
  const scopes: PackScope[] = [{ kind: 'city' }, ...city.rigs.map(({ name }): PackScope => ({ kind: 'rig', rig: name }))]
  return (
    <>
      <p className="text-(--color-fg-muted)">A pack contains programs of its makers. They run on this computer with your rights. Add only packs whose makers you trust.</p>
      <Field id={id} label="Address or folder" helper="A repository with https, http, ssh or file, git@server:path, or a folder with a pack.toml. Write // before a folder inside a repository.">
        <TextInput id={id} aria-describedby={`${id}-helper`} value={draft.source} spellCheck={false} autoCapitalize="none" placeholder="git@git.example.org:team/packs.git//review" onChange={event => set({ source: event.target.value })} />
      </Field>
      {isPlainAddress(draft.source) && <p role="status" className="text-(--color-fg-muted)">This address is not encrypted. Files can be replaced on the way to this computer.</p>}
      <Field id={`${id}-name`} label="Name in the city" helper="Agents and commands of the pack start with it.">
        <TextInput id={`${id}-name`} aria-describedby={`${id}-name-helper`} value={draft.name} spellCheck={false} autoCapitalize="none" placeholder={draft.suggested || 'review'} onChange={event => set({ name: event.target.value })} />
      </Field>
      <Field id={`${id}-version`} label="Version (optional)" helper="A version such as 1.2.0, a range such as ^1.2, or sha: and a commit. Without it, Gas City takes the newest version, or the newest commit when there are no versions. A folder outside a repository has no versions.">
        <TextInput id={`${id}-version`} aria-describedby={`${id}-version-helper`} value={draft.version} spellCheck={false} autoCapitalize="none" onChange={event => set({ version: event.target.value })} />
      </Field>
      <ScopeChoice options={scopes} scope={draft.scope} onScope={scope => set({ scope })} />
    </>
  )
}
