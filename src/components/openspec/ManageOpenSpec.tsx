import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import toolIds from '../../lib/openspec/toolIds.json'
import type { UpdateAnswer, UpdatePlan } from '../../lib/openspec/updatePlan'
import { Button } from '../ui/Button'
import { Notice } from './parts'
import { UpdateQuestions } from './UpdateQuestions'

const ACTIONS = [
  ['init', 'Set up project tools', 'Create the OpenSpec folder if missing and install the chosen tools’ skills in this project. Existing agent instructions may change.'],
  ['update', 'Update instructions', 'Refresh installed agent skills using your current profile. Review the file changes below, including any global settings or skills.'],
  ['schema', 'Create a schema', 'Create a project workflow with proposal, specs, design and tasks. The default workflow stays the same.'],
  ['fork', 'Copy spec-driven', 'Copy the spec-driven workflow and templates into a new project schema for customization.'],
  ['preset', 'Link a local preset', 'Read openspec-presets/presets/NAME.yaml and link it in openspec/config.yaml. Review the full preset first. Its instructions and automatic lifecycle actions may run in your agent, and future edits take effect immediately.'],
  ['register', 'Register this project as a store', 'Register this folder for shared planning. OpenSpec may create .openspec-store/store.yaml here. No Git commit is made.'],
  ['unregister', 'Forget a store', 'Remove this registration from your computer. The folder and its files stay on disk. Projects that use this store may need to register it again.'],
  ['workset', 'Create a workset', 'Save this project and the selected store folders together on this computer. This project is the primary folder.'],
  ['export', 'Export a VS Code workspace', 'Save the current OpenSpec folders as NAME.code-workspace inside this project. Existing files are left untouched.'],
  ['forget', 'Forget a workset', 'Remove the saved group from this computer. Its member folders stay on disk.'],
  ['core', 'Restore the core profile', 'Replace your global workflow selection with the six standard workflows across this computer. Update each project separately to apply the new selection.'],
] as const

const TOOL_LABELS: Record<string, string> = {
  codex: 'Codex', claude: 'Claude Code', 'github-copilot': 'GitHub Copilot', opencode: 'OpenCode', windsurf: 'Windsurf (now Devin)',
}
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

async function registrations(project: string, worksets: boolean) {
  const report = worksets ? 'workset list' : 'store list'
  const data = JSON.parse(await unwrap(commands.inspectOpenSpec(project, report))) as {
    stores?: { id: string; root: string }[]; worksets?: { name: string }[]
  }
  return worksets ? (data.worksets ?? []).map(row => ({ id: row.name, root: '' })) : data.stores ?? []
}

const FIELD = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-sm text-(--color-fg)'
/** The plan of an update that would ask something first. */
const asking = (preview: Preview | null) => {
  const plan = preview?.detail as Partial<UpdatePlan> | null | undefined
  return preview?.allowed === false && plan?.asks && !plan.failures?.length ? plan as UpdatePlan : null
}

interface Preview { token: string; command: string; allowed: boolean; detail: unknown }

