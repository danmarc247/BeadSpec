import { OpenSpecFeedback } from './OpenSpecFeedback'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { commands, unwrap } from '../../ipc'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { CommandCatalogue } from '../cli/CommandCatalogue'
import { StoreControls } from './StoreControls'
import { CustomizeOpenSpec } from './CustomizeOpenSpec'
import { ManageOpenSpec } from './ManageOpenSpec'
import { Notice } from './parts'

const REPORTS = [
  ['doctor', 'Project health', 'Check the planning folder and its links to other repositories.'],
  ['context', 'Working context', 'See which repositories belong to this planning workspace.'],
  ['store list', 'Stores', 'Find the shared planning repositories registered on this machine.'],
  ['store doctor', 'Store health', 'Check registrations and metadata for all stores.'],
  ['workset list', 'Worksets', 'See saved groups of folders that open together.'],
  ['status --all', 'All changes', 'Check which documents each active change still needs.'],
  ['lifecycle actions', 'Lifecycle actions', 'Inspect the actions configured for each stage. Nothing runs.'],
  ['instructions create', 'Creation guidance', 'Read project guidance and actions for starting a change.'],
  ['schema which --all', 'Workflow sources', 'See where each workflow comes from and which definitions it overrides.'],
  ['schema validate', 'Workflow checks', 'Check the structure and templates of project workflows.'],
  ['templates', 'Templates', 'Find document templates for the default workflow.'],
  ['config list', 'Profile', 'See the global profile and selected workflows. Delivery is a legacy setting in OpenSpec 2.'],
  ['version', 'Installation', 'Check the installed version and where it came from.'],
] as const

const EXAMPLES = [
  ['Project setup', [
    ['Choose coding tools for this project', 'init'],
    ['Refresh installed agent instructions', 'update'],
    ['Select a global workflow profile', 'config profile'],
    ['Open global settings in your editor', 'config edit'],
    ['Check for a newer release', 'version --check'],
    ['Review standalone installation options', 'install --help'],
    ['Set up shell completion', 'completion install'],
    ['Review feedback options', 'feedback --help'],
  ]],
  ['Shared planning', [
    ['Create a shared planning repository', 'store setup'],
    ['Register an existing store', 'store register'],
    ['Connect a checkout to this project', 'store bind --help'],
    ['Create a group of folders', 'workset create'],
    ['Open a saved workset', 'workset open --help'],
    ['Export an editor workspace', 'context --help'],
  ]],
  ['Custom workflows', [
    ['Create a workflow schema', 'schema init --help'],
    ['Customize an existing schema', 'schema fork --help'],
    ['Link, update or extract presets', 'preset --help'],
  ]],
] as const

