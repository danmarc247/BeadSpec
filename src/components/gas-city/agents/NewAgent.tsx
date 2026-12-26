import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { useTextDraft } from '../../../stores/textDrafts'
import { TextBox } from '../../needs-you/TextBox'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { useToast } from '../../../stores/toasts'
import { useCityControls } from '../control/controls'
import { selectClass } from '../formulas/useCityFormulas'
import { costs, providerOf } from '../providers/providerText'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY, useProviders } from '../useGasCity'

export function NewAgent() {
  const { canChange } = useCityControls()
  const [isOpen, setOpen] = useState(false)
  if (!canChange) return null
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Create an agent…</Button>
      {isOpen && <NewAgentDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function NewAgentDialog({ onClose }: { onClose: () => void }) {
  const { city } = useCity()
  const client = useQueryClient()
  const { toast } = useToast()
  const id = useId()
  const list = useProviders()
  const providers = list.data?.providers ?? []
  const [name, setName] = useState('')
  const [provider, setProvider] = useState('')
  const [prompt, setPrompt] = useTextDraft(`new-agent\n${city.path}`)
  const [paused, setPaused] = useState(false)
  const create = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: () => unwrap(commands.createCityAgent(city.path, { name: name.trim(), provider, prompt: prompt.trim(), paused })),
    onSettled: () => void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] }),
    onSuccess: () => {
      setPrompt('')
      toast(`${name.trim()} was added${paused ? ' and is paused' : ''}.`)
      onClose()
    },
  })
  const isBusy = create.isPending
  const save = () => { if (name.trim() && !isBusy) create.mutate() }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isBusy) onClose() }}>
      <Dialog.Content aria-describedby={undefined} data-tour="gas-city-new-agent">
        <Dialog.Header>Create an agent</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); save() }}>
            <p className="text-(--color-fg-muted)">An agent is a worker with a name and instructions. It belongs to the whole city.</p>
            <Field id={`${id}-name`} label="Name" helper="Letters, digits, - and _">
              <TextInput id={`${id}-name`} value={name} disabled={isBusy} maxLength={64} autoComplete="off" spellCheck={false} onChange={event => setName(event.target.value)} />
            </Field>
            <Field id={`${id}-provider`} label="Provider" helper="The coding tool that does the work" error={list.isError ? errorMessage(list.error) : undefined}>
              <select id={`${id}-provider`} className={selectClass} value={provider} disabled={isBusy} onChange={event => setProvider(event.target.value)}>
                <option value="">The default of the city</option>
                {providers.map(other => <option key={other.name} value={other.name}>{other.display_name}</option>)}
              </select>
            </Field>
            <TextBox label="Instructions (optional)" value={prompt} readOnly={isBusy} rows={6} onChange={setPrompt} onSend={save} sends="create the agent" />
            <p className="text-xs text-(--color-fg-muted)">Say what the agent is for, how it works and when it is done. Without a text, Gas City uses its own. The text is saved in <code>agents/{name.trim() || 'name'}/prompt.template.md</code> of the city.</p>
            <label htmlFor={`${id}-paused`} className="flex items-start gap-2">
              <input id={`${id}-paused`} type="checkbox" checked={paused} disabled={isBusy} onChange={event => setPaused(event.target.checked)} className="mt-0.5 h-4 w-4 accent-(--color-accent)" />
              <span>Start paused<span className="block text-xs text-(--color-fg-muted)">It takes no work until you resume it. You can read its finished instructions first.</span></span>
            </label>
            {!paused && <Notice tone="warning">The agent can take waiting work as soon as it is added. {costs(providerOf(providers, provider)?.display_name)}</Notice>}
            {create.isError && <Notice tone="danger" role="alert">{errorMessage(create.error)}</Notice>}
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button disabled={isBusy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary" disabled={!name.trim()} loading={isBusy}>Create agent</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
