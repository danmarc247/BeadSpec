import type { LoopRow, WaitRow } from '../../../bindings'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { CommandAction } from '../../cli/CommandAction'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { useCity, useCityPlace } from '../shared/cityContext'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { Pill } from '../shared/StatePill'
import { useLoops, useWaits } from '../useGasCity'
import { endText, isEnded, isOpenWait, loopState, roundText, waitState } from './waitText'

export function WaitsTab() {
  const { city } = useCity()
  if (city.state !== 'running') return <Nothing icon="CircleHelp">Waits and loops can be read from a running city on this computer.</Nothing>
  return <><Waits /><Loops /></>
}

function Waits() {
  const query = useWaits()
  return (
    <CitySection query={query} what="the waits">
      {data => {
        const open = data.waits.filter(isOpenWait)
        const ended = data.waits.filter(wait => !isOpenWait(wait))
        return (
          <Panel title="Session waits" icon="Clock">
            <p className="px-4 pt-3 text-sm text-(--color-fg-muted)">Sessions resume when the issues they wait for are closed or a reminder is due.</p>
            {open.length === 0
              ? <Nothing icon="Clock">{data.info.partial ? 'The waits could not be read.' : 'No session is waiting.'}</Nothing>
              : <ul className="divide-y divide-(--color-border)">{open.map(wait => <Wait key={wait.id} wait={wait} />)}</ul>}
            {ended.length > 0 && (
              <div className="p-3">
                <Fold summary={`${ended.length} ended ${ended.length === 1 ? 'wait' : 'waits'}`}>
                  <ul className="divide-y divide-(--color-border)">{ended.map(wait => <Wait key={wait.id} wait={wait} />)}</ul>
                </Fold>
              </div>
            )}
            <div className="px-4 pb-3"><Truncated shown={data.waits.length} total={data.total} what="waits" /></div>
          </Panel>
        )
      }}
    </CitySection>
  )
}

function Wait({ wait }: { wait: WaitRow }) {
  const place = useCityPlace()
  const name = wait.session ?? wait.session_id ?? wait.id
  const { label, tone } = waitState(wait.state)
  const preset = { args: { 'wait-id': wait.id } }
  return (
    <li className="space-y-1.5 px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words font-medium">{name}</p>
        <Pill tone={tone}>{label}</Pill>
      </div>
      {wait.note && <p className="break-words">{wait.note}</p>}
      {wait.issues.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-(--color-fg-muted)">{wait.issues.length === 1 ? 'Waits for' : wait.any ? 'Waits for one of' : 'Waits for all of'}</span>
          {wait.issues.map(bead => <BeadButton key={bead.id} bead={bead} />)}
        </div>
      )}
      <p className="text-xs text-(--color-fg-muted)">
        {wait.created_at && `Since ${formatRelative(wait.created_at)}`}
        {wait.expires_at && `, ends ${formatAbsolute(wait.expires_at, { includeTime: true })}`}
      </p>
      {isOpenWait(wait) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {wait.state === 'pending' && (
            <CommandAction program="gc" command="wait ready" place={place} preset={preset} aria-label={`Continue now… ${name}`}
              intro={<p>{name} stops waiting and continues, also when the issues are still open. The agent uses your account and can cost money.</p>}>
              Continue now…
            </CommandAction>
          )}
          <CommandAction program="gc" command="wait cancel" place={place} preset={preset} variant="ghost" aria-label={`Cancel wait… ${name}`}
            intro={<p>The wait is deleted. {name} is no longer woken when the issues are closed, so it sleeps until it is woken in another way.</p>}>
            Cancel wait…
          </CommandAction>
        </div>
      )}
    </li>
  )
}