function TerminalGuide() {
  return (
    <div className="space-y-3">
      <p>Copy a command and run it in the project folder on the project’s machine. Setup commands can change files and global settings.</p>
      {EXAMPLES.map(([group, entries]) => (
        <details key={group} className="rounded-md border border-(--color-border) p-3">
          <summary className="cursor-pointer font-medium text-(--color-fg)">{group}</summary>
          {entries.map(([label, args]) => <CopyCommand key={args} className="mt-3" label={label} command={`openspec ${args}`} />)}
        </details>
      ))}
      <details className="rounded-md border border-(--color-border) p-3">
        <summary className="cursor-pointer font-medium text-(--color-fg)">Coding agent prompts</summary>
        <CopyCommand className="mt-3" label="Paste into your coding agent to plan an idea" command="Use openspec-propose. Ask what I want to change, prepare the planning documents and stop for review." />
        <CopyCommand className="mt-3" label="Learn with a small change" command="Use openspec-onboard to guide me through a small change. Ask me before editing files." />
      </details>
    </div>
  )
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

function Report({ value }: { value: unknown }) {
  const data = object(value)
  const root = object(data.root)
  return (
    <div className="space-y-2 select-text [overflow-wrap:anywhere]">
      {typeof root.healthy === 'boolean' && (
        <Notice role="status" tone={root.healthy ? 'success' : 'warning'}>
          {root.healthy ? 'Project links are healthy.' : 'Project links need attention.'}
        </Notice>
      )}
      {typeof root.path === 'string' && <p>Planning folder <code>{root.path}</code></p>}
      {Array.isArray(value) ? <Records items={value} /> : (
        <dl className="divide-y divide-(--color-border)">
          {Object.entries(data).map(([key, item]) => (
            <div key={key} className="py-2">
              <dt className="font-medium text-(--color-fg) first-letter:uppercase">{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
              <dd className="mt-1">{Array.isArray(item) ? <Records items={item} /> : <Detail item={item} />}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function Records({ items }: { items: unknown[] }) {
  const [limit, setLimit] = useState(25)
  if (!items.length) return <>None</>
  return (
    <div className="space-y-1">
      {items.slice(0, limit).map((item, index) => {
        const row = object(item)
        const title = [row.changeName, row.name, row.id, row.hook, row.message, row.path].find(v => typeof v === 'string')
        if (!title) return <Detail key={index} item={item} />
        return (
          <details key={index} className="rounded-md bg-(--color-bg) px-2 py-1.5">
            <summary className="cursor-pointer">{String(title)}{typeof row.isPlanningComplete === 'boolean' && (row.isPlanningComplete ? ' · Planned' : ' · Planning')}</summary>
            <Detail item={item} />
          </details>
        )
      })}
      {items.length > limit && <Button size="sm" onClick={() => setLimit(limit + 25)}>Show more ({items.length - limit} left)</Button>}
    </div>
  )
}

function Detail({ item }: { item: unknown }) {
  if (item === null) return <>None</>
  if (typeof item !== 'object') return <p className="whitespace-pre-wrap">{String(item)}</p>
  return <pre className="whitespace-pre-wrap font-mono text-xs">{JSON.stringify(item, null, 2)}</pre>
}

export function ReportPanel({ project, report, showCommand = true }: { project: string; report: string; showCommand?: boolean }) {
  const query = useQuery({
    queryKey: ['openspec-report', project, report],
    queryFn: async (): Promise<unknown> => JSON.parse(await unwrap(commands.inspectOpenSpec(project, report))),
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  return (
    <>
      {showCommand && <CopyCommand command={`openspec ${report} --json`} />}
      {query.isFetching ? <p role="status">Reading OpenSpec…</p> : query.error ? (
        <Notice tone="danger" role="alert" action={<Button size="sm" onClick={() => void query.refetch()}>Try again</Button>}>
          {String(query.error)}
        </Notice>
      ) : (
        <>
          <Button size="sm" onClick={() => void query.refetch()}>Refresh</Button>
          <Report value={query.data} />
          {report === 'lifecycle actions' && <CopyCommand label="Paste into a coding agent to review a hook" command="Run openspec lifecycle actions --json in this project. Ask me which change and hook to review. Show the resolved instructions, commands, working directories and effects before execution. Wait for my approval. Run only the approved actions at the correct workflow stage and report results, stopping on failure." />}
        </>
      )}
    </>
  )
}

export function WorkspaceTools({ project, onClose }: { project: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<string>('doctor')
  const report = REPORTS.find(([id]) => id === selected)
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <Dialog.Content size="wide">
        <Dialog.Header>OpenSpec tools</Dialog.Header>
        <Dialog.Body className="space-y-3">
          <label className="block">
            <span className="block truncate text-xs" title={project}>{project}</span>
            <select disabled={busy} aria-label="OpenSpec tool" className="mt-1 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-(--color-fg)" value={selected} onChange={event => setSelected(event.target.value)}>
              <optgroup label="Read-only reports">
                {REPORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </optgroup>
              {!isSshProject(project) && !isWslProject(project) && <option value="manage">Manage OpenSpec</option>}
              {!isSshProject(project) && !isWslProject(project) && <option value="external">External stores and worksets</option>}
              {!isSshProject(project) && !isWslProject(project) && <option value="custom">Customize OpenSpec</option>}
              <option value="commands">All commands</option>
              <option value="guide">Terminal commands and agent prompts</option>
              <option value="feedback">Draft OpenSpec feedback</option>
            </select>
          </label>
          {report ? (
            <>
              <p>{report[2]}</p>
              <ReportPanel key={report[0]} project={project} report={report[0]} />
            </>
          ) : selected === 'commands' ? <CommandCatalogue program="openspec" place={{ projectPath: project }} /> : selected === 'feedback' ? <OpenSpecFeedback /> : selected === 'custom' ? <CustomizeOpenSpec key={project} project={project} onBusy={setBusy} /> : selected === 'external' ? <StoreControls key={project} project={project} onBusy={setBusy} /> : selected === 'manage' ? <ManageOpenSpec project={project} onBusy={setBusy} /> : <TerminalGuide />}
        </Dialog.Body>
        <Dialog.Footer><Button disabled={busy} onClick={onClose}>Close</Button></Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
