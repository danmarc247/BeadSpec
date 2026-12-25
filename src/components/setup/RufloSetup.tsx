import { openUrl } from '@tauri-apps/plugin-opener'
import { isSshProject } from '../../lib/projectPath'
import type { TabKey } from '../../lib/tabs'
import { TOOL_SITES } from '../../lib/toolFacts/tools'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { HelpLink } from '../help/HelpLink'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { placeOf } from './place'
import { InstallStep, SetupCommand, SetupNotice, SetupPage, SetupStep, SetupText } from './SetupPage'

/** For Memory and the sessions in Health. */
export function RufloSetup({ project, tab }: { project: string; tab: TabKey }) {
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const page = { tool: 'ruflo', topic: 'beadspec.memory', project, tab } as const
  if (isSshProject(project)) {
    return (
      <SetupPage
        {...page} title="Not available for SSH projects"
        notice={<SetupNotice title="This project is on another computer">BeadSpec+ reads the notes and sessions of Ruflo only on this computer and inside WSL. <HelpLink topic="beadspec.memory" text="More about Memory" /></SetupNotice>}
      />
    )
  }
  const { where } = placeOf(project)
  return (
    <SetupPage
      {...page}
      title="Ruflo is not installed"
      where={where}
      notice={(
        <SetupNotice title="Optional, independent of Gas City — ruvnet/ruflo only">
          <p>
            Other tools share the name “Ruflo”. BeadSpec+ only works with <strong>ruvnet/ruflo</strong> (formerly Claude Flow). It is completely optional and independent of Gas City: neither tool needs the other.
          </p>
          <div className="mt-1.5">
            <Button variant="link" className="text-sm" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(TOOL_SITES.ruflo.url)}>
              {TOOL_SITES.ruflo.label}
            </Button>
          </div>
        </SetupNotice>
      )}
    >
      <InstallStep number={1} id="ruflo" name="Ruflo" project={project} />
      <SetupStep number={2} title="Let the agents save notes">
        <SetupCommand command={'ruflo memory store --key=import-last-row --value="The importer drops the last row without a final newline."'} />
        <SetupText>{manager
          ? 'Agents do this only if they are told to. A developer adds it to their instructions.'
          : 'Run in the project folder, it saves a first note. Agents do the same if their instructions say so.'}</SetupText>
      </SetupStep>
      <SetupStep number={3} title="Read the notes">
        <p>Choose “Look again”. The notes are then listed here and next to their issue.</p>
      </SetupStep>
    </SetupPage>
  )
}
