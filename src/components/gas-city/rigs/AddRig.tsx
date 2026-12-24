import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { RigRow } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { projectBaseName } from '../../../lib/projectPath'
import { useGitViews } from '../../../stores/moduleSettings'
import { CommandDialog } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { useCityControls } from '../control/controls'
import { costs } from '../providers/providerText'
import { useCity, useCityPlace } from '../shared/cityContext'
import { CopyCommand } from '../shared/CopyCommand'
import { folderOf, gcCommand, hostOf } from '../shared/commands'
import { Panel } from '../shared/Panel'
import { useCityNavigation } from '../shared/useCityNavigation'
import { GAS_CITY_KEY } from '../useGasCity'

type Source = 'folder' | 'address'
const EMPTY = { path: '', address: '', name: '', prefix: '', branch: '', packs: '', adopt: false, ephemeral: false, paused: false }

export function AddRig({ rigs }: { rigs: RigRow[] }) {
  const gitViews = useGitViews()
  const { city } = useCity()
  const { canChange } = useCityControls()
  const { isOpen } = useCityNavigation()
  const project = useActiveProject()
  const [isAdding, setAdding] = useState(false)
  const outside = project !== null && hostOf(project) === hostOf(city.path)
    && !rigs.some(rig => rig.path !== null && isOpen(rig.path, rig.hq ? null : rig.name))
  const folder = outside ? folderOf(project) : null
  return (
    <Panel title={outside ? 'Add the open project to this city' : 'Add another project'} icon="Plus">
      <div className="space-y-2 p-4">
        {canChange
          ? <Button size="sm" leadingIcon={<Icon name="FolderPlus" size="sm" />} onClick={() => setAdding(true)}>Add a project…</Button>
          : <CopyCommand command={gcCommand(city.path, 'rig', 'add', folder ?? '~/path/to/project')} />}
        <p className="text-xs text-(--color-fg-muted)">This changes the project: it sets up Beads there{gitViews ? ', edits .gitignore and may make a commit' : ' and may change other project files'}.</p>
      </div>
      {isAdding && <AddRigDialog folder={folder ?? ''} onClose={() => setAdding(false)} />}
    </Panel>
  )
}

