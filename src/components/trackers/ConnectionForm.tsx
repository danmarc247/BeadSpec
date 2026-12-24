import { useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TrackerConnection, TrackerConnectionInfo } from '../../bindings'
import { trackerInfoKey, useTracker, useTrackerInfo } from '../../hooks/useTracker'
import { commands, unwrap } from '../../ipc'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { useTrackerSettingsStore } from '../../stores/trackerSettings'
import { Button } from '../ui/Button'
import { Field, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { GUIDES, guideVariant, tokenPage, variantOf, webAddress, type GuidePlace as TrackerPlace, type VariantId } from '../../lib/trackers/guide'
import { useTrackerGuide } from './guideStore'
import { OpenPage } from './OpenPage'
import { problemOf } from './problem'
import { VariantPicker } from './VariantPicker'

/**
 * Where the issues are, and the token to read them. The settings and the setup use the same
 * form. Saving does not contact the tracker.
 */
export function ConnectionForm({ facts, submitLabel, onSaved }: {
  facts: TrackerFacts
  submitLabel: string
  onSaved?: (info: TrackerConnectionInfo) => void
}) {
  const { project, settings, connection } = useTracker()
  const connect = useTrackerSettingsStore(state => state.connect)
  const client = useQueryClient()
  const openGuide = useTrackerGuide(state => state.open)
  const guide = GUIDES[facts.kind]
  const saved = settings.places[facts.kind]
  // People know the address of the pages, not the one for programs.
  const shown = (from: TrackerPlace): TrackerPlace => ({ ...from, address: webAddress(facts.kind, from.address) || from.address })
  const [place, setPlace] = useState(() => (saved ? shown(saved) : { address: '', project: '', account: '' }))
  const [variantId, setVariantId] = useState<VariantId>(() => variantOf(facts.kind, saved ?? { address: '', account: '' }))
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSaved, setIsSaved] = useState(false)
  const id = useId()
  const variant = guideVariant(facts.kind, variantId)
  const field = (label: string) => variant.fields.find(entry => entry.label === label)
  const [address, account] = [field('Address'), field('Email address of your account')]
  const info = useTrackerInfo(connection?.kind === facts.kind ? connection : null).data

  const change = (patch: Partial<typeof place>) => { setPlace({ ...place, ...patch }); setIsSaved(false) }

  function chooseVariant(id: VariantId) {
    setVariantId(id)
    // An address and an account belong to one kind of server. The saved ones come back with it.
    const known = saved && variantOf(facts.kind, saved) === id ? shown(saved) : null
    change({ address: known?.address ?? '', account: known?.account ?? '' })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!project) return
    setError(null)
    const wanted: TrackerConnection = { kind: facts.kind, ...place, address: address ? place.address : facts.address }
    try {
      const result = await unwrap(token ? commands.saveTrackerToken(wanted, token) : commands.inspectTrackerConnection(wanted))
      client.setQueryData(trackerInfoKey(result.connection), result)
      const { project: name, account, address: used } = result.connection
      connect(project, result.connection)
      setPlace(shown({ address: used, project: name, account }))
      setVariantId(variantOf(facts.kind, result.connection))
      setToken('')
      setIsSaved(true)
      onSaved?.(result)
    } catch (reason) {
      setError(problemOf(reason))
    }
  }

  return (
    <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
      {guide.question && <VariantPicker guide={guide} value={variantId} onChange={chooseVariant} />}
      {address && (
        <Field id={`${id}-address`} label="Address" helper={`As in the browser, such as ${address.example}`}>
          <TextInput
            id={`${id}-address`} aria-describedby={`${id}-address-helper`} spellCheck={false} autoComplete="off" required
            placeholder={address.example} value={place.address} onChange={event => change({ address: event.target.value })}
          />
        </Field>
      )}
      <Field id={`${id}-project`} label={facts.projectLabel} helper={facts.projectHint}>
        <TextInput
          id={`${id}-project`} aria-describedby={`${id}-project-helper`} spellCheck={false} autoComplete="off" required
          placeholder={facts.projectExample} value={place.project} onChange={event => change({ project: event.target.value })}
        />
      </Field>
      {account && (
        <Field id={`${id}-account`} label={account.label} helper="The account that the token belongs to.">
          <TextInput
            id={`${id}-account`} aria-describedby={`${id}-account-helper`} type="email" autoComplete="off" required
            placeholder={account.example} value={place.account} onChange={event => change({ account: event.target.value })}
          />
        </Field>
      )}
      <Field id={`${id}-token`} label="Token" helper={`${variant.token.name}. ${facts.tokenHint}`}>
        <TextInput
          id={`${id}-token`} aria-describedby={`${id}-token-helper ${id}-token-storage`} type="password" autoComplete="off" spellCheck={false}
          placeholder={info?.credential ? 'Leave empty to keep using the current one' : undefined}
          value={token} onChange={event => { setToken(event.target.value); setIsSaved(false) }}
        />
      </Field>
      <div className="-mt-1 flex flex-wrap gap-2">
        <OpenPage size="sm" url={tokenPage(facts.kind, variant, place)}>{variant.token.pageLabel}</OpenPage>
        <Button size="sm" leadingIcon={<Icon name="BookOpen" size="sm" />} onClick={() => openGuide({ kind: facts.kind, variant: variantId, place, showProblems: false })}>
          Open the guide
        </Button>
      </div>
      <p id={`${id}-token-storage`} className="text-xs text-(--color-fg-muted)">
        BeadSpec+ keeps the token in memory until you close the app, and never saves it. To skip this field, set the
        environment variable <code className="font-mono">{facts.tokenVariable}</code> before you start BeadSpec+.
      </p>
      {info && <TokenState info={info} />}
      {error && <p role="alert" className="text-sm text-(--color-danger-fg)">{error}</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary">{submitLabel}</Button>
        <span role="status" className="text-sm text-(--color-fg-muted)">{isSaved && !onSaved && 'Saved'}</span>
      </div>
    </form>
  )
}

function TokenState({ info }: { info: TrackerConnectionInfo }) {
  const client = useQueryClient()
  const forget = async () => {
    const next = await unwrap(commands.forgetTrackerToken(info.connection))
    client.setQueryData(trackerInfoKey(info.connection), next)
  }
  return (
    <div className="-mt-2 flex flex-wrap items-center gap-2 text-xs text-(--color-fg-muted)">
      <span>
        {info.credential === 'session' && `A token is in memory. It is sent only to ${info.host}.`}
        {info.credential === 'environment' && `Uses the token from ${info.token_variable}. It is sent only to ${info.host}.`}
        {info.credential === null && 'There is no token yet.'}
      </span>
      {info.credential === 'session' && <Button size="xs" onClick={() => void forget()}>Forget token</Button>}
    </div>
  )
}
