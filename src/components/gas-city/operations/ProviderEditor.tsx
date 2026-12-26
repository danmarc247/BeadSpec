import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ProviderSettings } from '../../../bindings'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'
import { selectClass } from '../formulas/useCityFormulas'

function parseEnvironment(text: string) {
  const values = new Map<string, string>()
  for (const line of text.split('\n').filter(Boolean)) {
    const pos = line.indexOf('=')
    const key = line.slice(0, pos)
    if (pos < 1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || values.has(key)) return null
    values.set(key, line.slice(pos + 1))
  }
  return Object.fromEntries(values)
}

const initial = { name: '', command: '', args: '', acp_command: '', acp_args: '', env: '' }
const args = (value: string) => value === '[]' ? [] : value ? value.split('\n') : null

export function ProviderEditor({ provider }: { provider?: string }) {
  const { city } = useCity()
  const viewOnly = useViewOnlyProps(city.path)
  const id = useId()
  const client = useQueryClient()
  const [stage, show] = useState<'closed' | 'edit' | 'review'>('closed')
  const [draft, setDraft] = useState(initial)
  const name = provider ?? draft.name.trim()
  const env = parseEnvironment(draft.env)
  const save = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: (settings: ProviderSettings) => unwrap(commands.configureCityProvider(city.path, name, !provider, settings)),
    onSuccess: () => {
      show('closed')
      setDraft(initial)
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
    },
  })
  if (stage === 'closed') return <div>
    <Button size="sm" onClick={() => { save.reset(); show('edit') }} {...viewOnly}>{provider ? 'Edit launch settings…' : 'New custom provider…'}</Button>
    {save.isSuccess && <p role="status">Launch settings saved.</p>}
  </div>
  const settings = { command: draft.command.trim(), acp_command: draft.acp_command.trim(), args: args(draft.args), acp_args: args(draft.acp_args), env: env ?? {} }
  const changed = settings.command || settings.acp_command || settings.args || settings.acp_args || draft.env
  const field = (key: keyof typeof initial, label: string, multi = false) => {
    const Input = multi ? 'textarea' : 'input'
    return <label htmlFor={id + key} className="grid gap-1">{label}
      <Input id={id + key} className={multi ? 'min-h-16 rounded border border-(--color-border-control) bg-(--color-bg) p-2' : selectClass}
        autoComplete="off" spellCheck={false} value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
    </label>
  }
  return <div className="space-y-2 rounded-md border border-(--color-border) p-3 text-sm">
    <p className="break-all font-medium">{provider ?? 'New provider'} · {city.name}</p>
    {stage === 'edit' ? <>
      {!provider && field('name', 'Provider name')}
      {field('command', 'Executable')}
      <p>Enter one argument per line. Use [] to clear an argument list. Blank fields leave settings unchanged.</p>
      {field('args', 'Arguments', true)}
      {field('acp_command', 'ACP executable')}
      {field('acp_args', 'ACP arguments', true)}
      <p>Changes merge into the saved environment. Leave secrets out of these fields.</p>
      {field('env', 'Environment (one NAME=value per line)', true)}
      {!env && <p role="alert">Use a unique variable name followed by = on each line.</p>}
      <Button size="sm" disabled={!env || !name || !changed || (!provider && !settings.command)} onClick={() => show('review')}>Review launch settings</Button>
    </> : <>
      <p>Gas City can run these commands automatically for agents using {name}. Only save commands you trust.</p>
      <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify({ ...settings, env: Object.keys(settings.env) }, null, 2)}</pre>
      {save.isError && <p role="alert">{String(save.error)}</p>}
      <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate(settings)}>Confirm launch settings</Button>
      <Button size="sm" disabled={save.isPending} onClick={() => show('edit')}>Edit</Button>
    </>}
    <Button size="sm" disabled={save.isPending} onClick={() => { setDraft(initial); show('closed') }}>Cancel</Button>
  </div>
}
