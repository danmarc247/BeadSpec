import { isSshProject } from '../../lib/projectPath'
import type { TabKey } from '../../lib/tabs'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { HelpLink } from '../help/HelpLink'
import { placeOf } from './place'
import { PathLink, SetupCommand, SetupNotice, SetupPage, SetupStep, SetupText } from './SetupPage'

/** For Memory and the sessions in Health. BeadSpec cannot install Ruflo itself. */
export function RufloSetup({ project, tab }: { project: string; tab: TabKey }) {
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const page = { tool: 'ruflo', topic: 'beadspec.memory', project, tab } as const
  if (isSshProject(project)) {
    return (
      <SetupPage
        {...page} title="Not available for SSH projects"
        notice={<SetupNotice title="This project is on another computer">BeadSpec reads the notes and sessions of Ruflo only on this computer and inside WSL. <HelpLink topic="beadspec.memory" text="More about Memory" /></SetupNotice>}
      />
    )
  }
  const { where } = placeOf(project)
  return (
    <SetupPage {...page} title="Ruflo is not installed" where={where}>
      <SetupStep number={1} title="Install Ruflo">
        <SetupCommand command="npm install -g ruflo@latest" />
        <SetupText>{manager ? 'BeadSpec cannot install it for you. It needs Node.js 20 or newer.' : 'It needs Node.js 20 or newer. BeadSpec does not install Ruflo itself, so run the command yourself.'}</SetupText>
        <PathLink program="ruflo" project={project} />
      </SetupStep>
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
