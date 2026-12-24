import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { CommandDialog } from '../cli/CommandAction'
import type { CliDraft } from '../cli/form'
import { Button } from '../ui/Button'
import { Notice } from './parts'

const CORE = ['propose', 'explore', 'apply', 'update', 'sync', 'archive']
const WORKFLOWS: readonly (readonly [string, string])[] = [
  ['propose', 'Write a complete plan from an idea'],
  ['explore', 'Think an idea through before a plan'],
  ['new', 'Start an empty plan'],
  ['continue', 'Write the next document of a plan'],
  ['ff', 'Write all documents of a plan at once'],
  ['update', 'Revise the documents of a plan'],
  ['apply', 'Do the tasks of a plan'],
  ['verify', 'Compare the result with the plan'],
  ['sync', 'Take new requirements into the specs'],
  ['archive', 'Finish a plan'],
  ['bulk-archive', 'Finish several plans'],
  ['onboard', 'Learn OpenSpec with a small change'],
]

interface Config {
  profile?: string
  delivery?: string
  workflows?: string[]
  skillsScope?: string
  defaultStore?: string
  featureFlags?: Record<string, boolean>
  telemetry?: { enabled?: boolean }
  openers?: string[]
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(item => b.includes(item))
const report = async <T,>(project: string, name: string) => JSON.parse(await unwrap(commands.inspectOpenSpec(project, name))) as T

/** The settings of OpenSpec for all projects of a user, on the computer of the project. */
export function GlobalSettings({ project }: { project: string }) {
  const client = useQueryClient()
  const config = useQuery({
    queryKey: ['openspec-report', project, 'config list'], queryFn: () => report<Config>(project, 'config list'),
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['openspec-report'] })
    void client.invalidateQueries({ queryKey: ['openspec-setup'] })
  }
  // One dialog for all buttons, because a change can remove the button that made it.
  const [asked, setAsked] = useState<Asked | null>(null)
  const act: Act = (command, label, preset, { disabled, variant, ...more } = {}) => (
    <Button key={label} size="sm" disabled={disabled} variant={variant} onClick={() => setAsked({ command, preset, ...more })}>{label}</Button>
  )
  const dialog = asked && <CommandDialog program="openspec" place={{ projectPath: project }} {...asked} onDone={refresh} onClose={() => setAsked(null)} />
  const reset = act('config reset', 'Reset all settings…', { flags: { all: 'true', yes: 'true' } }, { intro: <p>All global settings of OpenSpec go back to their defaults, also those in the list above.</p> })

  if (config.isPending) return <p role="status">Reading the settings…</p>
  if (config.error) {
    return (
      <div className="space-y-3">
        <Notice tone="danger" role="alert" action={<Button size="sm" onClick={() => void config.refetch()}>Try again</Button>}>{errorMessage(config.error)}</Notice>
        <p>If the settings file is damaged, edit or reset it.</p>
        <div className="flex flex-wrap gap-2">{act('config edit', 'Edit the settings file…')}{reset}</div>
        {dialog}
      </div>
    )
  }
  const { profile = 'core', workflows, delivery, skillsScope, defaultStore, featureFlags = {}, telemetry, openers = [] } = config.data
  const set = (key: string, value: string) => ({ args: { key, value } })
  const sending = telemetry?.enabled
  const toDefault = (key: string) => act('config unset', 'Use the default…', { args: { key } })

