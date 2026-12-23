import { useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TrackerConnection, TrackerConnectionInfo } from '../../bindings'
import { trackerInfoKey, useTracker, useTrackerInfo } from '../../hooks/useTracker'
import { commands, unwrap } from '../../ipc'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { useTrackerSettingsStore } from '../../stores/trackerSettings'
import { Button } from '../ui/Button'
import { Field, TextInput } from '../ui/Field'
import { problemOf } from './problem'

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
  const saved = settings.places[facts.kind]
  const [place, setPlace] = useState(saved ?? { address: facts.address, project: '', account: '' })
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSaved, setIsSaved] = useState(false)
  const id = useId()
  const isJira = facts.kind === 'jira'
  // Linear has one address for everyone.
  const canHaveOwnServer = facts.kind === 'github' || facts.kind === 'gitlab'
  const info = useTrackerInfo(connection?.kind === facts.kind ? connection : null).data

  const change = (patch: Partial<typeof place>) => { setPlace({ ...place, ...patch }); setIsSaved(false) }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!project) return
    setError(null)
    const wanted: TrackerConnection = { kind: facts.kind, ...place }
    try {
      const result = await unwrap(token ? commands.saveTrackerToken(wanted, token) : commands.inspectTrackerConnection(wanted))
      client.setQueryData(trackerInfoKey(result.connection), result)
      const { address, project: name, account } = result.connection
      connect(project, result.connection)
      setPlace({ address, project: name, account })
      setToken('')
      setIsSaved(true)
      onSaved?.(result)
    } catch (reason) {
      setError(problemOf(reason))
    }
  }

  const address = (
    <Field
      id={`${id}-address`}
      label="Address"
      helper={isJira ? 'Your Jira in the browser, without the part after the name.' : 'Change it only if your company runs its own server.'}
    >
      <TextInput
        id={`${id}-address`} aria-describedby={`${id}-address-helper`} spellCheck={false} autoComplete="off"
        placeholder={facts.address || 'https://example.atlassian.net'}
        value={place.address} onChange={event => change({ address: event.target.value })}
      />
    </Field>
  )

  return (
    <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
      {isJira && address}
      <Field id={`${id}-project`} label={facts.projectLabel} helper={facts.projectHint}>
        <TextInput
          id={`${id}-project`} aria-describedby={`${id}-project-helper`} spellCheck={false} autoComplete="off" required
          placeholder={facts.projectExample} value={place.project} onChange={event => change({ project: event.target.value })}
        />
      </Field>
      {isJira && (
        <Field id={`${id}-account`} label="Email address of your account" helper="Leave it empty for Jira Data Center.">
          <TextInput
            id={`${id}-account`} aria-describedby={`${id}-account-helper`} type="email" autoComplete="off"
            value={place.account} onChange={event => change({ account: event.target.value })}
          />
        </Field>
      )}
      <Field id={`${id}-token`} label="Token" helper={facts.tokenHint}>
        <TextInput
          id={`${id}-token`} aria-describedby={`${id}-token-helper ${id}-token-storage`} type="password" autoComplete="off" spellCheck={false}
          placeholder={info?.credential ? 'Leave empty to keep using the current one' : undefined}
          value={token} onChange={event => { setToken(event.target.value); setIsSaved(false) }}
        />
      </Field>
      <p id={`${id}-token-storage`} className="-mt-2 text-xs text-(--color-fg-muted)">
        BeadSpec keeps the token in memory until you close the app, and never saves it. To skip this field, set the
        environment variable <code className="font-mono">{TOKEN_VARIABLES[facts.kind]}</code> before you start BeadSpec.
      </p>
      {info && <TokenState info={info} />}
      {canHaveOwnServer && (
        <details>
          <summary className="cursor-default text-sm text-(--color-fg-muted) select-none hover:text-(--color-fg)">Own server</summary>
          <div className="mt-2">{address}</div>
        </details>
      )}
      {error && <p role="alert" className="text-sm text-(--color-danger-fg)">{error}</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary">{submitLabel}</Button>
        <span role="status" className="text-sm text-(--color-fg-muted)">{isSaved && !onSaved && 'Saved'}</span>
      </div>
    </form>
  )
}

/** The same names as in `TrackerKind::token_variable`, which decides. */
const TOKEN_VARIABLES = { linear: 'LINEAR_API_KEY', jira: 'JIRA_API_TOKEN', github: 'GITHUB_TOKEN', gitlab: 'GITLAB_TOKEN' }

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
