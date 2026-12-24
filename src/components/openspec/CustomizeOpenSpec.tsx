import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { Button } from '../ui/Button'
import { Notice } from './parts'
import { invalidatePlanning } from './planning/saving'

const ACTIONS = [
  ['preset', 'Link a remote preset', 'Only use a trusted HTTPS repository. Its latest preset may change defaults and introduce instructions and automatic lifecycle actions.'],
  ['update', 'Update linked presets', 'Fetch the latest commit of this trusted repository. Review the resulting changes before using your coding agent.'],
  ['extract', 'Extract a preset', 'Move the project configuration and default schema into openspec-presets. This can change active plans and remove settings. Commit your work first.'],
] as const
type Action = typeof ACTIONS[number][0]
const labels: Partial<Record<Action, string>> = {
  preset: 'Preset name', extract: 'New preset name',
}
const sources: Partial<Record<Action, string>> = {
  preset: 'HTTPS repository', update: 'HTTPS repository',
}
const field = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-sm text-(--color-fg)'
interface Preview { token: string; commands: string[]; detail: unknown }
interface Props { project: string; onBusy: (busy: boolean) => void }

export function CustomizeOpenSpec(props: Props) {
  const [action, setAction] = useState<Action>('preset')
  const [busy, setBusy] = useState(false)
  return <>
    <label className="block">Customization
      <select className={field} value={action} disabled={busy} onChange={event => setAction(event.target.value as Action)}>
        {ACTIONS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select>
    </label>
    <ActionForm key={action} project={props.project} action={action} busy={busy} onBusy={value => { setBusy(value); props.onBusy(value) }} />
  </>
}

function ActionForm({ action, project, busy, onBusy }: Props & { action: Action; busy: boolean }) {
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const valid = (!sources[action] || !!source.trim()) && (!labels[action] || !!name.trim())
  const reset = () => { setPreview(null); setResult(''); setError('') }
  const run = async () => {
    if (!valid || busy) return
    const operation = preview ? action : 'preview-' + action
    const input = JSON.stringify({ name: name.trim(), source: source.trim(), token: preview?.token })
    reset()
    onBusy(true)
    try {
      const output = await unwrap(commands.customizeOpenSpec(project, operation, input))
      if (!preview) setPreview(JSON.parse(output))
      else {
        setResult(output || 'OpenSpec finished.')
        void invalidatePlanning(client, project)
      }
    } catch (reason) { setError(String(reason)) }
    finally { onBusy(false) }
  }
  return <div className="@container space-y-3">
    <p>{ACTIONS.find(([id]) => id === action)?.[2]}</p>
    <fieldset disabled={busy} className="space-y-2" onChange={reset}>
      {sources[action] && <label className="block">{sources[action]}
        <input className={field} value={source} onChange={event => setSource(event.target.value)} />
      </label>}
      {labels[action] && <label className="block">{labels[action]}
        <input className={field} value={name} onChange={event => setName(event.target.value)} />
      </label>}
    </fieldset>
    {preview && <Notice tone="warning">
      <p>Review the changes for {project}.</p>
      {preview.commands.map(command => <code key={command} className="block select-text [overflow-wrap:anywhere]">{command}</code>)}
      {preview.detail != null && <pre className="max-h-60 overflow-auto whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{JSON.stringify(preview.detail, null, 2)}</pre>}
    </Notice>}
    {error && <Notice tone="danger" role="alert">{error}</Notice>}
    {result && <Notice tone="success" role="status"><pre className="max-h-60 overflow-auto whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{result}</pre></Notice>}
    <div className="flex flex-wrap gap-2">
      {preview && <Button disabled={busy} onClick={reset}>Cancel</Button>}
      <Button loading={busy} disabled={!valid} onClick={() => void run()}>{preview ? 'Confirm customization' : 'Review customization'}</Button>
    </div>
  </div>
}
