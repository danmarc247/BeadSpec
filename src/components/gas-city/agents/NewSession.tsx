import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { AgentRow, SessionSource } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { TextBox } from '../../needs-you/TextBox'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { useCityControls } from '../control/controls'
import { selectClass } from '../formulas/useCityFormulas'
import { StartSettings } from '../providers/StartSettings'
import { costs, providerOf } from '../providers/providerText'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY, useAgents, useProviders } from '../useGasCity'

/** `of`: the agent to start. Without it, the form asks. */
export function NewSession({ of }: { of?: AgentRow }) {
  const { canChange } = useCityControls()
  const [isOpen, setOpen] = useState(false)
  if (!canChange) return null
  return (
    <>
      <Button size="sm" leadingIcon={<Icon name="SquareTerminal" size="sm" />} onClick={() => setOpen(true)}>Start a session…</Button>
      {isOpen && <NewSessionDialog of={of} onClose={() => setOpen(false)} />}
    </>
  )
}

const setupName = (agent: AgentRow) => agent.pool ?? agent.name

function NewSessionDialog({ of, onClose }: { of?: AgentRow; onClose: () => void }) {
  const { city } = useCity()
  const { openSession } = useCityControls()
  const client = useQueryClient()
  const id = useId()
  const agents = [...new Map(useAgents().data?.agents.filter(agent => !agent.housekeeping).map(agent => [setupName(agent), agent])).values()]
  const list = useProviders()
  const providers = list.data?.providers ?? []
  const [who, setWho] = useState(of ? `agent ${setupName(of)}` : '')
  const [alias, setAlias] = useState('')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [options, setOptions] = useState<Record<string, string>>({})
  const space = who.indexOf(' ')
  const source = who.slice(0, space) as SessionSource
  const name = who.slice(space + 1)
  const agent = source === 'agent' ? of ?? agents.find(other => setupName(other) === name) : undefined
  const provider = source === 'agent' ? providerOf(providers, agent?.provider ?? null) : providerOf(providers, name)
  const start = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: () => unwrap(commands.startCitySession(city.path, { source, name, alias: alias.trim(), title: title.trim(), message: message.trim(), options })),
    onSettled: () => void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] }),
    onSuccess: session => {
      if (!session) return
      onClose()
      openSession(session)
    },
  })
  const isBusy = start.isPending
  const isAccepted = start.isSuccess && start.data === null
  const begin = () => { if (who && !isBusy) start.mutate() }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isBusy) onClose() }}>
      <Dialog.Content aria-describedby={undefined} data-tour="gas-city-new-session">
        <Dialog.Header>{of ? `Start a session of ${setupName(of)}` : 'Start a session'}</Dialog.Header>
        <Dialog.Body>
          {isAccepted
            ? <p role="status">Gas City has accepted the request and is still starting the session. It appears under Agents when it is ready.</p>
            : (
              <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); begin() }}>
                <p className="text-(--color-fg-muted)">A session is one conversation with an agent in its own terminal. It also runs while BeadSpec+ is closed. Put it to sleep or end it when you no longer need it.</p>
                {!of && (
                  <Field id={`${id}-who`} label="Who works" helper="An agent has its own instructions. A provider alone starts without them.">
                    <select id={`${id}-who`} className={selectClass} value={who} disabled={isBusy} onChange={event => { setWho(event.target.value); setOptions({}) }}>
                      <option value="" disabled>Choose an agent or a provider</option>
                      {agents.length > 0 && <optgroup label="Agents">{agents.map(other => <option key={setupName(other)} value={`agent ${setupName(other)}`}>{setupName(other)}</option>)}</optgroup>}
                      {providers.length > 0 && <optgroup label="Providers">{providers.map(other => <option key={other.name} value={`provider ${other.name}`}>{other.display_name}</option>)}</optgroup>}
                    </select>
                  </Field>
                )}
                <TextBox label="First message (optional)" value={message} readOnly={isBusy} rows={3} onChange={setMessage} onSend={begin} sends="start the session" />
                <Field id={`${id}-title`} label="Title (optional)" helper="Shown in the lists">
                  <TextInput id={`${id}-title`} value={title} disabled={isBusy} maxLength={200} onChange={event => setTitle(event.target.value)} />
                </Field>
                <details>
                  <summary className="cursor-pointer text-(--color-fg-muted)">More options</summary>
                  <div className="@container mt-3 space-y-4">
                    <Field id={`${id}-alias`} label="Short name" helper="Letters, digits, - and _. Commands and mail can use it instead of the session ID. Two sessions cannot have the same one.">
                      <TextInput id={`${id}-alias`} value={alias} disabled={isBusy} maxLength={64} autoComplete="off" spellCheck={false} onChange={event => setAlias(event.target.value)} />
                    </Field>
                    {provider && provider.options.length > 0 && <StartSettings options={provider.options} values={options} onChange={setOptions} />}
                    {list.isError && <p className="text-xs text-(--color-fg-muted)">Model and permissions cannot be changed here: {errorMessage(list.error)}</p>}
                  </div>
                </details>
                <Notice tone="warning">{costs(provider?.display_name ?? agent?.provider)}</Notice>
                {start.isError && <Notice tone="danger" role="alert">{errorMessage(start.error)}</Notice>}
              </form>
            )}
        </Dialog.Body>
        <Dialog.Footer>
          {isAccepted
            ? <Button variant="primary" onClick={onClose}>Close</Button>
            : (
              <>
                <Button disabled={isBusy} onClick={onClose}>Cancel</Button>
                <Button type="submit" form={id} variant="primary" disabled={!who} loading={isBusy}>Start session</Button>
              </>
            )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
