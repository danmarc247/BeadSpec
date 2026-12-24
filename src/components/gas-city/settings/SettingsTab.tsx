import { useState } from 'react'
import type { CitySettings, SettingsCheck, SettingValue } from '../../../bindings'
import { CommandAction } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Icon } from '../../ui/Icon'
import { canChange } from '../packs/packChange'
import { LastChange } from '../packs/LastChange'
import { CitySection } from '../shared/CitySection'
import { useCity, useCityPlace } from '../shared/cityContext'
import { Panel } from '../shared/Panel'
import { EditSettings } from './EditSettings'
import { GroupPanel } from './GroupPanel'
import { OriginPanel } from './OriginPanel'
import { PatchPanel } from './PatchPanel'
import { StoragePanel } from './StoragePanel'
import { useCitySettings } from './useCitySettings'

/** What is set for a city, where it comes from, and forms to change it. */
export function SettingsTab() {
  const query = useCitySettings()
  return <CitySection query={query} what="settings">{data => <Settings settings={data} />}</CitySection>
}

const RUNTIME_WARNING = 'Sessions that already run stay in the old runtime, and Gas City no longer finds them there. Stop the city before you save.'
const runtimeWarning = (values: SettingValue[]) => (values.some(({ key }) => key === 'session.provider') ? RUNTIME_WARNING : undefined)

function Settings({ settings }: { settings: CitySettings }) {
  const { city, gc } = useCity()
  const place = useCityPlace()
  const [open, setOpen] = useState<'runtime' | 'events' | null>(null)
  const canEdit = canChange(city, gc)
  const group = (id: string) => settings.groups.find(entry => entry.id === id)?.settings ?? []
  const [runtime, events] = [group('runtime'), group('events')]
  return (
    <>
      <p className="text-sm text-(--color-fg-muted)">These values are in the files of the city. Before a change is saved, Gas City checks it in a copy.{!canEdit && ' They can be changed on the computer of the city.'}</p>
      {settings.undo && canEdit && <LastChange city={city} last={settings.undo} className="rounded-lg border border-(--color-border)" />}
      <Check check={settings.check} canRun={canEdit} />
      <GroupPanel title="Runtime" icon="SquareTerminal" settings={runtime} onEdit={canEdit ? () => setOpen('runtime') : undefined} />
      <GroupPanel
        title="Event log" icon="Activity" settings={events} shown={3} onEdit={canEdit ? () => setOpen('events') : undefined}
        actions={canEdit && <CommandAction program="gc" command="events rotate" place={place} preset={{ flags: { wait: 'true' } }} intro={<p>Starts a new event log and packs the old one. The city has to be running.</p>}>Start a new file now…</CommandAction>}
      />
      <StoragePanel settings={settings} canEdit={canEdit} />
      <PatchPanel settings={settings} canEdit={canEdit} />
      <OriginPanel settings={settings} canRun={canEdit} />
      {open && (
        <EditSettings
          city={city} onClose={() => setOpen(null)}
          form={{
            title: open === 'runtime' ? 'Runtime' : 'Event log', settings: open === 'runtime' ? runtime : events,
            edits: values => [{ kind: 'values', values }], warning: open === 'runtime' ? runtimeWarning : undefined,
          }}
        />
      )}
    </>
  )
}

function Check({ check: { ok, problems, warnings }, canRun }: { check: SettingsCheck; canRun: boolean }) {
  const place = useCityPlace()
  return (
    <Panel title="Check" icon="ListChecks" aside={canRun && <CommandAction program="gc" command="config show" place={place} preset={{ flags: { validate: 'true' } }} size="xs" variant="ghost">Check again…</CommandAction>}>
      <div className="space-y-2 px-4 py-3 text-sm">
        {ok
          ? <p className="flex items-center gap-2"><Icon name="Check" size="sm" className="shrink-0 text-(--color-success)" />Gas City can read the settings of this city.</p>
          : <Notice tone="warning"><p>Gas City cannot use these settings.</p><Texts texts={problems} /></Notice>}
        {warnings.length > 0 && <div className="text-(--color-fg-muted)"><p>{warnings.length === 1 ? 'One note:' : `${warnings.length} notes:`}</p><Texts texts={warnings} /></div>}
      </div>
    </Panel>
  )
}

const Texts = ({ texts }: { texts: string[] }) => <ul className="mt-1 list-disc space-y-1 pl-5 text-xs [overflow-wrap:anywhere]">{texts.map(text => <li key={text}>{text}</li>)}</ul>
