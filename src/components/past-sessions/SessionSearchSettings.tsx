import { useActiveProject } from '../../hooks/useProject'
import { useCassStatus } from '../../hooks/useSessionSearch'
import { useSessionSearchStore } from '../../stores/sessionSearch'
import { SettingRow, SettingsGroup, SwitchRow } from '../settings/parts'
import { PathRow } from '../settings/pages/BinaryPathsPage'
import { GuideButton } from './GuideButton'
import { whereOf } from './parts'

const INDEX = { ready: 'The index is up to date.', old: 'Newer sessions may be missing in the index.', missing: 'It has not read any session yet.', unknown: 'The state of its index is not known.' }

/** The switch for the search in past sessions, and what CASS says about itself while it is on. */
export function SessionSearchSettings() {
  const { enabled, turnOn, turnOff } = useSessionSearchStore()
  return (
    <SettingsGroup note={enabled ? 'Switching it off removes the search from BeadSpec+. CASS and its index stay on the computer.' : undefined}>
      <SwitchRow
        label="Search past sessions"
        description="Find what coding agents did and said earlier. Needs CASS, a separate program with a restricted licence. A guide explains both first"
        checked={enabled}
        onChange={on => (on ? turnOn() : turnOff())}
      />
      {enabled && <State />}
      {enabled && <PathRow id="cass" text="Only needed when BeadSpec+ does not find CASS on this computer" />}
    </SettingsGroup>
  )
}

function State() {
  const project = useActiveProject()
  const { data, error, isPending } = useCassStatus(project)
  const text = !project ? 'Open a project to see the state of CASS.'
    : isPending ? 'Looking for CASS…'
    : data ? `Version ${data.version ?? 'not known'} was found ${whereOf(project)}. ${data.building_for === null ? INDEX[data.index] : 'It is reading the sessions now.'}`
    : error?.kind === 'not_installed' ? `It was not found ${whereOf(project)}.`
    : 'It was found, but does not work as expected. Past sessions shows the reason.'
  return <SettingRow label="CASS" description={<span role="status">{text}</span>}><GuideButton /></SettingRow>
}
