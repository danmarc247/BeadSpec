import { useId, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SessionLook, SessionRow, SessionTurn } from '../../../bindings'
import { useSetAppState } from '../../../contexts/HashStateContext'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { errorMessage } from '../../../lib/errorMessage'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { useTextDraft } from '../../../stores/textDrafts'
import { TextBox } from '../../needs-you/TextBox'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { Tabs } from '../../ui/Tabs'
import { CommandDialog } from '../../cli/CommandAction'
import { MenuItem } from '../../ui/Menu'
import { ActionMenu } from '../control/ActionButtons'
import { nameOf, sessionActions } from '../control/cityActions'
import { costs } from '../providers/providerText'
import { BeadButton } from '../shared/BeadButton'
import { useCity, useCityPlace } from '../shared/cityContext'
import { Nothing } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { useCityStream } from '../useCityStream'
import { GAS_CITY_KEY } from '../useGasCity'
import { outcomeText, sessionState, settingsText, speaker, writeHint } from './sessionText'
import { Helpers, useHelpers } from './Helpers'
import { SessionTerminal } from './SessionTerminal'
import { useStickToEnd } from './useStickToEnd'

/** Often enough to follow an agent. Only while the dialog is open. */
const LIVE_POLL_MS = 5_000
const ASLEEP_POLL_MS = 30_000

/** What an agent does right now: its conversation, its terminal, and a line to write to it. */
export function SessionDialog({ opened, onClose }: { opened: SessionRow; onClose: () => void }) {
  const { city } = useCity()
  const place = useCityPlace()
  const client = useQueryClient()
  const [isStartingOver, setStartingOver] = useState(false)
  const [pages, setPages] = useState(1)
  const helpers = useHelpers(opened.id)
  const { data: look, error, refetch, dataUpdatedAt, isPlaceholderData } = useQuery({
    queryKey: [GAS_CITY_KEY, 'session', city.path, opened.id, pages],
    queryFn: () => unwrap(commands.lookAtSession(city.path, opened.id, pages)),
    refetchInterval: query => query.state.data?.session.live === false ? ASLEEP_POLL_MS : LIVE_POLL_MS,
    placeholderData: keepPreviousData, staleTime: 0, retry: false,
  })
  const session = look?.session ?? opened
  // The transcript stream does not include terminal output. Retain the
  // existing screen snapshot interval even on a connected stream.
  const live = useCityStream(opened.id, session.live === true && session.state !== 'closed', refetch)
  // The list knows the title of the bead, the session only its ID.
  const bead = session.active_bead?.id === opened.active_bead?.id ? opened.active_bead : session.active_bead
  const { label, tone } = sessionState(look ?? { session: opened, is_busy: null })
  const settings = settingsText(look ?? { session: opened, model: null, effort: null, permission_mode: null })
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content
        size="wide" className="h-[85vh]" data-tour="gas-city-session-view" aria-describedby={undefined}
        onOpenAutoFocus={event => {
          // Not the menu: its tooltip would cover the head, and take the first Escape.
          event.preventDefault()
          ;(event.currentTarget as HTMLElement).focus()
        }}
      >
        <div className="shrink-0 border-b border-(--color-border) px-5 pb-3 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              <Dialog.Header className="min-w-0 truncate border-0 p-0">{nameOf(session)}</Dialog.Header>
              <Pill tone={tone}>{label}</Pill>
              {live && <span className="text-xs text-(--color-fg-muted)">Live updates</span>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <ActionMenu label="More for this session" actions={sessionActions(city.path, session, look?.is_busy === true)}>
                {session.state !== 'closed' && <MenuItem icon="History" onSelect={() => setStartingOver(true)}>Start over…</MenuItem>}
              </ActionMenu>
              <Button size="sm" onClick={onClose}>Close</Button>
            </div>
          </div>
          {bead && <p className="mt-1.5 flex min-w-0 text-sm"><BeadButton bead={bead} /></p>}
          {settings && <p className="mt-1 break-words text-xs text-(--color-fg-muted)">{settings}</p>}
        </div>
        {!look
          ? error
            ? <ErrorState title="The session could not be read" description={errorMessage(error)} retry={() => void refetch()} />
            : <div role="status" aria-label="Reading the session" className="flex-1 space-y-3 p-5"><Skeleton className="h-16 w-full" /><Skeleton className="h-24 w-full" /></div>
          : (
            <>
              <Look look={look} name={nameOf(session)} updatedAt={dataUpdatedAt} helpers={helpers} isReadingOlder={isPlaceholderData} onOlder={() => setPages(pages + 1)} />
              {(error || look.problems.length > 0) && (
                <p role="alert" className="shrink-0 break-words border-t border-(--color-border) px-5 py-2 text-xs text-(--color-danger-fg)">
                  {error ? `Not up to date: ${errorMessage(error)}` : look.problems.join(' ')}
                </p>
              )}
              {session.state !== 'closed' && <Writer look={look} onSent={() => void refetch()} onLeave={onClose} />}
            </>
          )}
      </Dialog.Content>
      {isStartingOver && (
        <CommandDialog
          program="gc" command="session reset" place={place} preset={{ args: { 'session-id-or-alias': session.id } }}
          intro={<p>{nameOf(session)} stops at once and starts again with a new, empty conversation. It no longer knows what was said before. Its name, its issue, and its finished work stay. {costs(session.provider)}</p>}
          onDone={() => void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })}
          onClose={() => setStartingOver(false)}
        />
      )}
    </Dialog.Root>
  )
}

