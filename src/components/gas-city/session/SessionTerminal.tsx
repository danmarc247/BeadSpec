import type { SessionRow } from '../../../bindings'
import { CommandAction } from '../../cli/CommandAction'
import { Icon } from '../../ui/Icon'
import { nameOf } from '../control/cityActions'
import { useCityPlace } from '../shared/cityContext'

/** Opens the terminal of an agent in the terminal program of the user. */
export function SessionTerminal({ session }: { session: Pick<SessionRow, 'id' | 'title' | 'live' | 'provider'> }) {
  const { id, live, provider } = session
  return (
    <CommandAction
      program="gc" command="session attach" place={useCityPlace()} preset={{ args: { 'session-id-or-alias': id } }}
      aria-label={`Open its terminal… (${nameOf(session)})`} leadingIcon={<Icon name="SquareTerminal" size="sm" />}
      intro={(
        <>
          <p>You work in the terminal of the agent and can answer it there. To leave it running, press Ctrl+B and then D.</p>
          {!live && <p className="mt-2">The agent sleeps now. Opening its terminal wakes it, which uses your {provider ? `${provider} account` : 'account at the model provider'}.</p>}
        </>
      )}
    >
      Open its terminal…
    </CommandAction>
  )
}
