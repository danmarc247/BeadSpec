import { useQuery } from '@tanstack/react-query'
import type { ConvoyMember, SendResult } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { ConvoyTrack } from '../convoys/ConvoyTrack'
import { Pill } from '../shared/StatePill'
import { TONE_BOX, type Tone } from '../shared/tone'
import { GAS_CITY_KEY } from '../useGasCity'
import { countIssues, resultText } from './dispatchText'
import type { Delivery } from './useDelivery'

/** Every look adds a line to gc's own log. The timer stops with the dialog. */
const LOOK_AGAIN_MS = 10_000

/** What was sent, and what the agents made of it since. */
export function DeliveryView({ delivery }: { delivery: Delivery }) {
  const { shipment, convoy, results, error, isRunning, isStopping } = delivery
  const { issues, city, target } = shipment
  const followed = useQuery({
    queryKey: [GAS_CITY_KEY, 'delivery', city, convoy],
    queryFn: () => unwrap(commands.getCityConvoy(city, convoy!, false)),
    enabled: convoy !== null && !isRunning,
    refetchInterval: LOOK_AGAIN_MS,
    staleTime: 0,
    retry: false,
  })
  const members = new Map(followed.data?.members.map(member => [member.bead.id, member]))
  const sent = [...results.values()].filter(result => result.outcome === 'sent').length
  const done = issues.filter(({ id }) => results.get(id)?.outcome === 'sent' && members.get(id)?.bead.status === 'closed').length

  return (
    <div data-tour="city-dispatch-follow" className="space-y-4">
      {error && (
        <div role="alert" className={`rounded-lg border px-4 py-3 ${TONE_BOX.danger}`}>
          <p className="font-medium">No issue was sent</p>
          <p className="mt-1 break-words">{error}</p>
        </div>
      )}
      <div role="status">
        <p className="font-medium">
          {isRunning ? `Sending to ${target}: ${results.size.toLocaleString()} of ${issues.length.toLocaleString()}` : error ? '' : `${sent.toLocaleString()} of ${countIssues(issues.length)} sent to ${target}`}
        </p>
        {shipment.formula && <p>Workflow formula · {shipment.formula.name}</p>}
        {isStopping && <p className="text-(--color-fg-muted)">The issue under way is finished first.</p>}
        {!isRunning && sent > 0 && (
          <p className="mt-1 text-(--color-fg-muted)">
            The issues are grouped in the convoy {convoy}, which closes when all of them are done. Gas City starts the agents when it has room for them. You can close this window; the agents go on.
          </p>
        )}
      </div>
      {!isRunning && sent > 0 && <ConvoyTrack closed={done} total={issues.length} label="Sent issues" />}
      <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
        {issues.map(issue => {
          const result = results.get(issue.id)
          const { tone, label, detail } = stateOf(result, members.get(issue.id), isRunning)
          return (
            <li key={issue.id} className="flex items-start justify-between gap-3 px-4 py-2">
              <span className="min-w-0">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="shrink-0 font-mono text-xs text-(--color-fg-muted)">{issue.id}</span>
                  <span className="min-w-0 truncate" title={issue.title}>{issue.title}</span>
                </span>
                {detail && <span className="block break-words text-xs text-(--color-fg-muted)">{detail}</span>}
              </span>
              <Pill tone={tone}>{label}</Pill>
            </li>
          )
        })}
      </ul>
      {followed.error && <p className="text-xs text-(--color-fg-muted)">The progress could not be read. BeadSpec+ tries again.</p>}
    </div>
  )
}

function stateOf(result: SendResult | undefined, member: ConvoyMember | undefined, isRunning: boolean): { tone: Tone; label: string; detail?: string } {
  if (!result) return { tone: 'neutral', label: isRunning ? 'Next' : 'Not sent' }
  if (result.outcome === 'unsure') return { tone: 'warning', label: 'Not certain', detail: resultText(result) }
  if (result.outcome !== 'sent') return { tone: result.outcome === 'refused' ? 'danger' : 'neutral', label: 'Not sent', detail: resultText(result) }
  if (member?.bead.status === 'closed') return { tone: 'success', label: 'Done' }
  if (member?.assignee) return { tone: 'info', label: 'In progress', detail: `Taken by ${member.assignee}` }
  return { tone: 'neutral', label: 'Sent', detail: 'No agent has taken it yet.' }
}
