import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityProvider, ProviderCheck, ProviderState } from '../../../bindings'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandAction } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { Operations } from '../operations/Operations'
import { ProviderEditor } from '../operations/ProviderEditor'
import { CitySection } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { useCity, useCityPlace } from '../shared/cityContext'
import type { Tone } from '../shared/tone'
import { GAS_CITY_KEY, useProviders } from '../useGasCity'
import { StartSettings } from './StartSettings'
import { permissionWarning } from './providerText'

const STATE: Record<ProviderState, { label: string; tone: Tone }> = {
  ready: { label: 'Ready', tone: 'success' },
  needs_sign_in: { label: 'Not signed in', tone: 'warning' },
  not_installed: { label: 'Not installed', tone: 'neutral' },
  bad_settings: { label: 'Settings have a problem', tone: 'danger' },
  unknown: { label: 'Not known', tone: 'neutral' },
}

/** The coding agents of a city: whether they can start, and what they start with. */
export function Providers() {
  const { city } = useCity()
  const client = useQueryClient()
  const list = useProviders()
  const key = [GAS_CITY_KEY, 'provider-check', city.path]
  const checks = useQuery({
    queryKey: key, queryFn: () => unwrap(commands.checkCityProviders(city.path, false)),
    enabled: city.state === 'running', retry: false, staleTime: 60_000,
  })
  const again = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: () => unwrap(commands.checkCityProviders(city.path, true)),
    onSuccess: found => client.setQueryData(key, found),
  })
  const checkOf = (provider: CityProvider) => checks.data?.find(check => check.name === provider.name)
  const isInUse = (provider: CityProvider) => provider.in_city || ['ready', 'needs_sign_in', 'bad_settings'].includes(checkOf(provider)?.state ?? '')
  const problem = again.error ?? checks.error
  return (
    <CitySection query={list} what="providers">
      {({ providers }) => (
        <>
          <Panel
            title="Providers" icon="Bot"
            aside={<Button size="sm" variant="ghost" leadingIcon={<Icon name="RefreshCw" size="sm" />} loading={again.isPending} onClick={() => again.mutate()}>Check again</Button>}
          >
            <p className="px-4 pt-3 text-sm text-(--color-fg-muted)">A provider is the coding tool that an agent uses, such as Claude Code or Codex. It needs your account there.</p>
            {problem && <Notice tone="danger" role="alert" className="mx-4 mt-3">The sign-in could not be checked: {errorMessage(problem)}</Notice>}
            {again.isSuccess && <p role="status" className="px-4 pt-3 text-xs text-(--color-fg-muted)">Checked now.</p>}
            <Rows providers={providers.filter(isInUse)} checkOf={checkOf} none="No provider is set up or signed in yet. Choose one under More providers." />
          </Panel>
          <Fold summary="More providers that Gas City can use">
            <Rows providers={providers.filter(provider => !isInUse(provider))} checkOf={checkOf} none="All of them are listed above." />
          </Fold>
          <Keys />
          <ProviderEditor key={city.path} />
        </>
      )}
    </CitySection>
  )
}

function Rows({ providers, checkOf, none }: { providers: CityProvider[]; checkOf: (provider: CityProvider) => ProviderCheck | undefined; none: string }) {
  if (providers.length === 0) return <Nothing icon="Bot">{none}</Nothing>
  return <ul className="divide-y divide-(--color-border)">{providers.map(provider => <Row key={provider.name} provider={provider} check={checkOf(provider)} />)}</ul>
}

function Row({ provider, check }: { provider: CityProvider; check: ProviderCheck | undefined }) {
  const { name, display_name: label, builtin, options } = provider
  const state = STATE[check?.state ?? 'unknown']
  const settings = options.map(option => {
    const choice = option.choices.find(other => other.value === option.value)
    return `${option.label}: ${option.value === '' ? 'the provider decides' : choice?.label ?? option.value}`
  })
  const warning = options.map(option => permissionWarning(option, option.value)).find(Boolean)
  return (
    <li className="space-y-2 px-4 py-3 text-sm" aria-label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="min-w-0 break-words font-medium">{label}</strong>
        {name !== label && <code className="text-xs text-(--color-fg-muted)">{name}</code>}
        <Pill tone={state.tone} title={check ? undefined : 'Gas City cannot check this one'}>{state.label}</Pill>
      </div>
      {check?.detail && <p className="break-words text-xs text-(--color-fg-muted)">{check.detail}</p>}
      {settings.length > 0 && <p className="break-words text-(--color-fg-muted)">{settings.join(', ')}</p>}
      {warning && <p className="flex gap-1.5 text-xs"><Icon name="TriangleAlert" size="sm" className="shrink-0 text-(--color-warning)" />{warning}</p>}
      <div className="flex flex-wrap items-start gap-2">
        {check?.sign_in && check.state !== 'not_installed' && <SignIn check={check} />}
        {options.length > 0 && <Defaults provider={provider} />}
        <Operations id={name} options={builtin ? ['derive_provider'] : ['derive_provider', 'rename_provider', 'remove_provider']} />
        {!builtin && <ProviderEditor provider={name} />}
      </div>
    </li>
  )
}

