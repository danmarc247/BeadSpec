import { useId, useState } from 'react'
import type { CityChat } from '../../../bindings'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { useCity } from '../shared/cityContext'
import { useKeepChat } from './useChat'

const BOT = /^xoxb-[A-Za-z0-9.-]{8,}$/
const APP = /^xapp-[A-Za-z0-9.-]{8,}$/
const WORKSPACE = /^T[A-Z0-9]{5,31}$/

type Errors = Partial<Record<'bot' | 'app' | 'workspace', string>>

/**
 * The state of the fields. The tokens stay in this component until they are stored, and are then
 * forgotten: no store, no query and no address of the page ever has them.
 */
export function useSlackValues(chat: CityChat) {
  const { city } = useCity()
  const keep = useKeepChat()
  const { values } = chat.slack
  const [bot, setBot] = useState('')
  const [app, setApp] = useState('')
  const [workspace, setWorkspace] = useState(values.workspace ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function check(): Errors {
    const found: Errors = {}
    const wrong = (text: string, stored: boolean, form: RegExp) => text.trim() === '' ? !stored : !form.test(text.trim())
    if (wrong(bot, values.bot_token, BOT)) found.bot = 'A bot token starts with xoxb-.'
    if (wrong(app, values.app_token, APP)) found.app = 'An app-level token starts with xapp-.'
    if (wrong(workspace, false, WORKSPACE)) found.workspace = 'A workspace ID starts with T and has only capital letters and digits.'
    return found
  }

  /** Whether everything is stored now. */
  async function save(): Promise<boolean> {
    const found = check()
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return false
    if (!bot.trim() && !app.trim() && workspace.trim() === values.workspace) return true
    setSaving(true)
    try {
      keep(await unwrap(commands.saveSlackValues(city.path, bot.trim(), app.trim(), workspace.trim())))
      setBot('')
      setApp('')
      return true
    } catch (error) {
      setFailure(errorMessage(error))
      return false
    } finally {
      setSaving(false)
    }
  }

  return { bot, setBot, app, setApp, workspace, setWorkspace, errors, failure, saving, save }
}

export function SlackValuesForm({ chat, form }: { chat: CityChat; form: ReturnType<typeof useSlackValues> }) {
  const id = useId()
  const { city } = useCity()
  const viewOnly = useViewOnlyProps(city.path)
  const keep = useKeepChat()
  const [problem, setProblem] = useState<string | null>(null)
  const { values } = chat.slack
  const kept = 'Stored. Leave empty to keep it.'
  const describe = (name: keyof Errors) => `${id}-${name}-${form.errors[name] ? 'error' : 'helper'}`

  async function forget() {
    setProblem(null)
    try {
      keep(await unwrap(commands.deleteSlackValues(city.path)))
    } catch (error) {
      setProblem(errorMessage(error))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Field id={`${id}-bot`} label="Bot token" error={form.errors.bot} helper="In the Slack app under OAuth & Permissions, after the app was installed. It starts with xoxb-.">
        <TextInput
          id={`${id}-bot`} aria-describedby={describe('bot')} invalid={!!form.errors.bot} type="password" autoComplete="off" spellCheck={false}
          placeholder={values.bot_token ? kept : undefined} value={form.bot} onChange={event => form.setBot(event.target.value)}
        />
      </Field>
      <Field id={`${id}-app`} label="App-level token" error={form.errors.app} helper="In the Slack app under Basic Information, App-Level Tokens. It starts with xapp-.">
        <TextInput
          id={`${id}-app`} aria-describedby={describe('app')} invalid={!!form.errors.app} type="password" autoComplete="off" spellCheck={false}
          placeholder={values.app_token ? kept : undefined} value={form.app} onChange={event => form.setApp(event.target.value)}
        />
      </Field>
      <Field id={`${id}-workspace`} label="Workspace ID" error={form.errors.workspace} helper="Open Slack in a browser. The ID is the part of the address after /client/ and starts with T.">
        <TextInput
          id={`${id}-workspace`} aria-describedby={describe('workspace')} invalid={!!form.errors.workspace} autoComplete="off" spellCheck={false}
          placeholder="T0123456789" value={form.workspace} onChange={event => form.setWorkspace(event.target.value)}
        />
      </Field>
      {(form.failure ?? problem) && <p role="alert" className="text-sm text-(--color-danger-fg)">{form.failure ?? problem}</p>}
      <div className="flex flex-col gap-2 rounded-lg bg-(--color-surface) p-4 text-sm text-(--color-fg-muted)">
        <p>
          Stored in <code className="font-mono text-xs text-(--color-fg) [overflow-wrap:anywhere]">{values.file}</code> ({chat.environment_label}),
          readable only for your user. BeadSpec+ does not show the tokens again.
        </p>
        {!values.private && <p className="text-(--color-warning-fg)">Other users of this computer can read the file at the moment. Saving corrects that.</p>}
        {(values.bot_token || values.app_token) && (
          <Button size="sm" className="self-start" onClick={() => void forget()} {...viewOnly}>Delete the stored tokens</Button>
        )}
      </div>
    </div>
  )
}
