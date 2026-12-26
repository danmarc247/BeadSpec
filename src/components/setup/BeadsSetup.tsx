import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { connectProjectWithContext } from '../../hooks/useProject'
import { useViewOnlyProps } from '../../hooks/useProjectPermission'
import { useToolsReport } from '../../hooks/useTools'
import { commands, unwrap } from '../../ipc'
import type { TopLevelView } from '../../lib/tabs'
import { tabKey } from '../../lib/tabs'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { SetUpBeads } from '../projects/SetUpBeads'
import { Button } from '../ui/Button'
import { placeOf } from './place'
import { InstallStep, SetupCommand, SetupPage, SetupStep } from './SetupPage'

/** For the views that list issues, in a project without Beads. */
export function BeadsSetup({ project, view }: { project: string; view: TopLevelView }) {
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const viewOnly = useViewOnlyProps(project)
  const [open, setOpen] = useState(false)
  const isInstalled = useToolsReport(project).data?.tools.find(tool => tool.id === 'bd')?.installed ?? false
  const plan = useQuery({
    queryKey: ['beads-setup', project],
    queryFn: () => unwrap(commands.previewBeadsSetup(project)),
    enabled: isInstalled,
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })

  return (
    <SetupPage tool="beads" title={manager ? 'This project has no work list yet' : 'Beads is not set up in this project'} topic="beads.what" project={project} tab={tabKey('view', view)} where={placeOf(project).where}>
      <InstallStep number={1} id="bd" name="Beads" project={project} />
      <SetupStep number={2} title={manager ? 'Start the work list of this project' : 'Set it up in this project'}>
        {open ? (
          <div className="w-full"><SetUpBeads address={project} onDone={() => void connectProjectWithContext(project)} onCancel={() => setOpen(false)} /></div>
        ) : (
          <>
            {plan.data?.beads_installed && <SetupCommand command={plan.data.command_preview} />}
            <p>{plan.data?.beads_installed && !manager ? 'Run it in the project folder. It creates an empty list there.' : 'It creates an empty list in the project folder.'}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant={isInstalled ? 'primary' : 'secondary'} size="lg" disabled={!isInstalled} onClick={() => setOpen(true)} {...viewOnly}>Set up Beads</Button>
              <span className="text-xs">{viewOnly.title ?? (isInstalled ? 'You see the command before it runs.' : 'This is possible once Beads is installed.')}</span>
            </div>
          </>
        )}
      </SetupStep>
      <SetupStep number={3} title="Add the first issue">
        <p>The list then opens here. Press N to add an issue, or let a coding agent add some.</p>
      </SetupStep>
    </SetupPage>
  )
}
