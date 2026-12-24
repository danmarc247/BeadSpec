import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RegisteredStore, Workset, WorksetTool } from '../../bindings'
import { usePlanningHome } from '../../hooks/usePlanningHome'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { preferredTool, useWorksetTools } from '../../stores/worksetTools'
import { CommandAction } from '../cli/CommandAction'
import { Button } from '../ui/Button'
import { Chip, Notice } from './parts'
import { useChooseStore } from './PlanningStore'

const SELECT = 'min-w-0 rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 py-1 text-sm text-(--color-fg)'
const LIST = 'divide-y divide-(--color-border) rounded-md border border-(--color-border)'

/** Shared planning: the stores and worksets on the computer of the project. */
export function StoreControls({ project }: { project: string }) {
  const places = useQuery({ queryKey: ['openspec-places', project], queryFn: () => unwrap(commands.readOpenSpecPlaces(project)), retry: false })
  if (places.isPending) return <p role="status">Reading stores and worksets…</p>
  if (places.error) {
    return <Notice tone="danger" role="alert" action={<Button size="sm" onClick={() => void places.refetch()}>Try again</Button>}>{errorMessage(places.error)}</Notice>
  }
  const { stores, worksets, tools, tools_problem } = places.data
  return (
    <div className="space-y-6">
      <Stores project={project} stores={stores} />
      <Worksets project={project} worksets={worksets} tools={tools} problem={tools_problem} />
    </div>
  )
}

/** The dialog of the operating system shows folders of this computer only. */
const foldersOf = (project: string, ...names: string[]) => (isSshProject(project) || isWslProject(project) ? [] : names)

