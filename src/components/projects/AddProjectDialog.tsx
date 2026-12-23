import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ProjectCapabilities, WslDistributions } from '../../bindings'
import { useAddToProjects } from '../../hooks/useProjectList'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { closeAddProject, useAddProject, type ProjectSource } from '../../stores/addProject'
import { useGitViews, useModuleSettingsStore } from '../../stores/moduleSettings'
import { useCityList } from '../gas-city/useGasCity'
import { Button } from '../ui/Button'
import { Choice } from '../ui/Choice'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { Icon, type IconName } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useReturnFocus } from '../ui/useReturnFocus'
import { hostProblem } from './address'
import { cityProjects } from './cityProjects'
import { Notice, Problem } from './Problem'
import { Parts, ProjectChoices, type ProjectChoice } from './ProjectChoices'
import { SetUpBeads } from './SetUpBeads'
import { useLocation } from './useLocation'

const SOURCES: Record<ProjectSource, { label: string; icon: IconName }> = {
  local: { label: 'This computer', icon: 'Laptop' },
  wsl: { label: 'WSL', icon: 'Terminal' },
  ssh: { label: 'SSH', icon: 'Server' },
  gascity: { label: 'Gas City', icon: 'Building2' },
}

const showsSomething = (has: ProjectCapabilities) => has.has_beads || has.has_openspec || has.has_gas_city

/** Start in the field to fill in, not on the Close button. */
function focusField(event: Event) {
  const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('input:not([type=radio])')
  if (!field) return
  event.preventDefault()
  field.focus()
}

export function AddProjectDialog() {
  const open = useAddProject(state => state.open)
  const { remember, giveBack } = useReturnFocus()
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) closeAddProject() }}>
      <Dialog.Content size="wide" className="max-w-[38rem]" aria-describedby={undefined} data-tour="add-project"
        onOpenAutoFocus={event => { remember(); focusField(event) }} onCloseAutoFocus={giveBack}>
        <AddProject />
      </Dialog.Content>
    </Dialog.Root>
  )
}

