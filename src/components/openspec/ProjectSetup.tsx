import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { InstalledSkills, OpenSpecSetup } from '../../bindings'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import tools from '../../lib/openspec/tools.json'
import { CommandDialog } from '../cli/CommandAction'
import { Button } from '../ui/Button'
import { Choice } from '../ui/Choice'
import { Field, TextInput } from '../ui/Field'
import { Notice } from './parts'

const COPILOT = 'github-copilot'
const selectClass = 'w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-1.5 text-sm text-(--color-fg)'
const sorted = [...tools].sort((a, b) => a.name.localeCompare(b.name))
const nameOf = (id: string) => tools.find(tool => tool.id === id)?.name ?? id

const useSetup = (project: string) => useQuery({
  queryKey: ['openspec-setup', project], queryFn: () => unwrap(commands.readOpenSpecSetup(project)),
  retry: false, refetchOnWindowFocus: false,
})

/** For which coding agents OpenSpec is set up, and the form to set up more. */
export function ProjectSetup({ project }: { project: string }) {
  const setup = useSetup(project)
  if (setup.isPending) return <p role="status">Looking for the instructions of OpenSpec…</p>
  if (setup.error) {
    return <Notice tone="danger" role="alert" action={<Button size="sm" onClick={() => void setup.refetch()}>Try again</Button>}>{errorMessage(setup.error)}</Notice>
  }
  return (
    <div className="space-y-5">
      <Installed setup={setup.data} />
      <section aria-labelledby="openspec-setup-form" className="space-y-3">
        <h3 id="openspec-setup-form" className="font-medium text-(--color-fg)">Set up coding agents</h3>
        <SetupForm project={project} />
      </section>
    </div>
  )
}

function Installed({ setup }: { setup: OpenSpecSetup }) {
  const waiting = setup.changes.length
  return (
    <section aria-label="Installed instructions" className="space-y-3">
      <p>OpenSpec gives coding agents instructions, called skills. An agent finds them in its own folder or in <code>.agents/skills</code>.</p>
      <SkillList title="In this project" skills={setup.project} prefix="" empty="No coding agent has instructions of OpenSpec in this project." />
      {setup.project.length > 0 && !setup.problem && (
        <p role="status">{waiting === 0
          ? 'These instructions match the installed OpenSpec version and your workflows.'
          : `An update would change ${waiting === 1 ? 'one file' : `${waiting} files`}. Choose “Manage OpenSpec”, then “Update instructions”.`}</p>
      )}
      <SkillList title="For all your projects" skills={setup.computer} prefix="~/" empty="No instructions are installed for all projects." />
    </section>
  )
}

