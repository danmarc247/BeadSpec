import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { Button } from '../ui/Button'
import { Notice } from './parts'

const actions = [
  ['browse', 'Browse a registered store', 'Read changes and specs without changing the project’s planning folder.'],
  ['setup', 'Create a store', 'Choose a parent folder. OpenSpec creates and registers a new subfolder with the store name, without initializing Git.'],
  ['bind', 'Bind a dedicated checkout', 'Choose a separate checkout of the store declared with checkout: dedicated in this project’s openspec/config.yaml. The shared checkout cannot be bound.'],
  ['unbind', 'Unbind this checkout', 'Remove this project’s local checkout binding. Its files stay in place.'],
  ['workset', 'Group local folders', 'Save the current project as the primary folder together with up to 32 other local folders.'],
  ['open', 'Open a workset', 'Open the saved folders in an installed editor. Only open projects you trust.'],
] as const
const field = 'block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-sm text-(--color-fg)'
interface Report {
  stores?: { id: string; root: string }[]
  worksets?: { name: string }[]
  changes?: { name: string }[]
  specs?: { id: string }[]
  status?: { severity: string; message: string }[]
}

function useReport(project: string, report: string) {
  return useQuery({
    queryKey: ['openspec-report', project, report], enabled: !!report,
    queryFn: async () => {
      const data: Report = JSON.parse(await unwrap(commands.inspectOpenSpec(project, report)))
      const problem = Array.isArray(data.status) && data.status.find(row => row.severity === 'error')
      if (problem) throw new Error(problem.message)
      return data
    },
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  })
}

function Data({ value }: { value: unknown }) {
  return <pre className="max-h-72 overflow-auto whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
}

function Browse({ project, store }: { project: string; store: string }) {
  const [kind, setKind] = useState('change')
  const [item, setItem] = useState('')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(25)
  const report = `store:${store}:${kind}`
  const list = useReport(project, report)
  const detail = useReport(project, item ? `${report}:${item}` : '')
  const names = kind === 'change' ? list.data?.changes?.map(row => row.name) : list.data?.specs?.map(row => row.id)
  const matches = names?.filter(name => name.toLowerCase().includes(search.trim().toLowerCase())) ?? []
  return <>
    <select aria-label="Store content" className={field} value={kind} onChange={event => {
      setKind(event.target.value); setItem(''); setSearch(''); setLimit(25)
    }}>
      <option value="change">Changes</option><option value="spec">Specs</option>
    </select>
    <input className={field} aria-label="Search store" placeholder="Search by name" value={search}
      onChange={event => { setSearch(event.target.value); setLimit(25); setItem('') }} />
    {list.isPending ? <p>Loading…</p> : list.error ? <Notice role="alert" tone="danger">{String(list.error)}</Notice>
      : !matches.length ? <p>No matching items.</p> : <ul className="max-h-44 overflow-y-auto">
        {matches.slice(0, limit).map(name => <li key={name}>
          <Button size="sm" variant={item === name ? 'primary' : 'ghost'} onClick={() => setItem(name)}>{name}</Button>
        </li>)}
      </ul>}
    {matches.length > limit && <Button size="sm" onClick={() => setLimit(limit + 25)}>Show more</Button>}
    {item && <div className="space-y-2">
      <strong>{item}</strong>
      {detail.isPending ? <p>Loading…</p> : detail.error ? <Notice role="alert" tone="danger">{String(detail.error)}</Notice> : <Data value={detail.data} />}
    </div>}
  </>
}

interface Preview { token: string; command: string; detail: unknown }
interface Props { project: string; onBusy: (busy: boolean) => void }

export function StoreControls({ project, onBusy }: Props) {
  const [selected, setSelected] = useState('browse')
  const [name, setName] = useState('')
  const [editor, setEditor] = useState('code')
  const [folders, setFolders] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const client = useQueryClient()
  const [action, label, description] = actions.find(([id]) => id === selected) ?? actions[0]
  const registry = useReport(project, action === 'browse' ? 'store list' : action === 'open' ? 'workset list' : '')
  const choices = action === 'browse' ? registry.data?.stores?.map(row => [row.id, row.root]) : registry.data?.worksets?.map(row => [row.name, ''])
  const pick = action === 'setup' || action === 'bind' || action === 'workset'
  const named = action === 'setup' || action === 'workset'
  const valid = (!named || /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) && (!pick || folders.length > 0) &&
    (action !== 'open' || choices?.some(([id]) => id === name))
  const reset = () => { setPreview(null); setError(null); setResult(null) }
  const run = async (chooseFolder = false) => {
    if (busy) return
    setBusy(true)
    onBusy(true)
    reset()
    try {
      if (chooseFolder) {
        const path = await unwrap(commands.pickFolder(project))
        if (path && !folders.includes(path)) setFolders([...folders, path])
        return
      }
      const value = JSON.stringify({ name, folders, editor })
      if (!preview) {
        setPreview(JSON.parse(await unwrap(commands.manageOpenSpec(project, 'preview-external-' + action, value))))
      } else {
        const output = await unwrap(commands.manageOpenSpec(project, 'external-' + action, value + '#' + preview.token))
        setResult(output)
        setFolders([])
        setName('')
        for (const key of ['openspec-report', 'openspec-registrations']) void client.invalidateQueries({ queryKey: [key] })
      }
    } catch (reason) { setError(String(reason)) }
    finally { setBusy(false); onBusy(false) }
  }

  return <fieldset disabled={busy} className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
    <select aria-label="Store action" className={field} value={action} onChange={event => {
      reset(); setSelected(event.target.value); setName(''); setFolders([])
    }}>
      {actions.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select>
    <p>{description}</p>
    {(action === 'browse' || action === 'open') && <>
      {registry.error && <Notice role="alert" tone="danger">{String(registry.error)}</Notice>}
      <select aria-label="Registration" className={field} value={name} onChange={event => { reset(); setName(event.target.value) }}>
        <option value="">{registry.isPending ? 'Loading…' : choices?.length ? 'Choose a registration' : 'No registrations'}</option>
        {choices?.map(([id, path]) => <option key={id} value={id}>{id} {path}</option>)}
      </select>
    </>}
    {action === 'browse' && name && <Browse key={name} project={project} store={name} />}
    {action === 'open' && <select aria-label="Editor" className={field} value={editor} onChange={event => { reset(); setEditor(event.target.value) }}>
      <option value="code">VS Code</option><option value="cursor">Cursor</option>
    </select>}
    {named && <label className="block">Name
      <input className={field} maxLength={64} value={name} onChange={event => { reset(); setName(event.target.value) }} />
      <span className="text-xs">Start with a letter. Use lowercase letters, digits and single hyphens.</span>
    </label>}
    {folders.map(path => <div key={path}>{path} <Button size="sm" aria-label={'Remove ' + path}
      onClick={() => { reset(); setFolders(folders.filter(folder => folder !== path)) }}>Remove</Button></div>)}
    {pick && folders.length < (action === 'workset' ? 32 : 1) && <Button onClick={() => void run(true)}>Choose folder…</Button>}
    {preview && <Notice tone="warning"><Data value={preview.command} /><Data value={preview.detail} /></Notice>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    {result !== null && <Notice role="status" tone="success">OpenSpec finished.<Data value={result} /></Notice>}
    {action !== 'browse' && <div className="flex flex-wrap gap-2">
      {preview && <Button onClick={reset}>Cancel</Button>}
      <Button disabled={!valid || busy} onClick={() => void run()}>{preview ? 'Confirm · ' + label : 'Review action'}</Button>
    </div>}
  </fieldset>
}
