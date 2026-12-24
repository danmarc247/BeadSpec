import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CityFormulaSelection, CityMatch, DispatchIssue, DispatchPlan, DispatchTarget, DispatchTargets } from '../../../bindings'
import { useSetAppState } from '../../../contexts/HashStateContext'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { errorMessage } from '../../../lib/errorMessage'
import { projectBaseName } from '../../../lib/projectPath'
import { closeCityDispatch, useCityDispatch, type DispatchRequest } from '../../../stores/cityDispatch'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Dialog } from '../../ui/Dialog'
import { Skeleton } from '../../ui/Skeleton'
import { useCityFormulas } from '../formulas/useCityFormulas'
import { CopyCommand } from '../shared/CopyCommand'
import { folderOf, shellCommand } from '../shared/commands'
import { Fold } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { TONE_BOX, type Tone } from '../shared/tone'
import { GAS_CITY_KEY, useProjectCity } from '../useGasCity'
import { FormulaPicker, missingInput } from './FormulaPicker'
import { DeliveryView } from './DeliveryView'
import {
  capacityText, chosenAtFirst, costText, countIssues, dispatchCommands, leftOutText, pausedText, permissionText, waitsText,
} from './dispatchText'
import { unsent, useDelivery } from './useDelivery'

/** Hands issues to the agents of a city: shows what will be sent, sends it, and follows the work. */
export function DispatchDialog() {
  const request = useCityDispatch(state => state.request)
  return request && <OpenDispatchDialog key={`${request.project}|${request.change}|${request.issues.join()}`} request={request} />
}

function OpenDispatchDialog({ request }: { request: DispatchRequest }) {
  const { project, change, issues, title, convoy } = request
  const active = useActiveProject()
  const [openedIn] = useState(active)
  const setState = useSetAppState()
  const cancel = useRef<HTMLButtonElement>(null)
  const context = useProjectCity(project)
  const [cityPath, setCityPath] = useState<string | null>(null)
  const [targetName, setTargetName] = useState<string | null>(null)
  const [formula, setFormula] = useState<CityFormulaSelection | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const { delivery, send, stop, retry } = useDelivery()

  const cities = context.data?.matches ?? []
  const city = cities.find(match => match.city_path === cityPath) ?? (cities.length === 1 ? cities[0] : undefined)
  const plan = useQuery({
    queryKey: [GAS_CITY_KEY, 'dispatch-plan', project, change, issues],
    queryFn: () => unwrap(commands.planCityDispatch(project, change, issues)),
    enabled: !delivery, staleTime: 0, retry: false,
  })
  const targets = useQuery({
    queryKey: [GAS_CITY_KEY, 'dispatch-targets', project, city?.city_path],
    queryFn: () => unwrap(commands.getDispatchTargets(project, city!.city_path)),
    enabled: !delivery && !!city && !context.data?.remote, staleTime: 0, retry: false,
  })

  const agents = targets.data?.targets ?? []
  const catalogue = useCityFormulas(!delivery && agents.length && targets.data?.info.state === 'running' ? targets.data.info.city_path : null, targets.data?.rig ?? null)
  const formulas = catalogue.data?.formulas ?? []
  const target = agents.find(agent => agent.name === targetName) ?? (agents.length === 1 ? agents[0] : undefined)
  const chosen = picked ?? chosenAtFirst(plan.data?.issues ?? [])
  const sending = (plan.data?.issues ?? []).filter(issue => issue.state !== 'left_out' && chosen.has(issue.id))

  // What was not confirmed yet must not follow the user into another project.
  const isWaiting = !delivery
  const isHere = active === openedIn
  useEffect(() => { if (isWaiting && !isHere) closeCityDispatch() }, [isWaiting, isHere])

  const missing = !target ? 'Choose an agent first.' : sending.length === 0 ? 'Choose at least one issue.' : missingInput(formulas.find(f => f.name === formula?.name), formula)
  const openCity = (gasCityTab: string) => {
    closeCityDispatch()
    setState({ view: 'gascity', gasCityTab })
  }
  const rest = delivery && !delivery.isRunning ? unsent(delivery) : []

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !delivery?.isRunning) closeCityDispatch() }}>
      <Dialog.Content
        size="wide"
        data-tour="city-dispatch"
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault()
          cancel.current?.focus()
        }}
      >
        <Dialog.Header>
          Send to Gas City
          <span className="mt-0.5 block truncate text-sm font-normal text-(--color-fg-muted)">{title}</span>
        </Dialog.Header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm text-(--color-fg)">
          {delivery ? <DeliveryView delivery={delivery} /> : (
            <Place project={project} context={context} remote={context.data?.remote ?? false} cities={cities} city={city} onCity={path => { setCityPath(path); setTargetName(null); setFormula(null) }} targets={targets}>
              {found => (
                <>
                  <Agents targets={found} target={target} onChoose={setTargetName} />
                  {/* Above the issues, so that no long list pushes the cost out of sight. */}
                  {target && <Consequences target={target} paused={pausedText(found, target)} />}
                  <FormulaPicker formulas={formulas} selection={formula} onChange={setFormula} />
                  {catalogue.isError && <p className="text-xs text-(--color-fg-muted)">The formula list is unavailable. You can still use the agent default.</p>}
                  <Issues
                    plan={plan.data} error={plan.error} onRetry={() => void plan.refetch()} chosen={chosen}
                    onToggle={id => {
                      const next = new Set(chosen)
                      if (!next.delete(id)) next.add(id)
                      setPicked(next)
                    }}
                  />
                  {target && sending.length > 0 && (
                    <Fold summary="Commands">
                      <div className="space-y-2 p-4">
                        <p className="text-xs text-(--color-fg-muted)">
                          BeadSpec+ sends these requests to the Gas City service on this computer. In a terminal they are:
                        </p>
                        <CopyCommand command={dispatchCommands(found.info.city_path, target.name, title, sending.map(issue => issue.id), formula, convoy).join('\n')} />
                      </div>
                    </Fold>
                  )}
                </>
              )}
            </Place>
          )}
        </div>
        <Dialog.Footer>
          {!delivery && (
            <>
              {targets.data && agents.length > 0 && missing && <span className="mr-auto text-xs text-(--color-fg-muted)">{missing}</span>}
              <Button ref={cancel} onClick={closeCityDispatch}>Cancel</Button>
              <Button
                variant="primary"
                disabled={missing !== null || !city}
                onClick={() => send({ project, city: city!.city_path, target: target!.name, title, formula, issues: sending, convoy })}
              >
                {sending.length > 0 ? `Send ${countIssues(sending.length)}` : 'Send'}{formula && ` with ${formula.name}`}
              </Button>
            </>
          )}
          {delivery?.isRunning && <FocusedButton key="stop" aria-disabled={delivery.isStopping || undefined} onClick={() => { if (!delivery.isStopping) stop() }}>{delivery.isStopping ? 'Stopping…' : 'Stop'}</FocusedButton>}
          {delivery && !delivery.isRunning && (
            <>
              {rest.length > 0 && <Button onClick={() => void retry()}>{delivery.error ? 'Try again' : `Send the other ${countIssues(rest.length)}`}</Button>}
              {delivery.convoy && isHere && <Button onClick={() => openCity('convoys')}>Open convoys</Button>}
              <FocusedButton key="done" variant="primary" onClick={closeCityDispatch}>Done</FocusedButton>
            </>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )

}