function SkillList({ title, skills, prefix, empty }: { title: string; skills: InstalledSkills[]; prefix: string; empty: string }) {
  return (
    <div>
      <h3 className="font-medium text-(--color-fg)">{title}</h3>
      {skills.length === 0 ? <p>{empty}</p> : (
        <ul aria-label={title} className="mt-1 divide-y divide-(--color-border) rounded-md border border-(--color-border)">
          {skills.map(({ tool, name, folder, version }) => (
            <li key={tool} className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5">
              <span className="text-(--color-fg)">{name}</span>
              <code className="text-xs [overflow-wrap:anywhere]">{prefix}{folder}</code>
              {version && <span className="ml-auto text-xs">Version {version}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** All choices of `openspec init`. It runs without questions, so they are asked here. */
export function SetupForm({ project, onDone }: { project: string; onDone?: () => void }) {
  const client = useQueryClient()
  const setup = useSetup(project)
  const [picked, setPicked] = useState<string[]>([])
  const [all, setAll] = useState(false)
  const [everywhere, setEverywhere] = useState(false)
  const [language, setLanguage] = useState('')
  const [profile, setProfile] = useState('')
  const [cloud, setCloud] = useState(false)
  const [open, setOpen] = useState(false)

  const none = !all && picked.length === 0
  const global = everywhere && !none
  const onlyHere = global ? picked.filter(id => !tools.find(tool => tool.id === id)?.everywhere) : []
  const copilot = all || picked.includes(COPILOT)
  const flags: Record<string, string> = {
    tools: all ? 'all' : none ? 'none' : picked.join(','),
    scope: global ? 'global' : 'project',
    'no-animation': 'true',
    ...language.trim() && { language: language.trim() },
    ...profile && { profile },
    ...copilot && (cloud && !global ? { 'copilot-cloud': 'true' } : { 'no-copilot-cloud': 'true' }),
  }
  const done = () => {
    void client.invalidateQueries({ queryKey: ['openspec-setup'] })
    void client.invalidateQueries({ queryKey: ['openspec-report'] })
    void invalidateSpecs(client, project)
    onDone?.()
  }

  return (
    <>
      <form className="w-full space-y-4 text-sm" onSubmit={event => { event.preventDefault(); setOpen(true) }}>
        <Field id="openspec-tools" label="Coding agents" helper={none ? 'Without a coding agent, only the folder openspec is created.' : undefined}>
          <select id="openspec-tools" className={selectClass} value={all ? 'all' : ''} onChange={event => {
            const id = event.target.value
            setAll(id === 'all')
            setPicked(id === 'all' || id === '' ? [] : [...picked, id])
          }}>
            <option value="">{picked.length ? 'Add another one' : 'None'}</option>
            <option value="all">All that OpenSpec supports</option>
            {sorted.filter(tool => !picked.includes(tool.id)).map(tool => <option key={tool.id} value={tool.id}>{tool.name}</option>)}
          </select>
        </Field>
        {picked.length > 0 && (
          <ul aria-label="Chosen coding agents" className="flex flex-wrap gap-1">
            {picked.map(id => <li key={id}><Button size="sm" aria-label={`Remove ${nameOf(id)}`} onClick={() => setPicked(picked.filter(other => other !== id))}>{nameOf(id)} ×</Button></li>)}
          </ul>
        )}
        <fieldset disabled={none} className="space-y-2">
          <legend className="mb-1 font-medium text-(--color-fg)">Where the instructions go</legend>
          <Choice name="openspec-scope" value="project" checked={!global} onChoose={() => setEverywhere(false)}>
            <span className="min-w-0 flex-1">This project<span className="block text-xs text-(--color-fg-muted)">Files in the project. The others who work on it get them too.</span></span>
          </Choice>
          <Choice name="openspec-scope" value="global" checked={global} onChoose={() => setEverywhere(true)}>
            <span className="min-w-0 flex-1">All projects<span className="block text-xs text-(--color-fg-muted)">Files in your home folder on the computer of this project: <code>~/.agents/skills</code> and the folder of each chosen agent.</span></span>
          </Choice>
        </fieldset>
        {onlyHere.length > 0 && <p role="alert" className="text-(--color-danger-fg)">{onlyHere.map(nameOf).join(' and ')} can only be set up in this project.</p>}
        {copilot && !global && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={cloud} onChange={event => setCloud(event.target.checked)} />
            <span>Also set up the cloud agent of GitHub Copilot<span className="block text-xs text-(--color-fg-muted)">Adds a workflow file for GitHub. Read it before you push it.</span></span>
          </label>
        )}
        <Field id="openspec-language" label="Language of the plans (optional)" helper="Such as German. OpenSpec notes it in openspec/config.yaml. Without it, the agent decides.">
          <TextInput id="openspec-language" type="text" autoComplete="off" value={language} onChange={event => setLanguage(event.target.value)} />
        </Field>
        <Field id="openspec-profile" label="Workflows" helper="Decides which instructions are installed. “Global settings” shows and changes the selection.">
          <select id="openspec-profile" className={selectClass} value={profile} onChange={event => setProfile(event.target.value)}>
            <option value="">As in the global settings</option>
            <option value="core">The six standard workflows</option>
            <option value="custom">Your own selection</option>
          </select>
        </Field>
        {!open && <Consequences setup={setup.data} problem={setup.error ? errorMessage(setup.error) : null} global={global} />}
        <Button type="submit" variant="primary" loading={setup.isPending} disabled={onlyHere.length > 0}>Set up…</Button>
      </form>
      {open && (
        <CommandDialog
          program="openspec" command="init" place={{ projectPath: project }} preset={{ flags }}
          intro={<Consequences setup={setup.data} problem={setup.error ? errorMessage(setup.error) : null} global={global} />}
          onDone={done} onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** What the setup removes or changes here. It does not ask itself. */
function Consequences({ setup, problem, global }: { setup: OpenSpecSetup | undefined; problem: string | null; global: boolean }) {
  if (!setup && !problem) return <p role="status">Looking for files of older versions…</p>
  const unknown = problem ?? setup?.problem
  if (global) {
    if (!setup?.project.length) return <p>In this project, only the folder <code>openspec</code> is created or completed.</p>
    return (
      <Notice tone="warning">
        The project then uses the instructions in your home folder. OpenSpec removes its own instructions from this project, for {setup.project.map(({ name }) => name).join(', ')}. Others who work on it need their own setup.
      </Notice>
    )
  }
  if (unknown) {
    return <Notice tone="warning">BeadSpec+ could not find out which files of older OpenSpec versions are here. The setup deletes them without asking. Save your work in Git first. <span className="block text-xs">{unknown}</span></Notice>
  }
  const deleted = setup?.changes.filter(({ action }) => action === 'delete') ?? []
  const changed = setup?.changes.filter(({ action }) => action === 'update') ?? []
  if (deleted.length + changed.length === 0) return <p>No files of older OpenSpec versions were found. Nothing is deleted.</p>
  return (
    <Notice tone="warning">
      {deleted.length > 0 && <FileList title={`These files of older versions are deleted (${deleted.length}):`} files={deleted.map(({ path }) => path)} />}
      {changed.length > 0 && <FileList title={`These files are changed (${changed.length}). In files such as AGENTS.md, only the part of OpenSpec is removed:`} files={changed.map(({ path }) => path)} />}
      Save your work in Git first, so that you can go back.
    </Notice>
  )
}

function FileList({ title, files }: { title: string; files: string[] }) {
  return (
    <div className="mb-2">
      <p>{title}</p>
      <ul className="mt-1 max-h-40 overflow-y-auto font-mono text-xs [overflow-wrap:anywhere]">{files.map(file => <li key={file}>{file}</li>)}</ul>
    </div>
  )
}