/** Mounted afresh each time the dialog opens, so nothing of the last time is left. */
function AddProject() {
  const id = useId()
  const [start] = useState(useAddProject.getState)
  const [source, setSource] = useState<ProjectSource>(start.source)
  const [folder, setFolder] = useState(start.address)
  const [host, setHost] = useState('')
  const [distribution, setDistribution] = useState<string | null>(null)
  const [wrong, setWrong] = useState<{ field: 'folder' | 'host'; text: string } | null>(null)
  const [settingUp, setSettingUp] = useState(false)
  const [opening, setOpening] = useState(false)
  const [openError, setOpenError] = useState<string | null>(null)

  const gasCity = useModuleSettingsStore(state => state.enableGasCity)
  const git = useGitViews()
  const wsl = useQuery({ queryKey: ['wsl-distributions'], queryFn: () => unwrap(commands.listWslDistributions()), staleTime: 60_000, retry: false }).data
  const place = useLocation()
  const { busy, look, found, problem, failed, check } = place
  const addToProjects = useAddToProjects()

  useEffect(() => { if (start.address) void check(start.address) }, [start.address, check])

  const distributionName = distribution ?? defaultDistribution(wsl)
  const computer = source === 'ssh' ? `ssh://${host.trim()}` : source === 'wsl' ? `wsl://${distributionName}` : null
  const sources = (Object.keys(SOURCES) as ProjectSource[]).filter(option =>
    option === 'wsl' ? wsl?.supported || source === 'wsl' : option === 'gascity' ? gasCity : true)

  const forget = (all = false) => {
    place.reset(all)
    setWrong(null)
    setSettingUp(false)
    setOpenError(null)
  }
  const checkHost = () => {
    const text = source === 'ssh' ? hostProblem(host.trim()) : null
    setWrong(text === null ? null : { field: 'host', text })
    return text === null
  }
  const test = () => {
    forget(true)
    if (computer && checkHost()) void place.lookAt(computer)
  }
  const checkFolder = (path = folder) => {
    setSettingUp(false)
    setOpenError(null)
    if (!checkHost()) return
    if (!path.trim()) return setWrong({ field: 'folder', text: 'Choose a folder, or enter its path.' })
    if (computer) void place.checkOn(computer, path.trim(), look)
    else void check(path.trim())
  }
  const browse = async () => {
    try {
      const chosen = await unwrap(commands.pickFolder(folder.trim() || null))
      if (chosen === null) return
      forget()
      setFolder(chosen)
      void check(chosen)
    } catch (error) {
      setWrong({ field: 'folder', text: `The folder window did not open. Enter the path instead. (${errorMessage(error)})` })
    }
  }
  const open = async () => {
    if (!found) return
    setOpenError(null)
    setOpening(true)
    try {
      if (await addToProjects(found.address)) closeAddProject()
    } catch (error) {
      setOpenError(errorMessage(error))
    } finally {
      setOpening(false)
    }
  }

  const useful = found !== null && showsSomething(found.capabilities)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (busy || opening || settingUp) return
    if (useful) void open()
    else if (source !== 'gascity') checkFolder()
  }

  const folderField = (label: string, helper: string) => (
    <Field id={`${id}-folder`} label="Folder" helper={helper} error={wrong?.field === 'folder' ? wrong.text : undefined}>
      <div className="flex gap-2">
        <TextInput
          id={`${id}-folder`}
          value={folder}
          onChange={event => { setFolder(event.target.value); forget() }}
          placeholder={label}
          invalid={wrong?.field === 'folder'}
          aria-describedby={wrong?.field === 'folder' ? `${id}-folder-error` : `${id}-folder-helper`}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
        {source === 'local' && <Button leadingIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => void browse()}>Choose a folder…</Button>}
      </div>
    </Field>
  )

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-1">
        <Dialog.Header className="border-0 p-0 text-xl">Add a project</Dialog.Header>
        <IconButton label="Close" onClick={closeAddProject}><Icon name="X" /></IconButton>
      </div>

      <div className="@container flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pt-1 pb-5">
        <p className="text-sm text-(--color-fg-muted)">A project is the folder that holds your work list or plans. BeadSpec looks into it first and changes nothing.</p>

        <div role="radiogroup" aria-label="Where is it?" className="grid grid-flow-row grid-cols-2 gap-2 @compact:auto-cols-fr @compact:grid-flow-col @compact:grid-cols-none">
          {sources.map(option => (
            <Choice
              key={option}
              name={`${id}-source`}
              value={option}
              checked={source === option}
              mark={false}
              onChoose={() => { setSource(option); forget(true); setFolder('') }}
              className="justify-center gap-2 px-2 whitespace-nowrap"
            >
              <Icon name={SOURCES[option].icon} className="shrink-0 text-(--color-fg-muted)" />
              {SOURCES[option].label}
            </Choice>
          ))}
        </div>

        {source === 'local' && folderField('/home/me/project', 'You can also paste a full address, such as ssh://host/srv/project.')}

        {source === 'wsl' && (
          <>
            <Field id={`${id}-distribution`} label="Distribution" helper="Looking into one that is stopped starts it.">
              <div className="flex gap-2">
                <select
                  id={`${id}-distribution`}
                  value={distributionName}
                  onChange={event => { setDistribution(event.target.value); forget(true) }}
                  className="h-(--control-h) w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 text-sm text-(--color-fg)"
                >
                  {wsl?.distributions.map(({ name, running }) => <option key={name} value={name}>{running ? name : `${name} (stopped)`}</option>)}
                </select>
                <Button loading={busy === 'look'} disabled={!distributionName} onClick={test}>Look for projects</Button>
              </div>
            </Field>
            {wsl && wsl.distributions.length === 0 && (
              <Notice title="There is no Linux distribution yet">Install one from the Microsoft Store, for example Ubuntu. Start it once, then come back.</Notice>
            )}
            {folderField('~/project', 'A folder inside Linux. ~ is your home folder there.')}
          </>
        )}

        {source === 'ssh' && (
          <>
            <HostField
              id={`${id}-host`}
              value={host}
              error={wrong?.field === 'host' ? wrong.text : undefined}
              onChange={value => { setHost(value); forget(true) }}
              onEnter={test}
              action={<Button loading={busy === 'look'} onClick={test}>Test connection</Button>}
            />
            {folderField('~/project', 'A folder on that computer. ~ is your home folder there.')}
          </>
        )}

        {source === 'gascity' && <LocalRigs name={`${id}-rig`} chosen={folder || null} onChoose={path => { setFolder(path); void check(path) }} />}

        {look && computer && (
          <section className="flex flex-col gap-2">
            <p role="status" className="flex items-center gap-2 text-sm">
              <Icon name="CircleCheck" className="text-(--color-success)" />
              <span>Connected to {source === 'ssh' ? host.trim() : distributionName}.
                <span className="text-(--color-fg-muted)"> {look.projects.length > 0 ? 'These projects are in the usual folders there:' : 'No project is in the usual folders there. Enter its folder above.'}</span>
              </span>
            </p>
            {look.projects.length > 0 && (
              <ProjectChoices
                label="Projects found there"
                name={`${id}-found`}
                projects={look.projects}
                chosen={found?.address ?? null}
                onChoose={address => {
                  const project = look.projects.find(entry => entry.address === address)
                  setFolder('')
                  forget()
                  if (project) place.choose(project)
                }}
              />
            )}
          </section>
        )}

        {busy === 'check' && <p role="status" className="flex items-center gap-2 text-sm text-(--color-fg-muted)"><Icon name="LoaderCircle" className="animate-spin motion-reduce:animate-none" />Looking into the folder…</p>}
        {problem && <Problem problem={problem} />}

        {found && !settingUp && (useful
          ? (
            <section aria-label="Found" className="flex flex-col gap-3 rounded-lg bg-(--color-surface) p-4 ring-1 ring-(--color-border) ring-inset">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p role="status" className="truncate text-sm font-medium text-(--color-fg)">{found.name} can be opened</p>
                  <p className="truncate text-xs text-(--color-fg-muted)" title={found.address}>{found.address}</p>
                </div>
                <Parts capabilities={found.capabilities} />
              </div>
              {!found.capabilities.has_beads && (
                <p className="text-sm text-(--color-fg-muted)">
                  It has no Beads work list, so BeadSpec shows only the parts that are there.{' '}
                  <Button variant="link" className="h-auto border-0 p-0 font-normal" onClick={() => setSettingUp(true)}>Set up Beads here</Button>
                </p>
              )}
            </section>
          )
          : (
            <section aria-label="Nothing found yet" className="flex flex-col items-start gap-3 rounded-lg bg-(--color-surface) p-4 ring-1 ring-(--color-border) ring-inset">
              <div>
                <h3 role="status" className="text-sm font-medium text-(--color-fg)">This folder has no work in it yet</h3>
                <p className="mt-1 text-sm text-(--color-fg-muted)">BeadSpec looked in {found.name} for a work list from Beads and plans from OpenSpec. You can start a work list here, or choose another folder.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => setSettingUp(true)}>Set up Beads here</Button>
                {git && found.capabilities.has_git && <Button variant="ghost" loading={opening} onClick={() => void open()}>Open it for its code only</Button>}
              </div>
            </section>
          )
        )}
        {found?.capabilities.has_gas_city && (isSshProject(found.address) || isWslProject(found.address)) && (
          <RemoteRigs city={found.address} name={`${id}-remote-rig`} onChoose={address => void check(address, look)} />
        )}

        {found && settingUp && (
          <SetUpBeads
            address={found.address}
            onCancel={() => setSettingUp(false)}
            onDone={() => { setSettingUp(false); void check(found.address, look) }}
          />
        )}
        {openError && found && <Notice title={`Could not open ${found.name}`} details={openError}>The folder is there, but its work list did not answer. Try again, or choose another project.</Notice>}
      </div>

      <Dialog.Footer className="px-6 py-4">
        <Button onClick={closeAddProject}>Cancel</Button>
        {useful && found
          ? <Button type="submit" variant="primary" loading={opening} disabled={settingUp}>Open {found.name}</Button>
          : source !== 'gascity' && !settingUp && (
            <Button type={failed === 'look' ? 'button' : 'submit'} onClick={failed === 'look' ? test : undefined} variant={found ? 'secondary' : 'primary'} disabled={busy !== null}>
              {failed === 'look' ? 'Test again' : failed || found ? 'Check again' : 'Check'}
            </Button>
          )}
      </Dialog.Footer>
    </form>
  )
}

