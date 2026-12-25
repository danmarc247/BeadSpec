import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useActiveProject } from '../../../hooks/useProject'
import { useAddToProjects, useProjectList } from '../../../hooks/useProjectList'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { projectBaseName } from '../../../lib/projectPath'
import { isSample } from '../../../lib/learn/sample'
import { openAddProject } from '../../../stores/addProject'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { openSampleProject } from '../../../stores/sampleProject'
import { useCityList } from '../../gas-city/useGasCity'
import { cityProjects } from '../../projects/cityProjects'
import { Notice } from '../../projects/Problem'
import { ProjectChoices, type ProjectChoice } from '../../projects/ProjectChoices'
import { toProblem } from '../../projects/problems'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

/** So many projects fit on the page without scrolling. */
const FEW = 5

/** Everything that can be opened with one click, each folder once and the open one first. */
function useKnownProjects(active: string | null) {
  const here = useQuery({ queryKey: ['look-here'], queryFn: () => unwrap(commands.lookAtEnvironment('')), staleTime: 30_000, retry: false })
  const cities = useCityList(null)
  const listed = useProjectList()
  const projects = useMemo(() => {
    const known = new Map<string, ProjectChoice>()
    const add = (project: ProjectChoice) => { if (!known.has(project.address)) known.set(project.address, project) }
    if (active) add({ address: active, name: listed.find(project => project.project_path === active)?.name ?? projectBaseName(active), note: 'Open now' })
    for (const { address, name } of here.data?.projects ?? []) add({ address, name })
    for (const { project_path, name } of listed) add({ address: project_path, name })
    for (const project of cityProjects(cities.data?.cities ?? [])) add(project)
    return [...known.values()]
  }, [active, here.data, listed, cities.data])
  return { projects, looking: here.isPending, error: here.error, lookAgain: () => void here.refetch() }
}

export function ProjectStep() {
  const { role, next } = useSetup()
  const active = useActiveProject()
  const gasCity = useModuleSettingsStore(state => state.enableGasCity)
  const { projects, looking, error, lookAgain } = useKnownProjects(active)
  const addToProjects = useAddToProjects()
  /** A choice counts until another project is open, for example from the dialog. */
  const [picked, setPicked] = useState<{ address: string; while: string | null } | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [opening, setOpening] = useState(false)
  const [failure, setFailure] = useState<{ name: string; details: string } | null>(null)

  const chosen = picked && picked.while === active ? picked.address : active
  const choice = projects.find(project => project.address === chosen)

  const open = async (project: ProjectChoice) => {
    setFailure(null)
    setOpening(true)
    try {
      if (await addToProjects(project.address)) next()
    } catch (reason) {
      setFailure({ name: project.name, details: errorMessage(reason) })
    } finally {
      setOpening(false)
    }
  }

  return (
    <StepPage
      title={role === 'manager' ? 'Which project do you want to follow?' : 'Open a project'}
      lead={role === 'manager'
        ? 'A project is the folder in which your team keeps its work list and plans. If yours is not here, ask a developer for its address.'
        : 'These folders already use Beads or OpenSpec. A folder without them works too: BeadSpec+ shows you how to add Beads.'}
      context={role === 'manager'
        ? 'Opening a project reads its existing work items and plans. Nothing is uploaded or changed by opening it.'
        : 'BeadSpec+ reads the project folder locally, in WSL, or over SSH. You can also try the sample project first.'}
      primary={choice && choice.address !== active
        ? { label: `Open ${choice.name}`, onClick: () => void open(choice), loading: opening }
        : { label: active ? 'Continue' : 'Continue without a project', onClick: next }}
    >
      <div className="flex flex-col gap-4">
        {failure && <Notice title={`Could not open ${failure.name}`} details={failure.details}>The project is there, but its work list did not answer. Try again, choose another one, or continue without a project.</Notice>}
        {error && <Notice title="BeadSpec+ could not look for projects" details={toProblem(error).detail} actions={<Button size="sm" onClick={lookAgain}>Try again</Button>}>You can still add a project yourself.</Notice>}
        {looking && projects.length === 0 && <p role="status" className="flex items-center gap-2 text-sm text-(--color-fg-muted)"><Icon name="LoaderCircle" className="animate-spin motion-reduce:animate-none" />Looking for projects on this computer…</p>}
        {projects.length > 0 && (
          <div className="flex flex-col items-start gap-2">
            <div className="w-full">
              <ProjectChoices label="Projects" name="setup-project" projects={showAll ? projects : projects.slice(0, FEW)} chosen={chosen} onChoose={address => setPicked({ address, while: active })} />
            </div>
            {!showAll && projects.length > FEW && <Button variant="ghost" onClick={() => setShowAll(true)}>Show all {projects.length} projects</Button>}
          </div>
        )}
        {!looking && !error && projects.length === 0 && (
          <div className="rounded-lg bg-(--color-surface) p-5">
            <h2 className="text-sm font-medium">No project found yet</h2>
            <p className="mt-1 text-sm text-(--color-fg-muted)">BeadSpec+ looked in your home folder and the usual project folders in it. Your project may be somewhere else, or on another computer.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button leadingIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => openAddProject()}>Choose a folder</Button>
          <Button leadingIcon={<Icon name="Server" size="sm" />} onClick={() => openAddProject({ source: 'ssh' })}>Connect over SSH</Button>
          {gasCity && projects.length === 0 && !looking && <Button leadingIcon={<Icon name="Building2" size="sm" />} onClick={() => openAddProject({ source: 'gascity' })}>Look in Gas City</Button>}
          {!isSample() && <Button leadingIcon={<Icon name="FlaskConical" size="sm" />} onClick={openSampleProject}>Try the sample project</Button>}
        </div>
      </div>
    </StepPage>
  )
}