/** Takes the focus from a button that is gone. */
function FocusedButton(props: React.ComponentProps<typeof Button>) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => { button.current?.focus() }, [])
  return <Button ref={button} {...props} />
}

function Message({ tone = 'neutral', role, children }: { tone?: Tone; role?: 'alert'; children: ReactNode }) {
  return <div role={role} className={cn('space-y-2 rounded-lg border px-4 py-3', TONE_BOX[tone])}>{children}</div>
}

interface PlaceProps {
  project: string
  context: ReturnType<typeof useProjectCity>
  remote: boolean
  cities: CityMatch[]
  city: CityMatch | undefined
  onCity: (path: string) => void
  targets: { data?: DispatchTargets; error: Error | null; refetch: () => unknown }
  children: (targets: DispatchTargets) => ReactNode
}

/** The city, or why there is none to send to. */
function Place({ project, context, remote, cities, city, onCity, targets, children }: PlaceProps) {
  const name = useId()
  if (context.error) return <Failed error={context.error} onRetry={() => void context.refetch()} />
  if (!context.data) return <Skeleton className="h-40 w-full rounded-lg" />
  if (cities.length === 0) {
    return (
      <Message>
        <p className="font-medium text-(--color-fg)">{projectBaseName(project)} is not part of a city</p>
        <p>Gas City only hands out issues of projects that were added to a city. In a terminal, in the folder of the city:</p>
        <CopyCommand command={shellCommand('gc', 'rig', 'add', folderOf(project))} />
      </Message>
    )
  }
  if (remote) {
    return <Message tone="info">This project is on another computer. BeadSpec+ can show its city, but not send work to it. Run <code className="font-mono text-xs">gc sling</code> on that computer.</Message>
  }
  const found = targets.data
  return (
    <>
      {cities.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">City</legend>
          <div className="space-y-2">
            {cities.map(match => (
              <Choice key={match.city_path} name={name} value={match.city_path} checked={match === city} onChoose={onCity} className="py-2">
                <span className="min-w-0 flex-1"><span className="font-medium">{match.city_name}</span> <span className="text-xs text-(--color-fg-muted)">{match.city_path}</span></span>
              </Choice>
            ))}
          </div>
        </fieldset>
      )}
      {city && targets.error && <Failed error={targets.error} onRetry={() => void targets.refetch()} />}
      {city && !targets.error && !found && <Skeleton className="h-40 w-full rounded-lg" />}
      {city && found && found.info.state !== 'running' && (
        <Message>
          <p className="font-medium text-(--color-fg)">{found.info.city_name} is not running</p>
          <p>Work can be sent once its agents can start. To start the city:</p>
          <CopyCommand command={shellCommand('gc', 'start', folderOf(found.info.city_path))} />
        </Message>
      )}
      {city && found?.info.state === 'running' && (found.targets.length > 0 ? children(found) : (
        <Message>
          <p className="font-medium text-(--color-fg)">No agent works on this project</p>
          <p>{found.info.partial ? `The agents could not be read. ${found.info.problems.join(' ')}` : `The city ${found.info.city_name} has no agents for ${found.rig ?? 'itself'}. Add one in its city.toml.`}</p>
        </Message>
      ))}
    </>
  )
}