interface LookProps { look: SessionLook; name: string; updatedAt: number; helpers: readonly string[]; isReadingOlder: boolean; onOlder: () => void }

function Look({ look, name, updatedAt, helpers, isReadingOlder, onOlder }: LookProps) {
  return (
    <Tabs.Root defaultValue="conversation" className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center px-5">
        <Tabs.List aria-label="Session" className="border-b-0">
          <Tabs.Trigger value="conversation">Conversation</Tabs.Trigger>
          <Tabs.Trigger value="screen">Terminal</Tabs.Trigger>
          {helpers.length > 0 && <Tabs.Trigger value="helpers">Helpers ({helpers.length})</Tabs.Trigger>}
        </Tabs.List>
        <span className={cn('ml-auto text-xs tabular-nums text-(--color-fg-muted)', helpers.length > 0 && 'hidden @md:inline')}>{new Date(updatedAt).toLocaleTimeString()}</span>
      </div>
      <Tabs.Content value="conversation" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <Turns turns={look.turns} name={name} older={look.truncated ? <Button size="sm" loading={isReadingOlder} onClick={onOlder}>Show older messages</Button> : null} />
      </Tabs.Content>
      {helpers.length > 0 && (
        <Tabs.Content value="helpers" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <Helpers session={look.session.id} helpers={helpers}>{(turns, helper) => <Turns key={helper} turns={turns} name={helper} />}</Helpers>
        </Tabs.Content>
      )}
      <Tabs.Content value="screen" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        {look.screen ? <Screen text={look.screen} /> : <Nothing icon="Moon">Nothing to see. The terminal of this agent is closed while it sleeps.</Nothing>}
        <div className="shrink-0 px-5 py-3">
          <SessionTerminal session={look.session} />
        </div>
      </Tabs.Content>
    </Tabs.Root>
  )
}

function Screen({ text }: { text: string }) {
  const end = useStickToEnd<HTMLPreElement>(text)
  return (
    // Scrolling needs the focus.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <pre {...end} tabIndex={0} aria-label="Terminal" className="min-h-0 flex-1 select-text overflow-auto whitespace-pre-wrap bg-(--color-bg) px-5 py-3 font-mono text-xs text-(--color-fg) -outline-offset-2 [overflow-wrap:anywhere]">{text}</pre>
  )
}

