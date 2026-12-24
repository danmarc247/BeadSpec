import { isSample } from '../../lib/learn/sample'
import { useToolsReport } from '../../hooks/useTools'
import { SetupForm } from '../openspec/ProjectSetup'
import { Button } from '../ui/Button'
import { useLookAgain } from './useLookAgain'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { shellCommand } from '../gas-city/shared/commands'
import { placeOf } from './place'
import { InstallStep, SetupCommand, SetupPage, SetupStep, SetupText } from './SetupPage'

/** For a project without an `openspec` folder. */
export function OpenSpecSetup({ project, onStores }: { project: string; onStores?: () => void }) {
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const place = placeOf(project)
  const { look } = useLookAgain(project)
  const isInstalled = useToolsReport(project).data?.tools.find(tool => tool.id === 'openspec')?.installed
  return (
    <SetupPage tool="openspec" title={manager ? 'This project has no written plans yet' : 'OpenSpec is not set up in this project'} topic="openspec.what" project={project} tab="view.changes" where={place.where}>
      <InstallStep number={1} id="openspec" name="OpenSpec" project={project} />
      <SetupStep number={2} title="Set it up in this project">
        {isInstalled ? !isSample() && <SetupForm key={project} project={project} onDone={() => void look()} /> : <p>Install OpenSpec in step 1 first.</p>}
        <p>{manager ? 'A developer can also run the command for this.' : 'You can also run this in a terminal. It asks the same questions.'}</p>
        <SetupCommand command={shellCommand('openspec', 'init', place.folder)} />
        <SetupText>{manager
          ? 'It asks which coding agents your team uses, so that they can read the plans too. A project can also have none.'
          : 'It asks for which agents it should add instructions. To add none, run it with `--tools none`.'}</SetupText>
        {onStores && <p>If the plans are in a folder that several projects share, use that store. <Button size="xs" onClick={onStores}>Choose a store…</Button></p>}
      </SetupStep>
      <SetupStep number={3} title="Write the first plan">
        <p>Choose “Look again”. The list of plans then opens here, with a button for a new one.</p>
      </SetupStep>
    </SetupPage>
  )
}
