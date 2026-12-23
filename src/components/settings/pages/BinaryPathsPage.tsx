import { useSettings } from '../../../contexts/SettingsContext'
import { useGitViews } from '../../../stores/moduleSettings'
import type { BinaryPaths } from '../../../stores/settingsStore'
import { TextInput } from '../../ui/Field'
import { SettingRow, SettingsGroup } from '../parts'

const PROGRAMS: ReadonlyArray<{ id: keyof BinaryPaths; text: string }> = [
  { id: 'bd', text: 'Beads, which stores the issues' },
  { id: 'openspec', text: 'OpenSpec, which keeps the plans' },
  { id: 'ruflo', text: 'Ruflo, which keeps the notes of agents' },
  { id: 'gitnexus', text: 'GitNexus, which maps the code' },
  { id: 'dolt', text: 'The database of Beads. This path has no effect at present' },
]

export function BinaryPathsPage() {
  const { settings: { binaryPaths }, updateSettings } = useSettings()
  const gitViews = useGitViews()
  return (
    <SettingsGroup>
      {PROGRAMS.filter(({ id }) => gitViews || id !== 'gitnexus').map(({ id, text }) => (
        <SettingRow key={id} label={id} htmlFor={`settings-path-${id}`} description={text}>
          <TextInput
            id={`settings-path-${id}`}
            value={binaryPaths[id]}
            onChange={event => updateSettings({ binaryPaths: { ...binaryPaths, [id]: event.target.value } })}
            placeholder="Found automatically"
            spellCheck={false}
            className="font-mono @compact:w-72 @compact:shrink-0"
          />
        </SettingRow>
      ))}
    </SettingsGroup>
  )
}