  return (
    <div className="space-y-5">
      <p>These settings count for all your projects on the computer of this project, also when you use OpenSpec in a terminal.</p>
      <Workflows key={`${profile} ${workflows?.join()}`} profile={profile} saved={workflows} act={act} />
      <dl className="divide-y divide-(--color-border) rounded-md border border-(--color-border)">
        <Setting name="Where new instructions go" value={skillsScope === 'global' ? 'All projects' : skillsScope ? 'The project' : 'The project (default)'} explains="Used when a setup does not say it. Installed instructions stay where they are.">
          {skillsScope === 'global' ? act('config set', 'Use the project…', set('skillsScope', 'project')) : act('config set', 'Use all projects…', set('skillsScope', 'global'))}
          {skillsScope && toDefault('skillsScope')}
        </Setting>
        <Setting name="Usage statistics" value={sending === undefined ? 'On (default)' : sending ? 'On' : 'Off'} explains="Anonymous numbers for the makers of OpenSpec, sent when you use it in a terminal. When BeadSpec+ runs OpenSpec, nothing is sent.">
          {sending === false ? act('config set', 'Turn on…', set('telemetry.enabled', 'true')) : act('config set', 'Turn off…', set('telemetry.enabled', 'false'))}
          {sending !== undefined && toDefault('telemetry.enabled')}
        </Setting>
        <Setting name="Default planning store" value={defaultStore ?? 'None (default)'} explains="A shared planning folder, used where a project has no plans of its own.">
          <StoreChoice project={project} current={defaultStore} act={act} />
          {defaultStore && toDefault('defaultStore')}
        </Setting>
        {Object.entries(featureFlags).map(([name, on]) => (
          <Setting key={name} name={`Trial feature ${name}`} value={on ? 'On' : 'Off'}>
            {act('config set', on ? 'Turn off…' : 'Turn on…', set(`featureFlags.${name}`, String(!on)))}
            {toDefault(`featureFlags.${name}`)}
          </Setting>
        ))}
        <Setting name="Trial features" value={`${Object.values(featureFlags).filter(Boolean).length || 'None'} on`} explains="Features that the makers of OpenSpec let you try. Their documentation names them.">
          {act('config set', 'Add a feature…', { args: { value: 'true' } }, { fields: ['key'], intro: <p>Enter <code>featureFlags.</code> and the name of the feature, such as <code>featureFlags.name</code>.</p> })}
        </Setting>
        <Setting name="More programs that open worksets" value={openers.join(', ') || 'None (default)'} explains="OpenSpec offers VS Code and Cursor. Other programs are entered in the settings file, below “openers”.">
          {act('config edit', 'Edit the file…')}
        </Setting>
        {delivery && <Setting name="Delivery" value={delivery} explains="From OpenSpec 1. Version 2 does not use it." />}
      </dl>
      <Actions title="Settings file">
        {act('config path', 'Show its location')}
        {act('config edit', 'Edit in a terminal…')}
        {reset}
      </Actions>
      <Actions title="The program" explains="Tools & Updates installs, updates and removes OpenSpec. Here you can also get a certain version, and suggestions for the Tab key in your shell.">
        {act('version', 'Check for a newer version', { flags: { check: 'true' } })}
        {act('install', 'Install the standalone program…', undefined, { fields: ['version'], intro: <p>Downloads the program of OpenSpec that needs no Node.js. Without a version, you get the newest one. An existing copy can be replaced.</p> })}
        {act('completion install', 'Add shell completion…', undefined, { fields: ['shell'], intro: <p>Enter <code>bash</code>, <code>zsh</code>, <code>fish</code> or <code>powershell</code>, or leave it empty for the shell in use. The start file of the shell can change.</p> })}
        {act('completion uninstall', 'Remove shell completion…', { flags: { yes: 'true' } }, { fields: ['shell'] })}
      </Actions>
      {dialog}
    </div>
  )
}

interface Asked { command: string; preset?: Partial<CliDraft>; fields?: string[]; intro?: ReactNode }
type Act = (command: string, label: string, preset?: Asked['preset'], more?: Pick<Asked, 'fields' | 'intro'> & { disabled?: boolean; variant?: 'primary' }) => ReactNode