function Stores({ project, stores }: { project: string; stores: RegisteredStore[] }) {
  const place = { projectPath: project }
  const home = usePlanningHome(project).data
  const choose = useChooseStore(project)
  const current = home?.chosen ?? home?.home?.store
  return (
    <section className="space-y-3" aria-labelledby="openspec-stores">
      <h3 id="openspec-stores" className="font-semibold text-(--color-fg)">Stores</h3>
      <p>A store is a separate folder with changes and specs that several projects can share.</p>
      {choose.error && <Notice tone="danger" role="alert">{errorMessage(choose.error)}</Notice>}
      {stores.length === 0 ? <p>No store is registered on the computer of this project.</p> : (
        <ul className={LIST}>
          {stores.map(({ id, folder }) => (
            <li key={id} className="space-y-2 px-3 py-2">
              <p className="flex flex-wrap items-center gap-2 font-medium text-(--color-fg)">{id}{current === id && <Chip tone="info">In use here</Chip>}</p>
              <p className="break-all font-mono text-xs">{folder}</p>
              <div className="flex flex-wrap gap-2">
                {home?.chosen === id
                  ? <Button size="xs" loading={choose.isPending} onClick={() => choose.mutate(null)}>Leave this store</Button>
                  : current !== id && <Button size="xs" loading={choose.isPending && choose.variables === id} onClick={() => choose.mutate(id)}>Work in this store</Button>}
                <CommandAction size="xs" variant="ghost" program="openspec" command="store unregister" place={place} preset={{ args: { id } }}
                  intro={<p>Removes the store {id} from the list of this computer. The folder and its files stay. Projects that use the store cannot read it until it is registered again.</p>}
                >Forget…</CommandAction>
                <CommandAction size="xs" variant="ghost" program="openspec" command="store remove" place={place} preset={{ args: { id }, flags: { yes: 'true' } }} confirm={id}
                  intro={<p>Deletes the folder <code className="break-all">{folder}</code> with all changes and specs in it, and forgets the store. Work that is in no other copy is lost. “Forget” keeps the folder.</p>}
                >Delete with folder…</CommandAction>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <CommandAction size="sm" program="openspec" command="store setup" place={place} fields={['id', 'path', 'remote', 'no-init-git']} needed={['id', 'path']} folders={foldersOf(project, 'path')}
          intro={<p>Creates a folder for shared plans and registers it. Git is set up in it with a first commit, unless you skip that. The remote address is only noted down, nothing is sent.</p>}
        >Create a store…</CommandAction>
        <CommandAction size="sm" program="openspec" command="store register" place={place} fields={['path', 'id']} needed={['path']} folders={foldersOf(project, 'path')} preset={{ flags: { yes: 'true' } }} suggested={{ args: { path: '.' } }}
          intro={<p>Registers a folder that has OpenSpec plans already, such as a cloned store. A dot stands for this project. OpenSpec adds .openspec-store/store.yaml if it is missing.</p>}
        >Register a folder…</CommandAction>
      </div>
      <details>
        <summary className="cursor-pointer">A separate copy of the store for this project</summary>
        <p className="my-2">For a project whose openspec/config.yaml has “checkout: dedicated”. The copy that is registered above cannot be used for this.</p>
        <div className="flex flex-wrap gap-2">
          <CommandAction size="sm" program="openspec" command="store bind" place={place} fields={['path']} folders={foldersOf(project, 'path')}>Connect a copy…</CommandAction>
          <CommandAction size="sm" program="openspec" command="store unbind" place={place}>Disconnect it…</CommandAction>
        </div>
      </details>
    </section>
  )
}

function Worksets({ project, worksets, tools, problem }: { project: string; worksets: Workset[]; tools: WorksetTool[]; problem: string | null }) {
  const place = { projectPath: project }
  const usable = tools.filter(tool => tool.problem === null)
  const last = useWorksetTools(state => state.last)
  const suggested = usable.find(tool => tool.id === last)?.id ?? ''
  return (
    <section className="space-y-3" aria-labelledby="openspec-worksets">
      <h3 id="openspec-worksets" className="font-semibold text-(--color-fg)">Worksets</h3>
      <p>A workset is a saved group of folders that open together. The first folder is the main one.</p>
      {problem && <Notice tone="warning">{problem} Only the built-in programs are listed.</Notice>}
      {worksets.length === 0 ? <p>No workset is saved on the computer of this project.</p> : (
        <ul className={LIST}>{worksets.map(workset => <WorksetRow key={workset.name} project={project} workset={workset} tools={tools} />)}</ul>
      )}
      <div className="flex flex-wrap gap-2">
        <CommandAction size="sm" program="openspec" command="workset create" place={place} fields={['name', 'member', 'tool']} needed={['name', 'member']} folders={foldersOf(project, 'member')}
          suggested={{ flags: { member: '.', tool: suggested } }} choices={{ tool: usable.map(tool => tool.id) }}
          intro={<p>Saves a group of folders. A dot stands for this project.</p>}
        >New workset…</CommandAction>
        <CommandAction size="sm" program="openspec" command="context" place={place} fields={['code-workspace']} needed={['code-workspace']} suggested={{ flags: { 'code-workspace': 'plans.code-workspace' } }}
          intro={<p>Writes a VS Code workspace file with the folders that belong to the plans of this project. An existing file is not replaced.</p>}
        >Save a VS Code workspace…</CommandAction>
      </div>
      <details>
        <summary className="cursor-pointer">Programs that can open a workset</summary>
        <ul className="mt-2 space-y-1">
          {tools.map(tool => <li key={tool.id}><strong className="text-(--color-fg)">{tool.label}</strong>: {tool.problem ?? 'Available'}</li>)}
        </ul>
        <p className="mt-2">Add or change programs under “openers” in the global settings of OpenSpec.</p>
      </details>
    </section>
  )
}

function WorksetRow({ project, workset: { name, tool: saved, members }, tools }: { project: string; workset: Workset; tools: WorksetTool[] }) {
  const place = { projectPath: project }
  const memory = useWorksetTools()
  const [picked, setPicked] = useState<string | null>(null)
  const wanted = picked ?? preferredTool(memory, project, name, saved)
  const tool = tools.find(({ id }) => id === wanted) ?? tools.find(({ problem }) => problem === null)
  return (
    <li className="space-y-2 px-3 py-2">
      <p className="font-medium text-(--color-fg)">{name}</p>
      <ul className="text-xs">{members.map(member => <li key={member.name} className="break-all"><span className="text-(--color-fg)">{member.name}</span> <span className="font-mono">{member.path}</span></li>)}</ul>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={`Program for ${name}`} className={SELECT} value={tool?.id ?? ''} onChange={event => { setPicked(event.target.value); memory.remember(project, name, event.target.value) }}>
          {!tool && <option value="">No program found</option>}
          {tools.map(({ id, label, problem }) => <option key={id} value={id} disabled={problem !== null}>{label}{problem !== null && ' (not available)'}</option>)}
        </select>
        <CommandAction size="xs" program="openspec" command="workset open" place={place} disabled={!tool || tool.problem !== null}
          preset={{ args: { name }, flags: tool && tool.id !== saved ? { tool: tool.id } : {} }}
          intro={<p>Opens the folders in {tool?.label}. Open only projects you trust.</p>}
        >Open…</CommandAction>
        <CommandAction size="xs" variant="ghost" program="openspec" command="workset remove" place={place} preset={{ args: { name }, flags: { yes: 'true' } }}
          intro={<p>Forgets the group {name}. Its folders stay as they are.</p>}
        >Remove…</CommandAction>
      </div>
      {tool?.problem && <p className="text-xs">{tool.problem}</p>}
    </li>
  )
}
