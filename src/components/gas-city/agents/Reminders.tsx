import type { CityReminder } from '../../../bindings'
import { formatRelative } from '../../../lib/format/date'
import { cn } from '../../../lib/cn'
import { CommandAction } from '../../cli/CommandAction'
import { Icon } from '../../ui/Icon'
import { useCityPlace } from '../shared/cityContext'
import { reminderSummary } from './reminderText'

const LABEL = { waiting: 'Waits', sending: 'Is being delivered', failed: 'Not delivered' }

/** Messages that Gas City keeps until the session can read them. */
export function Reminders({ reminders }: { reminders: readonly CityReminder[] }) {
  const place = useCityPlace()
  if (reminders.length === 0) return null
  const hasFailed = reminders.some(({ state }) => state === 'failed')
  return (
    <details className="mt-2">
      <summary className={cn('flex w-fit cursor-pointer items-center gap-1.5 text-xs', hasFailed ? 'text-(--color-danger-fg)' : 'text-(--color-fg-muted)')}>
        <Icon name="Bell" size="sm" />{reminderSummary(reminders)}
      </summary>
      <ul className="mt-2 divide-y divide-(--color-border) rounded-md border border-(--color-border)">
        {reminders.map(({ id, state, agent, text, created_at: created, deliver_after: after, expires_at: expires, attempts, problem }) => (
          <li key={id} className="space-y-1 px-3 py-2">
            <p className="whitespace-pre-wrap break-words">{text}</p>
            <p className="text-xs text-(--color-fg-muted)">
              {[
                LABEL[state], `for ${agent}`, created && `written ${formatRelative(created)}`,
                state === 'waiting' && after && after > new Date().toISOString() && `delivered after ${new Date(after).toLocaleString()}`,
                state !== 'failed' && expires && `given up ${new Date(expires).toLocaleString()}`,
                attempts > 0 && `${attempts} ${attempts === 1 ? 'try' : 'tries'}`,
              ].filter(Boolean).join(', ')}
            </p>
            {problem && <p className="break-words text-xs text-(--color-danger-fg)">{problem}</p>}
            {state === 'waiting' && (
              <CommandAction
                program="gc" command="nudge drop" place={place} preset={{ args: { id } }} size="xs"
                intro={<p>The agent does not get this reminder. Nothing else changes.</p>}
              >
                Remove…
              </CommandAction>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