function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Message tone="danger" role="alert">
      <p>{errorMessage(error)}</p>
      <Button size="xs" onClick={onRetry}>Try again</Button>
    </Message>
  )
}

function Agents({ targets, target, onChoose }: { targets: DispatchTargets; target: DispatchTarget | undefined; onChoose: (name: string) => void }) {
  const name = useId()
  return (
    <fieldset className="@container" data-tour="city-dispatch-agents">
      <legend className="mb-2 flex w-full flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold">Agent</span>
        <span className="text-xs text-(--color-fg-muted)">City {targets.info.city_name}{targets.rig && `, rig ${targets.rig}`}</span>
      </legend>
      <div className="grid gap-2 @md:grid-cols-2">
        {targets.targets.map(agent => (
          <Choice key={agent.name} name={name} value={agent.name} checked={agent === target} onChoose={onChoose} className="px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate font-medium" title={agent.name}>{agent.name}</span>
                {agent.suspended && <Pill tone="neutral">Paused</Pill>}
              </span>
              <span className="block text-xs text-(--color-fg-muted)">{agent.provider && `${agent.provider}. `}{capacityText(agent)}</span>
            </span>
          </Choice>
        ))}
      </div>
    </fieldset>
  )
}

function Issues({ plan, error, onRetry, chosen, onToggle }: {
  plan: DispatchPlan | undefined; error: unknown; onRetry: () => void; chosen: ReadonlySet<string>; onToggle: (id: string) => void
}) {
  if (error) return <Failed error={error} onRetry={onRetry} />
  if (!plan) return <Skeleton className="h-32 w-full rounded-lg" />
  const of = (state: DispatchIssue['state']) => plan.issues.filter(issue => issue.state === state)
  const leftOut = of('left_out')
  const offered = plan.issues.length - leftOut.length
  const row = (issue: DispatchIssue) => <IssueRow key={issue.id} issue={issue} chosen={chosen} onToggle={onToggle} />
  return (
    <section data-tour="city-dispatch-issues" aria-label="Issues">
      <h3 className="mb-2 font-semibold">Issues</h3>
      {offered === 0 && <Message>None of these issues can be sent now.</Message>}
      {offered > 0 && (
        <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
          {of('ready').map(row)}
          {of('waits').map(row)}
        </ul>
      )}
      {leftOut.length > 0 && (
        <div className="mt-2">
          <Fold summary={`${countIssues(leftOut.length)} not sent`} open={offered === 0}>
            <ul className="divide-y divide-(--color-border)">
              {leftOut.map(issue => (
                <li key={issue.id} className="px-4 py-1.5">
                  <IssueName issue={issue} />
                  <span className="block text-xs text-(--color-fg-muted)">{leftOutText(issue)}</span>
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      )}
      {plan.more > 0 && <p className="mt-2 text-xs text-(--color-fg-muted)">{countIssues(plan.more)} more did not fit in this list. Send them afterwards.</p>}
    </section>
  )
}

const IssueName = ({ issue }: { issue: DispatchIssue }) => (
  <span className="flex min-w-0 items-baseline gap-2">
    <span className="shrink-0 font-mono text-xs text-(--color-fg-muted)">{issue.id}</span>
    <span className="min-w-0 truncate" title={issue.title}>{issue.title}</span>
  </span>
)

function IssueRow({ issue, chosen, onToggle }: { issue: DispatchIssue; chosen: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const when = issue.state === 'waits' ? waitsText(issue, chosen) : 'Can start now'
  return (
    <li>
      <label className="flex cursor-default items-start gap-3 px-4 py-1.5 hover:bg-(--color-surface-hi)">
        <input type="checkbox" checked={chosen.has(issue.id)} onChange={() => onToggle(issue.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" />
        <span className="min-w-0 flex-1">
          <IssueName issue={issue} />
          <span className="block text-xs text-(--color-fg-muted)">{issue.sent_to ? `Sent to ${issue.sent_to} before. ${when}` : when}</span>
        </span>
      </label>
    </li>
  )
}

function Consequences({ target, paused }: { target: DispatchTarget; paused: string | null }) {
  return (
    <div data-tour="city-dispatch-cost" className="space-y-2">
      {paused && <Message tone="warning">{paused}</Message>}
      <Message tone="info">
        <p>{costText(target)}</p>
        <p>{permissionText(target)}</p>
      </Message>
    </div>
  )
}