function defaultDistribution(wsl: WslDistributions | undefined): string {
  return (wsl?.distributions.find(entry => entry.is_default) ?? wsl?.distributions[0])?.name ?? ''
}

interface HostFieldProps { id: string; value: string; error?: string; onChange: (value: string) => void; onEnter: () => void; action: ReactNode }

function HostField({ id, value, error, onChange, onEnter, action }: HostFieldProps) {
  const hosts = useQuery({ queryKey: ['ssh-hosts'], queryFn: () => commands.listSshHosts(), staleTime: 60_000, retry: false }).data ?? []
  return (
    <Field id={id} label="Host" helper="A name from your SSH settings, or user@host. BeadSpec signs in with your own keys and never asks for a password." error={error}>
      <div className="flex gap-2">
        <TextInput
          id={id}
          list={`${id}-known`}
          value={value}
          onChange={event => onChange(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); onEnter() } }}
          placeholder="build-box"
          invalid={error !== undefined}
          aria-describedby={error ? `${id}-error` : `${id}-helper`}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
        {action}
      </div>
      <datalist id={`${id}-known`}>{hosts.map(host => <option key={host} value={host}>{host}</option>)}</datalist>
    </Field>
  )
}

function LocalRigs({ name, chosen, onChoose }: { name: string; chosen: string | null; onChoose: (path: string) => void }) {
  const { data, isPending, error, refetch } = useCityList(null)
  if (isPending) return <p role="status" className="text-sm text-(--color-fg-muted)">Looking for cities on this computer…</p>
  if (error) {
    return <Notice title="BeadSpec could not look for cities" details={errorMessage(error)} actions={<Button size="sm" onClick={() => void refetch()}>Try again</Button>}>You can still add the folder of a project under “This computer”.</Notice>
  }
  const projects = cityProjects(data.cities)
  return projects.length > 0
    ? <ProjectChoices label="Rigs on this computer" name={name} projects={projects} chosen={chosen} onChoose={onChoose} />
    : <p className="rounded-lg bg-(--color-surface) p-4 ring-1 ring-(--color-border) ring-inset text-sm text-(--color-fg-muted)">No Gas City was found on this computer. For a city on another computer, choose SSH and enter the folder of the city.</p>
}

/** Rigs of a city on another computer. */
function RemoteRigs({ city, name, onChoose }: { city: string; name: string; onChoose: (address: string) => void }) {
  const { data, isPending, error } = useQuery({
    queryKey: ['remote-rigs', city],
    queryFn: () => unwrap(isWslProject(city) ? commands.listWslCityRigs(city) : commands.listSshCityRigs(city)),
    staleTime: 60_000, retry: false,
  })
  if (isPending) return <p role="status" className="text-sm text-(--color-fg-muted)">Looking for the rigs of this city…</p>
  if (error) return <Notice title="The rigs of this city could not be listed" details={errorMessage(error)}>You can still open the city itself, or enter the folder of a rig.</Notice>
  const rigs: ProjectChoice[] = data.map(rig => ({ address: rig.project_path, name: rig.name }))
  if (rigs.length === 0) return <p className="text-sm text-(--color-fg-muted)">No rig of this city has a work list yet.</p>
  return (
    <section className="flex flex-col gap-2">
      <p className="text-sm text-(--color-fg-muted)">This is a city. You can open one of its rigs instead:</p>
      <ProjectChoices label="Rigs of this city" name={name} projects={rigs} chosen={null} onChoose={onChoose} />
    </section>
  )
}