function Turns({ turns, older, name }: { turns: SessionTurn[]; older?: ReactNode; name: string }) {
  const last = turns[turns.length - 1]
  const end = useStickToEnd<HTMLDivElement>(`${turns.length} ${last?.text.length}`)
  if (turns.length === 0) return older ? <div className="p-5">{older}</div> : <Nothing icon="MessageSquare">Nothing was said in this conversation yet.</Nothing>
  // gc gives turns no ID, and several can have the same time.
  const seen = new Map<string, number>()
  const keyOf = ({ at, role }: SessionTurn) => {
    const key = `${at} ${role}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
    return `${key} ${seen.get(key)}`
  }
  return (
    // Scrolling needs the focus.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div {...end} tabIndex={0} role="log" aria-label="Conversation" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm -outline-offset-2">
      {older}
      {turns.map(turn => <Turn key={keyOf(turn)} turn={turn} name={name} />)}
    </div>
  )
}

/** Longer texts are folded: the instructions an agent starts with fill several screens. */
const LONG = 900

function Turn({ turn, name }: { turn: SessionTurn; name: string }) {
  const [isOpen, setOpen] = useState(false)
  const isLong = turn.text.length > LONG
  return (
    <article className={cn('border-l-2 pl-3', turn.role === 'user' ? 'border-(--color-border-strong)' : 'border-(--color-info)/60')}>
      <p className="mb-0.5 text-xs text-(--color-fg-muted)">
        <span className="font-medium text-(--color-fg)">{speaker(turn, name)}</span>
        {turn.at && <>{' '}<time dateTime={turn.at} title={formatAbsolute(turn.at, { includeTime: true })}>{formatRelative(turn.at)}</time></>}
      </p>
      <p className="select-text whitespace-pre-wrap text-(--color-fg) [overflow-wrap:anywhere]">{isLong && !isOpen ? `${turn.text.slice(0, LONG).trimEnd()}…` : turn.text}</p>
      {isLong && <Button variant="link" size="xs" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Show less' : 'Show all'}</Button>}
    </article>
  )
}

function Writer({ look: { session, is_busy: isBusy }, onSent, onLeave }: { look: SessionLook; onSent: () => void; onLeave: () => void }) {
  const { city } = useCity()
  const client = useQueryClient()
  const setState = useSetAppState()
  const interruptId = useId()
  const [text, setText] = useTextDraft(`session\n${city.path}\n${session.id}`)
  const [interrupt, setInterrupt] = useState(false)
  const [isSending, setSending] = useState(false)
  const [result, setResult] = useState<{ text: string; isProblem: boolean } | null>(null)

  if (session.waiting_for) {
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-(--color-border) px-5 py-3.5 text-sm">
        <Icon name="MessageCircleQuestion" className="text-(--color-warning)" />
        <p className="min-w-0 flex-1 basis-60">The agent asks for permission and does nothing else until it has an answer.</p>
        <Button variant="primary" onClick={() => { onLeave(); setState({ view: 'needs-you' }) }}>Answer in Needs you</Button>
      </div>
    )
  }

  const canInterrupt = session.live && isBusy === true
  const send = async () => {
    const message = text.trim()
    if (!message || isSending) return
    setSending(true)
    setResult(null)
    try {
      const outcome = await unwrap(commands.writeToSession(city.path, session.id, message, canInterrupt && interrupt))
      if (outcome === 'sent') {
        setText('')
        setInterrupt(false)
        setResult({ text: 'Sent. It shows in the conversation once the agent has read it.', isProblem: false })
        void client.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'agents'] })
      } else setResult({ text: outcomeText(outcome), isProblem: true })
      onSent()
    } catch (error) {
      setResult({ text: errorMessage(error), isProblem: true })
    }
    setSending(false)
  }
  return (
    <div className="shrink-0 space-y-2 border-t border-(--color-border) px-5 py-3.5">
      <TextBox label={`Write to ${nameOf(session)}`} value={text} readOnly={isSending} rows={2} onChange={setText} onSend={() => void send()} sends="send" />
      {canInterrupt && (
        <label htmlFor={interruptId} className="flex items-center gap-2 text-sm">
          <input id={interruptId} type="checkbox" checked={interrupt} onChange={event => setInterrupt(event.target.checked)} className="h-4 w-4 accent-(--color-accent)" />
          Interrupt what it does now
        </label>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-60 text-xs text-(--color-fg-muted)">{writeHint(session)}</p>
        <Button variant="primary" leadingIcon={<Icon name="Send" size="sm" />} disabled={!text.trim()} loading={isSending} onClick={() => void send()}>Send</Button>
      </div>
      <p role={result?.isProblem ? 'alert' : 'status'} className={cn('break-words text-xs empty:hidden', result?.isProblem ? 'text-(--color-danger-fg)' : 'text-(--color-fg-muted)')}>{result?.text}</p>
    </div>
  )
}
