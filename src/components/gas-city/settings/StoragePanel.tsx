import { useId, useState } from 'react'
import type { CitySettings, SettingValue } from '../../../bindings'
import { CommandAction } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { useCity, useCityPlace } from '../shared/cityContext'
import { EditSettings } from './EditSettings'
import { GroupPanel } from './GroupPanel'

const BEADS_WARNING = 'Existing beads are not moved. After the change, the city looks for its beads in the other store and does not find the old ones. Export the beads first if you still need them. Undo goes back to the old store.'
const APART_WARNING = 'After the change, the city does not start until its state has been moved with “Move the state now…”. Beads that Gas City creates for itself later are only in the new store. Make a copy of the folder of the city first.'
const TOGETHER_WARNING = 'Gas City cannot move the state back. Sessions, mail, orders and nudges in the store of their own are then no longer found. Use this only when the store is empty or no longer needed.'

/** Where beads and the state of the city are kept, and the commands to move the state. */
export function StoragePanel({ settings, canEdit }: { settings: CitySettings; canEdit: boolean }) {
  const { city } = useCity()
  const place = useCityPlace()
  const id = useId()
  const [open, setOpen] = useState<'beads' | 'state' | null>(null)
  const [path, setPath] = useState('')
  const { classes, stores, file } = settings.storage
  const beads = settings.groups.find(group => group.id === 'beads')?.settings ?? []
  const isApart = classes.length > 0
  const isOff = city.state === 'stopped' || city.state === 'supervisor_off'
  const title = isApart ? 'State with the beads' : 'State in a store of its own'

  return (
    <GroupPanel
      title="Storage" icon="Database" settings={beads} shown={beads.length} onEdit={canEdit && isOff ? () => setOpen('beads') : undefined}
      actions={canEdit && (
        <>
          <CommandAction program="gc" command="storage status" place={place}>Show the storage</CommandAction>
          <CommandAction program="gc" command="storage preflight" place={place} intro={<p>Checks whether the state of the city can be moved into a store of its own. It changes nothing.</p>}>Check a move</CommandAction>
        </>
      )}
    >
      <div className="space-y-3 border-t border-(--color-border) px-4 py-3 text-sm">
        <h4 className="font-medium">State of the city</h4>
        <p className="text-(--color-fg-muted)">{isApart ? 'Gas City keeps parts of its state in stores of their own.' : 'Sessions, mail, orders and nudges are kept with the beads of the city.'}</p>
        {isApart && (
          <ul aria-label="Stores" className="space-y-1">
            {classes.map(({ name, store }) => {
              const found = stores.find(other => other.name === store)
              return <li key={name} className="[overflow-wrap:anywhere]">{CLASSES[name] ?? name}: <span className="text-(--color-fg-muted)">{found ? [found.provider, found.path].filter(Boolean).join(', ') : store === 'work' ? 'with the beads' : store}</span></li>
            })}
          </ul>
        )}
        {file && <p className="text-xs text-(--color-fg-muted)">Set in <code className="font-mono">{file}</code></p>}
        {canEdit && !isOff && <Notice>Stop the city before you change its storage.</Notice>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {isOff && <Button size="sm" onClick={() => setOpen('state')}>{isApart ? 'Keep it with the beads…' : 'Use a store of its own…'}</Button>}
            {isApart && isOff && (
              <CommandAction
                program="gc" command="storage migrate" place={place} preset={{ flags: { 'from-work': 'true', 'fleet-stopped': 'true' } }}
                intro={<p>Moves the state of the city from the beads into its own store. No other Gas City process may use this city, also not on another computer. Make a copy of the folder of the city first.</p>}
              >Move the state now…</CommandAction>
            )}
            {isApart && (
              <CommandAction
                program="gc" command="storage recover-stranded" place={place} preset={{ flags: { 'from-work': 'true', 'dry-run': 'true' } }}
                intro={<p>Lists state that was left with the beads after a move. It changes nothing.</p>}
              >Look for state left behind</CommandAction>
            )}
            {isApart && isOff && (
              <CommandAction
                program="gc" command="storage recover-stranded" place={place} preset={{ flags: { 'from-work': 'true', 'fleet-stopped': 'true' } }} fields={['dump']}
                intro={<p>Moves state that was left with the beads into the store. The city has to be stopped.</p>}
              >Recover state left behind…</CommandAction>
            )}
            {isApart && (
              <CommandAction
                program="gc" command="storage repair-sequence" place={place} fields={['floor', 'dir', 'prefix']}
                intro={<p>Shows the highest number that the store has given to a bead. With a number in “Floor”, Gas City continues after it. A floor cannot be lowered.</p>}
              >Check the numbers…</CommandAction>
            )}
          </div>
        )}
      </div>
      {open === 'beads' && (
        <EditSettings
          city={city} onClose={() => setOpen(null)}
          form={{ title: 'Storage of the beads', settings: beads, edits: (values: SettingValue[]) => [{ kind: 'values', values }], warning: () => BEADS_WARNING }}
        />
      )}
      {open === 'state' && (
        <EditSettings
          city={city} onClose={() => setOpen(null)}
          form={{
            title, settings: [], complete: true, edits: () => [{ kind: 'storage', path: isApart ? null : path.trim() }], warning: () => (isApart ? TOGETHER_WARNING : APART_WARNING),
            children: isApart ? <p>Takes the stores out of the settings. {TOGETHER_WARNING}</p> : (
              <>
                <p>Sessions, mail, orders and nudges get a SQLite store of their own. Work of agents stays with the beads.</p>
                <Field id={`${id}-path`} label="Folder of the store" helper="Relative to the folder of the city. Preset: .gc/store.">
                  <TextInput id={`${id}-path`} aria-describedby={`${id}-path-helper`} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder=".gc/store" value={path} onChange={event => setPath(event.target.value)} />
                </Field>
              </>
            ),
          }}
        />
      )}
    </GroupPanel>
  )
}

const CLASSES: Record<string, string> = {
  work: 'Work', graph: 'Steps of formulas', sessions: 'Sessions', messaging: 'Mail', orders: 'Orders', nudges: 'Nudges',
}