function Loops() {
  const { openTab } = useCity()
  const query = useLoops()
  return (
    <CitySection query={query} what="the loops">
      {data => {
        const running = data.loops.filter(loop => !isEnded(loop))
        const ended = data.loops.filter(isEnded)
        return (
          <Panel title="Loops" icon="RefreshCw">
            <p className="px-4 pt-3 text-sm text-(--color-fg-muted)">
              A loop repeats a formula until its check passes or it reaches its iteration limit. A new loop is started under{' '}
              <PlainButton className="text-(--color-accent-text) underline" onClick={() => openTab('agents')}>Agents</PlainButton>.
            </p>
            {running.length === 0
              ? <Nothing icon="RefreshCw">{data.info.partial && data.loops.length === 0 ? 'The loops could not be read.' : 'No loop is running.'}</Nothing>
              : <ul className="divide-y divide-(--color-border)">{running.map(loop => <Loop key={loop.bead.id} loop={loop} />)}</ul>}
            {ended.length > 0 && (
              <section aria-label="Ended loops" className="border-t border-(--color-border)">
                <h4 className="px-4 pt-3 text-xs font-medium text-(--color-fg-muted)">Ended loops</h4>
                <ul className="divide-y divide-(--color-border)">{ended.map(loop => <Loop key={loop.bead.id} loop={loop} />)}</ul>
              </section>
            )}
            <div className="px-4 pb-3"><Truncated shown={data.loops.length} total={data.total} what="loops" /></div>
          </Panel>
        )
      }}
    </CitySection>
  )
}

function Loop({ loop }: { loop: LoopRow }) {
  const { label, tone } = loopState(loop)
  const place = { ...useCityPlace(), rig: loop.rig }
  const name = loop.bead.title ?? loop.bead.id
  const action = { program: 'gc', place, preset: { args: { 'bead-id': loop.bead.id } } } as const
  const facts = [roundText(loop.iteration), loop.formula && `Formula ${loop.formula}`, loop.target && `Agent ${loop.target}`, loop.gate && `Check: ${loop.gate}`]
  const cost = `${loop.target ?? 'An agent'} uses your account for every iteration, which can cost money.`
  return (
    <li className="space-y-1.5 px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <BeadButton bead={loop.bead} className="font-medium" />
        <Pill tone={tone}>{label}</Pill>
      </div>
      <p className="text-xs text-(--color-fg-muted)">{facts.filter(Boolean).join(' · ')}</p>
      {isEnded(loop) && <p className="text-(--color-fg-muted)">{endText(loop.reason)}</p>}
      {loop.retry_of && <p className="text-xs text-(--color-fg-muted)">It repeats the ended loop {loop.retry_of}.</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        {isEnded(loop) ? (
          <CommandAction {...action} command="converge retry" fields={['max-iterations']} aria-label={`Retry… ${name}`}
            intro={<p>This starts a new loop with the same formula, inputs and check. {cost} Without a number, it has the same limit as before.</p>}>
            Retry…
          </CommandAction>
        ) : (
          <>
            {loop.state === 'waiting_manual' && (
              <>
                <CommandAction {...action} command="converge approve" variant="primary" aria-label={`Approve… ${name}`} intro={<p>The result is accepted and the loop ends.</p>}>Approve…</CommandAction>
                <CommandAction {...action} command="converge iterate" aria-label={`Run next iteration… ${name}`} intro={<p>The formula runs once more. {cost}</p>}>Run next iteration…</CommandAction>
              </>
            )}
            {loop.gate && loop.gate !== 'manual' && (
              <CommandAction {...action} command="converge test-gate" variant="ghost" aria-label={`Test the check… ${name}`}
                intro={<p>The check script of the loop runs once on this computer. The loop does not go on because of it.</p>}>
                Test the check…
              </CommandAction>
            )}
            <CommandAction {...action} command="converge stop" variant="ghost" aria-label={`Stop loop… ${name}`} intro={<p>The loop ends without a result. An ended loop can be retried.</p>}>Stop loop…</CommandAction>
          </>
        )}
      </div>
    </li>
  )
}
