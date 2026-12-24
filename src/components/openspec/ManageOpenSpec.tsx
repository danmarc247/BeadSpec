import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import type { UpdateAnswer, UpdatePlan } from '../../lib/openspec/updatePlan'
import { Button } from '../ui/Button'
import { Notice } from './parts'
import { UpdateQuestions } from './UpdateQuestions'

const ACTIONS = [
  ['update', 'Update instructions', 'Refresh installed agent skills using your current profile. Review the file changes below, including any global settings or skills.'],
  ['schema', 'Create a schema', 'Create a project workflow with proposal, specs, design and tasks. The default workflow stays the same.'],
  ['fork', 'Copy spec-driven', 'Copy the spec-driven workflow and templates into a new project schema for customization.'],
  ['preset', 'Link a local preset', 'Read openspec-presets/presets/NAME.yaml and link it in openspec/config.yaml. Review the full preset first. Its instructions and automatic lifecycle actions may run in your agent, and future edits take effect immediately.'],
] as const

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

const FIELD = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-sm text-(--color-fg)'
/** The plan of an update that would ask something first. */
const asking = (preview: Preview | null) => {
  const plan = preview?.detail as Partial<UpdatePlan> | null | undefined
  return preview?.allowed === false && plan?.asks && !plan.failures?.length ? plan as UpdatePlan : null
}

interface Preview { token: string; command: string; allowed: boolean; detail: unknown }

export function ManageOpenSpec({ project, onBusy }: { project: string; onBusy: (busy: boolean) => void }) {
  const client = useQueryClient()
  const [selected, setSelected] = useState('update')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [questions, setQuestions] = useState<UpdatePlan | null>(null)
  const [answer, setAnswer] = useState<UpdateAnswer | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [operation, label, description] = ACTIONS.find(([id]) => id === selected) ?? ACTIONS[0]
  const named = ['schema', 'fork', 'preset'].includes(operation)
  const value = operation === 'update' ? answer ?? '' : named ? name : ''
  const valid = questions && !answer ? false : !named || NAME.test(name)

  const reset = () => { setError(null); setPreview(null); setResult(null) }
  const run = async () => {
    if (busy || !valid) return
    setBusy(true)
    onBusy(true)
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
        void client.invalidateQueries({ queryKey: ['openspec-setup', project] })
      }
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <label className="block">Action
        <select className={FIELD} disabled={busy} value={operation} onChange={event => { reset(); setSelected(event.target.value); setName(''); setQuestions(null); setAnswer(null) }}>
          {ACTIONS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>
      {named && (
        <label className="block">Name
          <input className={FIELD} value={name} disabled={busy} maxLength={64} autoComplete="off" spellCheck={false} placeholder="team-planning"
            onChange={event => { reset(); setName(event.target.value) }} />
          {!valid && <span className="text-xs">Start with a letter. Use lowercase letters, digits and single hyphens.</span>}
        </label>
      )}
      <p>{description}</p>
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
