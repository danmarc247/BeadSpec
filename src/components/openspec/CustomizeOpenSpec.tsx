import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { Button } from '../ui/Button'
import { Notice } from './parts'

const WORKFLOWS = ['propose', 'explore', 'new', 'continue', 'apply', 'update', 'ff', 'sync', 'archive', 'bulk-archive', 'verify', 'onboard']
const SHELLS = ['bash', 'zsh', 'fish', 'powershell']
const ACTIONS = [
  ['profile', 'Choose global workflows', 'Replace the global workflow selection. Update each project separately to install the new selection. If either command fails, check your profile before retrying.'],
  ['scope', 'Default skill location', 'Set the default for future installations across this computer. Existing skills stay in place.'],
  ['telemetry', 'Anonymous usage statistics', 'Choose whether the CLI may send anonymous usage statistics on this computer.'],
  ['store', 'Default planning store', 'Use this registered store when no other planning folder is selected or found.'],
  ['unset', 'Restore a setting', 'Remove the global override for this setting.'],
  ['fork', 'Copy a workflow', 'Create a new project schema from an installed workflow. Existing schemas stay in place.'],
  ['document', 'Edit a change document', 'Open an existing Markdown file in an active local change. Enter the path within that change, for example tasks.md or specs/search/spec.md. Review the full file before saving.'],
  ['template', 'Edit a Markdown template', 'Open a template from openspec/schemas/SCHEMA/templates/NAME.md. New artifacts will use the saved text.'],
  ['preset', 'Link a remote preset', 'Only use a trusted HTTPS repository. Its latest preset may change defaults and introduce instructions and automatic lifecycle actions.'],
  ['update', 'Update linked presets', 'Fetch the latest commit of this trusted repository. Review the resulting changes before using your coding agent.'],
  ['extract', 'Extract a preset', 'Move the project configuration and default schema into openspec-presets. This can change active plans and remove settings. Commit your work first.'],
  ['cloud', 'Set up Copilot cloud', 'Install GitHub Copilot skills and cloud coding-agent files in this project. Check the generated workflow before pushing.'],
  ['configuration', 'Edit project configuration', 'Edit the existing OpenSpec YAML, including context, language instructions and rules. Review lifecycle actions before saving. Invalid YAML can prevent planning. This editor does not validate the file.'],
  ['completion', 'Install shell completion', 'Install completion for this user. Shell startup files may change. Restart the shell to apply.'],
  ['uninstall', 'Remove shell completion', 'Remove the OpenSpec completion setup for this user’s shell.'],
  ['install', 'Install standalone OpenSpec', 'Download the standalone CLI for this user. It may replace an existing installation. Leave the version empty for the latest release.'],
] as const
type Action = typeof ACTIONS[number][0]
const choices: Partial<Record<Action, string[]>> = {
  scope: ['global', 'project'], unset: ['skillsScope', 'telemetry.enabled', 'defaultStore'], telemetry: ['false', 'true'],
  completion: SHELLS, uninstall: SHELLS,
}
const labels: Partial<Record<Action, string>> = {
  document: 'Markdown path', fork: 'New workflow name', store: 'Store ID', template: 'Template name without .md', preset: 'Preset name',
  extract: 'New preset name', install: 'Version (optional)',
}
const sources: Partial<Record<Action, string>> = {
  document: 'Active change name', fork: 'Source workflow', template: 'Project schema', preset: 'HTTPS repository', update: 'HTTPS repository',
}
const field = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-sm text-(--color-fg)'
interface Preview { token: string; commands: string[]; detail: unknown }
interface Props { project: string; onBusy: (busy: boolean) => void }

export function CustomizeOpenSpec(props: Props) {
  const [action, setAction] = useState<Action>('profile')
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
  const [workflows, setWorkflows] = useState<string[]>([])
  const [template, setTemplate] = useState<{ text: string; original: string } | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const load = (action === 'template' || action === 'configuration' || action === 'document') && !template
  const valid = (!sources[action] || !!source.trim()) && (!(labels[action] || choices[action]) || action === 'install' || !!name.trim())
    && (action !== 'profile' || workflows.length > 0) && (!template || !!template.text.trim())
  const reset = () => { setPreview(null); setResult(''); setError('') }
  const run = async () => {
    if (!valid || busy) return
    const operation = load ? 'read-' + action : preview ? action : 'preview-' + action
    const input = JSON.stringify({ name: name.trim(), source: source.trim(), workflows, ...template, token: preview?.token })
    reset()
    onBusy(true)
    try {
      const output = await unwrap(commands.customizeOpenSpec(project, operation, input))
      if (load) setTemplate(JSON.parse(output))
      else if (!preview) setPreview(JSON.parse(output))
      else {
        setResult(output || 'OpenSpec finished.')
        setTemplate(null)
        void invalidateSpecs(client, project)
        void client.invalidateQueries({ queryKey: ['openspec-report'] })
        void client.invalidateQueries({ queryKey: ['spec-schemas', project] })
      }
    } catch (reason) { setError(String(reason)) }
    finally { onBusy(false) }
  }
  return <div className="@container space-y-3">
    <p>{ACTIONS.find(([id]) => id === action)?.[2]}</p>
    <fieldset disabled={busy} className="space-y-2" onChange={reset}>
      {action === 'profile' && <div className="grid grid-cols-2 gap-2 @sm:grid-cols-3">
        {WORKFLOWS.map(id => <label key={id} className="flex items-center gap-1">
          <input type="checkbox" checked={workflows.includes(id)} onChange={event => setWorkflows(event.target.checked ? [...workflows, id] : workflows.filter(w => w !== id))} />{id}
        </label>)}
      </div>}
      {choices[action] && <label className="block">Setting
        <select className={field} value={name} onChange={event => setName(event.target.value)}>
          <option value="">Choose a value</option>
          {choices[action].map(item => <option value={item} key={item}>{item}</option>)}
        </select>
      </label>}
      {sources[action] && <label className="block">{sources[action]}
        <input className={field} value={source} disabled={!!template} onChange={event => setSource(event.target.value)} />
      </label>}
      {labels[action] && <label className="block">{labels[action]}
        <input className={field} value={name} disabled={!!template} onChange={event => setName(event.target.value)} />
      </label>}
      {template && <label className="block">{action === 'document' ? 'Change Markdown' : action === 'template' ? 'Template Markdown' : 'Project configuration YAML'}
        <textarea className={field + ' font-mono'} rows={10} value={template.text} onChange={event => setTemplate({ ...template, text: event.target.value })} />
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
      {(template || preview) && <Button disabled={busy} onClick={() => { if (!preview) setTemplate(null); reset() }}>Cancel</Button>}
      <Button loading={busy} disabled={!valid} onClick={() => void run()}>{load ? 'Load file' : preview ? 'Confirm customization' : 'Review customization'}</Button>
    </div>
  </div>
}
