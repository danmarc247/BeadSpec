import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { shellCommand } from '../gas-city/shared/commands'
import { placeOf } from './place'
import { InstallStep, SetupCommand, SetupPage, SetupStep, SetupText } from './SetupPage'

/** For a project without an `openspec` folder. */
export function OpenSpecSetup({ project }: { project: string }) {
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const place = placeOf(project)
  return (
    <SetupPage tool="openspec" title={manager ? 'This project has no written plans yet' : 'OpenSpec is not set up in this project'} topic="openspec.what" project={project} tab="view.changes" where={place.where}>
      <InstallStep number={1} id="openspec" name="OpenSpec" project={project} />
      <SetupStep number={2} title="Set it up in this project">
        <SetupCommand command={shellCommand('openspec', 'init', place.folder)} />
        <SetupText>{manager
          ? 'It asks which coding agents your team uses, so that they can read the plans too. A project can also have none.'
          : 'It asks for which agents it should add instructions. To add none, run it with `--tools none`.'}</SetupText>
      </SetupStep>
      <SetupStep number={3} title="Write the first plan">
        <p>Choose “Look again”. The list of plans then opens here, with a button for a new one.</p>
      </SetupStep>
    </SetupPage>
  )
}