function SignIn({ check: { name, display_name: label, state, sign_in: command } }: { check: ProviderCheck }) {
  const { city } = useCity()
  const open = useMutation({ networkMode: 'always', retry: false, mutationFn: () => unwrap(commands.openProviderSignIn(city.path, name)) })
  return (
    <div className="min-w-0 space-y-2">
      <Button size="sm" variant={state === 'needs_sign_in' ? 'primary' : 'secondary'} aria-label={state === 'ready' ? `Sign in again to ${label}` : `Sign in to ${label}`} leadingIcon={<Icon name="SquareTerminal" size="sm" />} loading={open.isPending} onClick={() => open.mutate()}>
        {state === 'ready' ? 'Sign in again' : 'Sign in'}
      </Button>
      {open.isSuccess && <p role="status" className="text-xs text-(--color-fg-muted)">The sign-in of {label} is open in your terminal. Choose Check again when it is done.</p>}
      {open.isError && <><p role="alert" className="text-xs text-(--color-danger-fg)">{errorMessage(open.error)}</p><CopyCommand command={command!} /></>}
    </div>
  )
}

function Defaults({ provider }: { provider: CityProvider }) {
  const { city } = useCity()
  const viewOnly = useViewOnlyProps(city.path)
  const client = useQueryClient()
  const [isOpen, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const save = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: () => unwrap(commands.setProviderDefaults(city.path, provider.name, values)),
    onSuccess: () => {
      setOpen(false)
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
    },
  })
  const close = () => { if (!save.isPending) setOpen(false) }
  return (
    <>
      <Button size="sm" aria-label={`Change defaults of ${provider.display_name}`} onClick={() => { save.reset(); setValues({}); setOpen(true) }} {...viewOnly}>Change defaults…</Button>
      {isOpen && (
        <Dialog.Root open onOpenChange={open => { if (!open) close() }}>
          <Dialog.Content aria-describedby={undefined}>
            <Dialog.Header>Defaults of {provider.display_name}</Dialog.Header>
            <Dialog.Body className="@container space-y-4">
              <p className="text-(--color-fg-muted)">New sessions in {city.name} start with these. Running sessions keep what they have, and an agent with settings of its own uses those.</p>
              <StartSettings options={provider.options} values={values} onChange={setValues} />
              {save.isError && <Notice tone="danger" role="alert">{errorMessage(save.error)}</Notice>}
            </Dialog.Body>
            <Dialog.Footer>
              <Button disabled={save.isPending} onClick={close}>Cancel</Button>
              <Button variant="primary" disabled={Object.keys(values).length === 0} loading={save.isPending} onClick={() => save.mutate()}>Save defaults</Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </>
  )
}

/** Keys stay out of BeadSpec+: it says where they belong, and never reads them. */
function Keys() {
  const place = useCityPlace()
  return (
    <Fold summary="Use an API key instead of signing in">
      <div className="space-y-3 p-4 text-sm">
        <p>Gas City reads keys from the file <code>secrets.env</code> in its own folder, normally <code>~/.gc</code>. Write one per line, for example <code>ANTHROPIC_API_KEY=…</code> or <code>OPENAI_API_KEY=…</code>. Do not put keys into <code>city.toml</code> or into the settings above: others can see them there.</p>
        <CopyCommand label="Create the file so that only you can read it, then add the key in an editor" command="touch ~/.gc/secrets.env && chmod 600 ~/.gc/secrets.env" />
        <p>The service of Gas City reads the file when it is installed again. A key that is paid by use can cost more than a subscription.</p>
        <CommandAction program="gc" command="supervisor install" place={place} intro={<p>This writes the service file again with your keys and restarts the service. Its cities start again.</p>}>Apply the keys…</CommandAction>
      </div>
    </Fold>
  )
}