export function ManageOpenSpec({ project, setup = false, onSetup, onBusy }: {
  project: string; setup?: boolean; onSetup?: () => void; onBusy?: (busy: boolean) => void
}) {
  const client = useQueryClient()
  const [selected, setSelected] = useState('init')
  const [name, setName] = useState('')
  const [tool, setTool] = useState('none')
  const [members, setMembers] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [questions, setQuestions] = useState<UpdatePlan | null>(null)
  const [answer, setAnswer] = useState<UpdateAnswer | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [operation, label, description] = ACTIONS.find(([id]) => id === selected) ?? ACTIONS[0]
  const named = ['schema', 'fork', 'export', 'workset', 'preset', 'register'].includes(operation)
  const forget = operation === 'forget' || operation === 'unregister'
  const registry = useQuery({
    queryKey: ['openspec-registrations', project, operation],
    queryFn: () => registrations(project, operation === 'forget'),
    enabled: forget || operation === 'workset', gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })
  const choices = registry.data?.filter(item => NAME.test(item.id) && item.id.length <= 64)
  const value = operation === 'init' ? tool : operation === 'export' ? `${name}.code-workspace` : operation === 'workset' ? [name, ...members].join(',') : operation === 'update' ? answer ?? '' : named || forget ? name : ''
  const valid = questions && !answer ? false : forget ? !!choices?.some(item => item.id === name) : !named || NAME.test(name)
  const picked = tool === 'none' || tool === 'all' ? [] : tool.split(',')

  const reset = () => { setError(null); setPreview(null); setResult(null) }
  const run = async () => {
    if (busy || !valid) return
    setBusy(true)
    onBusy?.(true)
    reset()
    try {
      if (!preview) {
        const raw = await unwrap(commands.manageOpenSpec(project, `preview-${operation}`, value))
        const next = JSON.parse(raw) as Preview
        const asked = operation === 'update' && !answer ? asking(next) : null
        if (asked) setQuestions(asked)
        else setPreview(next)
      } else {
        const output = await unwrap(commands.manageOpenSpec(project, operation, `${value}#${preview.token}`))
        setResult(output)
        setQuestions(null)
        setAnswer(null)
        void invalidateSpecs(client, project)
        void client.invalidateQueries({ queryKey: ['spec-schemas', project] })
        void client.invalidateQueries({ queryKey: ['openspec-registrations', project] })
        if (forget) setName('')
        if (operation === 'init') onSetup?.()
      }
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
      onBusy?.(false)
    }
  }

  return (
    <div className="space-y-3">
      {!setup && (
        <label className="block">Action
          <select className={FIELD} disabled={busy} value={operation} onChange={event => { reset(); setSelected(event.target.value); setName(''); setMembers([]); setQuestions(null); setAnswer(null) }}>
            {ACTIONS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
      )}
      {operation === 'init' && (
        <div className="space-y-2">
          <label className="block">Coding tools
            <select className={FIELD} disabled={busy} value={picked.length ? '' : tool} onChange={event => {
              reset()
              const next = event.target.value
              setTool(next === 'all' || next === 'none' ? next : [...picked, next].join(','))
            }}>
              {picked.length > 0 && <option value="" disabled>Add another tool</option>}
              <option value="none">Project structure only</option>
              <option value="all">All supported tools</option>
              {toolIds.filter(id => !picked.includes(id)).map(id => <option key={id} value={id}>{TOOL_LABELS[id] ?? id}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-1">
            {picked.map(id => (
              <Button key={id} size="sm" disabled={busy} aria-label={`Remove ${id}`} onClick={() => {
                reset()
                setTool(picked.filter(value => value !== id).join(',') || 'none')
              }}>{TOOL_LABELS[id] ?? id} ×</Button>
            ))}
          </div>
          {(tool === 'all' || picked.includes('github-copilot')) && <p>Copilot cloud setup is skipped.</p>}
        </div>
      )}
      {(forget || operation === 'workset') && registry.error && <Notice role="alert" tone="danger">{String(registry.error)}</Notice>}
      {forget && (
        <label className="block">Registration
          <select className={FIELD} disabled={busy || !choices?.length} value={name} onChange={event => { reset(); setName(event.target.value) }}>
            <option value="">{registry.isPending ? 'Reading registrations…' : choices?.length ? 'Choose a registration' : 'No eligible registrations'}</option>
            {choices?.map(row => <option key={row.id} value={row.id}>{row.id} {row.root}</option>)}
          </select>
        </label>
      )}
      {operation === 'workset' && (
        <fieldset className="max-h-44 space-y-1 overflow-y-auto">
          <legend className="mb-1">Additional folders from registered stores</legend>
          {registry.isPending && <p>Reading stores…</p>}
          {choices?.filter(row => row.root !== project).map(row => (
            <label key={row.id} className="flex items-start gap-2 text-xs [overflow-wrap:anywhere]">
              <input type="checkbox" className="accent-(--color-accent)" checked={members.includes(row.id)} disabled={busy || (members.length >= 32 && !members.includes(row.id))}
                onChange={event => { reset(); setMembers(event.target.checked ? [...members, row.id] : members.filter(id => id !== row.id)) }} />
              {row.id} · {row.root}
            </label>
          ))}
          {!registry.isPending && !choices?.some(row => row.root !== project) && <p className="text-xs">Register another project as a store to include it here.</p>}
        </fieldset>
      )}
      {named && (
        <label className="block">Name
          <input className={FIELD} value={name} disabled={busy} maxLength={64} autoComplete="off" spellCheck={false} placeholder="team-planning"
            onChange={event => { reset(); setName(event.target.value) }} />
          {!valid && <span className="text-xs">Start with a letter. Use lowercase letters, digits and single hyphens.</span>}
        </label>
      )}
      <p>{operation === 'init' && tool === 'none' ? 'Create the OpenSpec folder and project settings without installing agent skills.' : description}</p>
      {questions && <UpdateQuestions project={project} plan={questions} answer={answer} disabled={busy} onAnswer={next => { reset(); setAnswer(next) }} />}
      {preview && (
        <Notice tone="warning">
          <p>Review the command in <code>{project}</code>.</p>
          <code className="block py-2 select-text">{preview.command}</code>
          {preview.detail != null && <pre className="max-h-60 overflow-auto whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{typeof preview.detail === 'string' ? preview.detail : JSON.stringify(preview.detail, null, 2)}</pre>}
          {!preview.allowed && <p>OpenSpec reported a problem. Read the details, then try again.</p>}
        </Notice>
      )}
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {result !== null && <Notice role="status" tone="success">OpenSpec finished.<pre className="mt-1 whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{result}</pre></Notice>}
      <div className="flex flex-wrap gap-2">
        {preview && <Button onClick={reset}>Cancel</Button>}
        <Button loading={busy} disabled={!valid || preview?.allowed === false} variant={preview ? 'primary' : 'secondary'} onClick={() => void run()}>
          {preview ? `Confirm · ${label}` : 'Review action'}
        </Button>
      </div>
    </div>
  )
}