function Workflows({ profile, saved, act }: { profile: string; saved: string[] | undefined; act: Act }) {
  const isCustom = profile === 'custom'
  const active = isCustom ? saved ?? [] : CORE
  const [chosen, setChosen] = useState<string[]>(active)
  // OpenSpec needs it to finish a plan and adds it itself.
  const needsSync = chosen.includes('archive') || chosen.includes('bulk-archive')
  const wanted = WORKFLOWS.map(([id]) => id).filter(id => chosen.includes(id) || (id === 'sync' && needsSync))
  const unused = !isCustom && saved && !same(saved, CORE) ? saved : null
  const save = same(wanted, CORE)
    ? act('config set', 'Save the standard selection…', { args: { key: 'profile', value: 'core' } }, { disabled: !isCustom, variant: 'primary', intro: <p>All projects then use the six standard workflows.</p> })
    : act('config set', 'Save the selection…', { args: { key: 'workflows', value: JSON.stringify(wanted) } }, {
      disabled: wanted.length === 0 || same(wanted, isCustom ? active : unused ?? []), variant: 'primary',
      intro: isCustom ? <p>All projects then use this selection.</p> : <p>Step 1 of 2 saves your selection. Step 2, “Use my selection”, then replaces the standard workflows with it.</p>,
    })
  return (
    <section aria-labelledby="openspec-workflows" className="@container space-y-2">
      <h3 id="openspec-workflows" className="font-medium text-(--color-fg)">Workflows for coding agents</h3>
      <p>{isCustom ? 'Your own selection is in use.' : 'The six standard workflows are in use.'} The ticked ones are installed as instructions.</p>
      {unused && (
        <Notice tone="info" action={act('config set', 'Use my selection…', { args: { key: 'profile', value: 'custom' } })}>
          Your selection is saved but not in use: {unused.join(', ')}.
        </Notice>
      )}
      <fieldset className="grid gap-x-4 gap-y-1.5 @md:grid-cols-2">
        <legend className="sr-only">Workflows</legend>
        {WORKFLOWS.map(([id, explains]) => (
          <label key={id} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={wanted.includes(id)} disabled={id === 'sync' && needsSync} onChange={event => setChosen(event.target.checked ? [...chosen, id] : chosen.filter(other => other !== id))} />
            <span className="text-(--color-fg)">{id}<span className="block text-xs text-(--color-fg-muted)">{explains}</span></span>
          </label>
        ))}
      </fieldset>
      {needsSync && <p className="text-xs">“sync” belongs to “archive” and “bulk-archive”.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {save}
        {!same(wanted, active) && <Button size="sm" onClick={() => setChosen(active)}>Discard</Button>}
      </div>
      <p className="text-xs">Projects get the new selection with the next update of their instructions.</p>
    </section>
  )
}

function StoreChoice({ project, current, act }: { project: string; current: string | undefined; act: Act }) {
  const [chosen, setChosen] = useState('')
  const stores = useQuery({
    queryKey: ['openspec-report', project, 'store list'], queryFn: () => report<{ stores?: { id: string }[] }>(project, 'store list'),
    retry: false, refetchOnWindowFocus: false,
  })
  const others = stores.data?.stores?.filter(({ id }) => id !== current) ?? []
  if (stores.error) return <span className="text-xs">{errorMessage(stores.error)}</span>
  if (others.length === 0) return <span className="text-xs">{stores.isPending ? 'Reading the stores…' : 'No other store is registered.'}</span>
  return (
    <>
      <select aria-label="Store" className="h-(--control-h) max-w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 text-sm text-(--color-fg)" value={chosen} onChange={event => setChosen(event.target.value)}>
        <option value="">Choose a store</option>
        {others.map(({ id }) => <option key={id}>{id}</option>)}
      </select>
      {act('config set', 'Use this store…', { args: { key: 'defaultStore', value: chosen } }, { disabled: !chosen })}
    </>
  )
}

function Setting({ name, value, explains, children }: { name: string; value: string; explains?: string; children?: ReactNode }) {
  return (
    <div className="space-y-1 px-3 py-2.5">
      <dt className="font-medium text-(--color-fg)">{name}</dt>
      <dd className="flex flex-wrap items-center gap-2"><span className="mr-auto text-(--color-fg) [overflow-wrap:anywhere]">{value}</span>{children}</dd>
      {explains && <dd className="text-xs">{explains}</dd>}
    </div>
  )
}

function Actions({ title, explains, children }: { title: string; explains?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="font-medium text-(--color-fg)">{title}</h3>
      {explains && <p>{explains}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  )
}
