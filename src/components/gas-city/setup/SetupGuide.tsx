import type { ReactNode } from 'react'
import type { GasCityList } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { useToolsReport } from '../../../hooks/useTools'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { HelpLink } from '../../help/HelpLink'
import { openSettingsPage } from '../../settings/SettingsDialog'
import { placeOf } from '../../setup/place'
import { InstallStep, SetupCommand, SetupNotice, SetupPage, SetupStep, SetupText } from '../../setup/SetupPage'
import { Button } from '../../ui/Button'
import { gcCommand, shellCommand } from '../shared/commands'
import { Term } from '../shared/Term'

const EXAMPLE_CITY = '~/my-city'

/**
 * Shown until there is a city: what to do, with the finished steps ticked.
 * `unsure` means that there may be cities which BeadSpec+ could not read.
 */
export function SetupGuide({ gc, unsure, more }: { gc: GasCityList['gc']; unsure: boolean; more?: ReactNode }) {
  const project = useActiveProject()
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const place = project ? placeOf(project) : null
  const page = { tool: 'gas-city', topic: 'gas-city.what', project, tab: 'view.gascity', more } as const
  const tools = useToolsReport(project).data
  const inWsl = place?.kind === 'wsl'
  // The report takes a moment. The address of the project can say it at once.
  const onWindows = tools?.os === 'windows' || /^[A-Za-z]:[\\/]/.test(project ?? '')
  if (onWindows && !gc.found) {
    return (
      <SetupPage
        {...page} title="Gas City does not run on Windows"
        notice={(
          <SetupNotice title="It runs inside WSL">
            Open a project that is inside WSL. This tab then shows the steps to set it up there. <HelpLink topic="beadspec.projects" text="Projects inside WSL" />
          </SetupNotice>
        )}
      />
    )
  }
  return (
    <SetupPage
      {...page}
      title={inWsl ? 'Gas City inside WSL' : !gc.found ? 'Gas City is not installed' : unsure ? 'No city found' : 'You have no city yet'}
      where={place?.where ?? 'on this computer'}
      notice={inWsl ? (
        <SetupNotice title="BeadSpec+ cannot show this city yet">
          You can set up and use Gas City inside WSL, but BeadSpec+ does not find a city there yet. {manager ? 'It still works there.' : 'Use gc in a WSL terminal to look at it.'}
        </SetupNotice>
      ) : !gc.found && gc.note ? <SetupNotice title="BeadSpec+ looked for Gas City">{gc.note}</SetupNotice> : undefined}
    >
      {gc.found && !inWsl
        ? <SetupStep number={1} done title={`Gas City is installed${gc.version ? `, version ${gc.version}` : ''}`} />
        : <InstallStep number={1} id="gc" name="Gas City" project={project} />}
      <SetupStep number={2} title={<>Create a <Term id="city">city</Term>, in a folder of its own</>}>
        <SetupCommand command={shellCommand('gc', 'init', EXAMPLE_CITY)} />
        <SetupText>{manager
          ? 'It asks which AI tool the agents should use, and installs a background service that starts with the computer.'
          : 'It asks which coding tool your agents should use, and installs a background service that starts with your computer. To remove it later, stop the city, then run `gc supervisor uninstall`.'}</SetupText>
      </SetupStep>
      <SetupStep number={3} title={<>Add this project as a <Term id="rig">rig</Term></>}>
        <SetupCommand command={gcCommand(EXAMPLE_CITY, 'rig', 'add', place?.folder ?? '~/path/to/project')} />
        <SetupText>{manager
          ? 'This changes the project: it sets up a work list there and may change other project files.'
          : 'This changes the project: it sets up Beads there, edits `.gitignore` and may make a commit.'}</SetupText>
      </SetupStep>
      <SetupStep number={4} title="Start the city">
        <SetupCommand command={shellCommand('gc', 'start', EXAMPLE_CITY)} />
        <p>Agents use your own account with the coding tool, and can cost money while they work. The model must be one that the account can use.</p>
        <p>Unless you change it, Claude Code and Codex run commands without asking, and Codex without its sandbox. <HelpLink topic="gas-city.sandbox" text="What agents may do" /></p>
      </SetupStep>
      <SetupStep number={5} title="Connect your coding tools with BeadSpec+, if you like">
        <Button variant="link" className="text-sm" onClick={() => openSettingsPage('agents')}>Set up coding agents</Button>
      </SetupStep>
    </SetupPage>
  )
}