function AddRigDialog({ folder, onClose }: { folder: string; onClose: () => void }) {
  const { city } = useCity()
  const place = useCityPlace()
  const client = useQueryClient()
  const id = useId()
  const [source, setSource] = useState<Source>('folder')
  const [draft, setDraft] = useState({ ...EMPTY, path: folder })
  const [isAsking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const refresh = () => void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
  const clone = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: () => unwrap(commands.cloneCityRig(city.path, { address: draft.address.trim(), name: draft.name.trim(), prefix: draft.prefix.trim(), branch: draft.branch.trim() })),
    onSettled: refresh,
  })
  const isClone = source === 'address'
  const isReady = isClone ? draft.address.trim() !== '' && draft.name.trim() !== '' : draft.path.trim() !== ''
  const change = (next: Partial<typeof EMPTY>) => setDraft(now => ({ ...now, ...next }))
  const choose = async () => {
    setProblem(null)
    try {
      const chosen = await unwrap(commands.pickFolder(draft.path.trim() || null))
      if (chosen) change({ path: chosen })
    } catch (error) {
      setProblem(errorMessage(error))
    }
  }
  const text = (key: 'name' | 'prefix' | 'branch' | 'address' | 'path', label: string, helper: string) => (
    <Field id={`${id}-${key}`} label={label} helper={helper} className="min-w-0 flex-1">
      <TextInput id={`${id}-${key}`} value={draft[key]} autoComplete="off" spellCheck={false} disabled={clone.isPending} onChange={event => change({ [key]: event.target.value })} />
    </Field>
  )
  const toggle = (key: 'adopt' | 'ephemeral' | 'paused', label: string, helper: string) => (
    <label htmlFor={`${id}-${key}`} className="flex items-start gap-2">
      <input id={`${id}-${key}`} type="checkbox" checked={draft[key]} onChange={event => change({ [key]: event.target.checked })} className="mt-0.5 h-4 w-4 accent-(--color-accent)" />
      <span>{label}<span className="block text-xs text-(--color-fg-muted)">{helper}</span></span>
    </label>
  )
  if (isAsking) {
    const switches = { adopt: draft.adopt, 'allow-ephemeral': draft.ephemeral, 'start-suspended': draft.paused }
    return (
      <CommandDialog
        program="gc" command="rig add" place={place} onClose={onClose}
        preset={{
          args: { path: draft.path.trim() },
          flags: {
            name: draft.name.trim(), prefix: draft.prefix.trim(), 'default-branch': draft.branch.trim(), include: draft.packs.trim(),
            ...Object.fromEntries(Object.entries(switches).map(([name, isOn]) => [name, isOn ? 'true' : ''])),
          },
        }}
        intro={<p>The folder becomes a rig of {city.name}. Gas City sets up Beads there and may change <code>.gitignore</code>. {draft.paused ? 'The rig starts paused, so no agent works on it yet.' : `Its agents can take work at once. ${costs(null)}`}</p>}
        onDone={refresh}
      />
    )
  }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !clone.isPending) onClose() }}>
      <Dialog.Content aria-describedby={undefined} data-tour="gas-city-add-rig">
        <Dialog.Header>Add a project to {city.name}</Dialog.Header>
        <Dialog.Body className="@container">
          {clone.isSuccess
            ? <p role="status">{clone.data ? `${draft.name.trim()} was copied and added.` : 'Gas City is still copying the project. It appears under Rigs when it is ready.'}</p>
            : (
              <form
                id={id} className="space-y-4"
                onSubmit={event => {
                  event.preventDefault()
                  if (!isReady || clone.isPending) return
                  if (isClone) clone.mutate()
                  else setAsking(true)
                }}
              >
                <fieldset className="grid gap-2 @md:grid-cols-2" disabled={clone.isPending}>
                  <legend className="mb-1 text-sm font-medium">Where is the project?</legend>
                  <Choice name={`${id}-source`} value="folder" checked={!isClone} onChoose={() => setSource('folder')}><span className="flex-1">A folder on this computer</span></Choice>
                  <Choice name={`${id}-source`} value="address" checked={isClone} onChoose={() => setSource('address')}><span className="flex-1">A git address</span></Choice>
                </fieldset>
                {isClone
                  ? text('address', 'Git address', 'Starts with https://. Leave out user names and passwords. Gas City copies the project into the folder rigs of the city.')
                  : (
                    <div className="flex items-start gap-2">
                      {text('path', 'Folder', 'The folder that has the files of the project')}
                      <Button className="mt-6 shrink-0" onClick={() => void choose()}>Choose…</Button>
                    </div>
                  )}
                {problem && <p role="alert" className="text-xs text-(--color-danger-fg)">{problem}</p>}
                {text('name', isClone ? 'Name' : 'Name (optional)', isClone ? 'The name of the rig in this city' : `Without one, the name of the folder${draft.path ? `, ${projectBaseName(draft.path)}` : ''}`)}
                {!isClone && toggle('paused', 'Start paused', 'No agent works on the project until you resume the rig.')}
                <details>
                  <summary className="cursor-pointer text-(--color-fg-muted)">More options</summary>
                  <div className="mt-3 space-y-4">
                    {text('prefix', 'Start of the issue IDs', 'For example web, for issues such as web-12. Without one, Gas City makes one from the name. A project that has issues already keeps its own.')}
                    {text('branch', 'Main branch', 'Without one, Gas City takes the branch that git names as the main one.')}
                    {!isClone && (
                      <>
                        <Field id={`${id}-packs`} label="Packs for its agents" helper="One name or address per line, for example gastown">
                          <textarea id={`${id}-packs`} rows={2} value={draft.packs} spellCheck={false} onChange={event => change({ packs: event.target.value })} className="w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-1.5 text-sm" />
                        </Field>
                        {toggle('adopt', 'Use the Beads database that is there', 'Gas City does not set up Beads again. The project needs a .beads folder with a prefix.')}
                        {toggle('ephemeral', 'Allow a folder that a restart can delete', 'For example in /tmp. Otherwise Gas City refuses such a folder.')}
                      </>
                    )}
                  </div>
                </details>
                {isClone && <Notice tone="warning">Gas City contacts this address. The agents of the rig can then take work at once. {costs(null)}</Notice>}
                {clone.isError && <Notice tone="danger" role="alert">{errorMessage(clone.error)}</Notice>}
              </form>
            )}
        </Dialog.Body>
        <Dialog.Footer>
          {clone.isSuccess
            ? <Button variant="primary" onClick={onClose}>Close</Button>
            : (
              <>
                <Button disabled={clone.isPending} onClick={onClose}>Cancel</Button>
                <Button type="submit" form={id} variant="primary" disabled={!isReady} loading={clone.isPending}>{isClone ? 'Copy and add' : 'Review…'}</Button>
              </>
            )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
