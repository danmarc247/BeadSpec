import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { CityFormula, CityFormulaPreview } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandDialog } from '../../cli/CommandAction'
import type { CliDraft } from '../../cli/form'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { Notice } from '../../openspec/parts'
import { useCity, useCityPlace } from '../shared/cityContext'
import { useAgents } from '../useGasCity'
import { selectClass } from './useCityFormulas'
import { missingValue, VariableFields } from './VariableFields'

interface Values {
  vars: Record<string, string>
  agent: string
  title: string
  attach: string
}

const lines = (vars: Values['vars']) => Object.entries(vars).map(([name, value]) => `${name}=${value}`).join('\n')

/** `gc sling` with the formula instead of an issue. */
export const startPreset = (name: string, { vars, agent, title }: Values): CliDraft => ({
  args: { target: agent, 'bead-or-formula-or-text': name }, flags: { formula: 'true', var: lines(vars), title: title.trim() },
})

/** `gc formula cook`, which makes the work items without choosing an agent. */
export const cookPreset = (name: string, { vars, title, attach }: Values): CliDraft => ({
  args: { 'formula-name': name }, flags: { var: lines(vars), title: title.trim(), attach: attach.trim() },
})

/** Fills in a formula, shows its steps, and then starts it or only creates its work items. */
export function StartFormula({ formula, rig, onClose }: { formula: CityFormula; rig: string | null; onClose: () => void }) {
  const { city } = useCity()
  const place = { ...useCityPlace(), rig }
  const id = useId()
  const found = useAgents()
  const agents = [...new Set((found.data?.agents ?? []).filter(agent => agent.rig === rig && !agent.housekeeping).map(({ name, pool }) => pool ?? name))]
  const [values, setValues] = useState<Values>({ vars: {}, agent: '', title: '', attach: '' })
  const [step, setStep] = useState<'form' | 'start' | 'cook' | 'done'>('form')
  const [command, setCommand] = useState<'start' | 'cook'>('start')
  const preview = useMutation({
    networkMode: 'always', retry: false,
    // The service wants an agent here too, but the steps do not depend on it.
    mutationFn: () => unwrap(commands.previewCityFormula(city.path, rig, agent || agents[0] || 'human', { name: formula.name, vars: values.vars })),
  })
  const agent = agents.includes(values.agent) ? values.agent : agents.length === 1 ? agents[0] : ''
  const edit = (change: Partial<Values>) => {
    if (change.vars) preview.reset()
    setValues(now => ({ ...now, ...change }))
  }
  const missing = missingValue(formula.variables, values.vars)
  const go = (kind: 'start' | 'cook') => { setCommand(kind); setStep(kind) }

  if (step !== 'form') {
    const isStart = command === 'start'
    return (
      <CommandDialog
        program="gc" command={isStart ? 'sling' : 'formula cook'} place={place} preset={isStart ? startPreset(formula.name, { ...values, agent }) : cookPreset(formula.name, values)}
        intro={isStart
          ? <p>{agent} works through the steps of {formula.name}. This uses the account of the agent and can cost money.</p>
          : <p>The steps of {formula.name} are created as work items. Agents that look for open work can start on them right away, which uses your account and can cost money.</p>}
        onDone={() => setStep('done')}
        onClose={() => (step === 'done' ? onClose() : setStep('form'))}
      />
    )
  }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content size="form" aria-describedby={undefined}>
        <Dialog.Header>Start {formula.name}</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); if (!missing) preview.mutate() }}>
            <VariableFields variables={formula.variables} vars={values.vars} onChange={vars => edit({ vars })} />
            <Field id={`${id}-agent`} label="Agent" helper={agents.length === 0 && !found.isPending ? `No agent works in ${rig ?? 'the city itself'}. The work items can be created without one.` : 'Gets the steps when the formula is started.'}>
              <select id={`${id}-agent`} className={selectClass} value={agent} disabled={agents.length === 0} onChange={event => edit({ agent: event.target.value })}>
                <option value="">{found.isPending ? 'Reading the agents…' : agents.length === 0 ? 'No agent' : 'Choose an agent'}</option>
                {agents.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </Field>
            <Field id={`${id}-title`} label="Name of the run" helper="Optional. Otherwise it is named after the formula.">
              <TextInput id={`${id}-title`} maxLength={256} value={values.title} onChange={event => edit({ title: event.target.value })} />
            </Field>
            <Field id={`${id}-attach`} label="Attach to issue" helper="Optional, only for “Create work items”. The issue with this ID then waits until the steps are done.">
              <TextInput id={`${id}-attach`} maxLength={256} value={values.attach} onChange={event => edit({ attach: event.target.value })} />
            </Field>
            <p className="text-xs text-(--color-fg-muted)">The values are visible in the process list of this computer. Do not enter passwords or tokens.</p>
            {preview.error && <p role="alert" className="whitespace-pre-wrap break-words text-(--color-danger-fg)">{errorMessage(preview.error)}</p>}
            {preview.data?.is_old_format && <Notice tone="info">This formula has the first format of Gas City, which a pool of agents cannot be given. An agent with one session can. “Create work items” works for both formats. In the new format, the file contains <code className="font-mono text-xs">[requires]</code> with <code className="font-mono text-xs">{'formula_compiler = ">=2.0.0"'}</code>.</Notice>}
            {preview.data && <Steps preview={preview.data} />}
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          {missing && <Hint>{missing}</Hint>}
          {preview.data && !agent && agents.length > 0 && <Hint>Choose an agent to start it.</Hint>}
          <Button onClick={onClose}>Cancel</Button>
          {preview.data ? (
            <>
              <Button onClick={() => go('cook')}>Create work items…</Button>
              <Button variant="primary" disabled={!agent} onClick={() => go('start')}>Start…</Button>
            </>
          ) : <Button type="submit" form={id} variant="primary" loading={preview.isPending} disabled={missing !== null}>Preview steps</Button>}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

const Hint = ({ children }: { children: ReactNode }) => <span className="mr-auto text-xs text-(--color-fg-muted)">{children}</span>

function Steps({ preview: { steps } }: { preview: CityFormulaPreview }) {
  const section = useRef<HTMLElement>(null)
  // The steps appear below the fields, where they can be out of sight.
  useEffect(() => { section.current?.scrollIntoView?.({ block: 'nearest' }) }, [])
  return (
    <section ref={section} aria-label="Steps" role="status" className="space-y-2">
      <h3 className="text-sm font-medium">{steps.length === 1 ? '1 step' : `${steps.length} steps`}</h3>
      <ol className="divide-y divide-(--color-border) rounded-md border border-(--color-border)">
        {steps.map(({ id, title, after }) => (
          <li key={id} className="px-3 py-1.5 text-sm">
            <p className="break-words">{title}</p>
            {after.length > 0 && <p className="break-words text-xs text-(--color-fg-muted)">After {after.join(', ')}</p>}
          </li>
        ))}
      </ol>
    </section>
  )
}
