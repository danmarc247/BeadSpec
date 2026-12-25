import { Inspect, Operations } from '../operations/Operations'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CityMail, MailRow } from '../../../bindings'
import { useViewFilters } from '../../../hooks/useViewFilters'
import type { ViewFilters } from '../../../lib/view-filters'
import { cn } from '../../../lib/cn'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { groupRepeated, timesText, type Repeated } from '../../../lib/gas-city/repeated'
import { NoMatches } from '../../filters/NoMatches'
import { ViewFilterBar } from '../../filters/ViewFilterBar'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { useCityControls } from '../control/controls'
import { Nothing } from '../shared/Panel'
import { Term } from '../shared/Term'
import { GAS_CITY_KEY, useMail } from '../useGasCity'
import { PlainButton } from '../shared/PlainButton'
import { CommandAction } from '../../cli/CommandAction'
import { useCityPlace } from '../shared/cityContext'
import { AnswerMail } from './AnswerMail'
import { WriteMail } from './WriteMail'

export function MailTab() {
  const query = useMail()
  return (
    <CitySection query={query} needs="city" what="mail">
      {data => <Mailbox data={data} />}
    </CitySection>
  )
}

const person = (name: string) => name === 'human' ? 'you' : name

const mailFilters: ViewFilters<MailRow> = {
  noun: ['message', 'messages'],
  text: message => [message.subject, message.body, message.from, message.to],
  filters: [
    {
      id: 'unread',
      label: 'Read status',
      kind: 'yes-no',
      yes: 'Unread',
      no: 'Read',
      value: message => !message.read,
    },
    {
      id: 'from',
      label: 'From',
      kind: 'choice',
      value: message => person(message.from),
    },
  ],
}

function Mailbox({ data }: { data: CityMail }) {
  const { canChange } = useCityControls()
  const place = useCityPlace()
  const client = useQueryClient()
  const [isWriting, setWriting] = useState(false)
  const [box, setBox] = useState<'yours' | 'agents'>('yours')
  const [selectedKey, select] = useState<string | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const inBox = useMemo(() => data.messages.filter(message => message.for_you === (box === 'yours')), [data.messages, box])
  const view = useViewFilters('gas-city-mail', mailFilters, inBox)
  const found = view.rows
  const groups = groupRepeated(found, ({ from, to, subject, created_at, bead }) => ({ between: [from, to], subject, at: created_at, id: bead.id }))
  const selected: Repeated<MailRow> | undefined = groups.find(group => group.key === selectedKey) ?? groups[0]
  const canArchive = canChange && box === 'yours'
  const ids = picked ? groups.filter(group => picked.has(group.key)).flatMap(({ newest, earlier }) => [newest, ...earlier].map(({ bead }) => bead.id)) : []
  const unreadIds = data.messages.filter(message => !message.read && ids.includes(message.bead.id))
  const toggle = (key: string) => {
    const next = new Set(picked)
    if (!next.delete(key)) next.add(key)
    setPicked(next)
  }
  const unread = data.messages.filter(message => message.for_you && !message.read).length
  const boxes = [
    { id: 'yours', label: unread > 0 ? `For you (${unread} unread)` : 'For you' },
    { id: 'agents', label: 'From you and between agents' },
  ] as const
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Mailbox" className="flex flex-wrap gap-1">
          {(data.only_yours ? boxes.slice(0, 1) : boxes).map(({ id, label }) => (
            <Button key={id} size="sm" variant={box === id ? 'secondary' : 'ghost'} aria-pressed={box === id} onClick={() => { setBox(id); select(null); setPicked(null) }}>{label}</Button>
          ))}
        </div>
        <div className="flex items-center justify-end gap-2">
          {canArchive && groups.length > 0 && <Button size="sm" className="shrink-0" aria-pressed={picked !== null} onClick={() => setPicked(picked ? null : new Set())}>Select</Button>}
          {canChange && <Button size="sm" className="shrink-0" leadingIcon={<Icon name="Pencil" size="sm" />} onClick={() => setWriting(true)}>Write a message</Button>}
        </div>
      </div>
      <ViewFilterBar view={view} className="rounded-md border border-(--color-border) bg-(--color-surface) px-3 py-2" />
      {picked && canArchive && (
        <div role="group" aria-label="Selected messages" className="flex flex-wrap items-center gap-2 text-sm">
          <span role="status">{ids.length === 1 ? '1 message selected' : `${ids.length} messages selected`}</span>
          <Button size="sm" onClick={() => setPicked(new Set(groups.map(({ key }) => key)))}>Select all</Button>
          <CommandAction
            program="gc" command="mail archive" place={place} preset={{ args: { id: ids.join('\n') } }} disabled={ids.length === 0}
            intro={<p>{ids.length === 1 ? 'The message leaves' : `${ids.length} messages leave`} the mailbox and cannot be brought back here. Archived mail is kept as closed beads. {unreadIds.length > 0 && `${unreadIds.length} of them ${unreadIds.length === 1 ? 'is' : 'are'} unread.`}</p>}
            onDone={() => { void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] }) }}
          >
            Archive selected…
          </CommandAction>
        </div>
      )}
      {isWriting && <WriteMail onClose={() => setWriting(false)} />}
      {data.only_yours && <p className="text-xs text-(--color-fg-muted)">While the city is off, only unread mail for you can be read.</p>}
      <Truncated shown={data.messages.length} total={data.total} what="messages" />
      {!selected
        ? !data.info.needs_details && (
          <Card>
            {view.isFiltered
              ? <NoMatches view={view} />
              : <Nothing icon="Mail">{box === 'yours' ? 'No mail for you. Agents write here when they need a decision.' : 'Agents have not written to each other yet.'}</Nothing>}
          </Card>
        )
        : (
          <Card className="grid min-h-64 overflow-hidden @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <ul aria-label="Messages" className="max-h-[60vh] divide-y divide-(--color-border) overflow-y-auto border-(--color-border) @max-md:border-b @md:border-r">
              {groups.map(group => (
                <li key={group.key} className={cn(picked && 'flex items-start')}>
                  {picked && canArchive && <input type="checkbox" aria-label={`Select ${group.newest.subject}`} checked={picked.has(group.key)} onChange={() => toggle(group.key)} className="ml-3 mr-1 mt-3.5 h-4 w-4 shrink-0 accent-(--color-accent)" />}
                  <div className="min-w-0 flex-1"><MessageRow group={group} selected={group === selected} onSelect={() => select(group.key)} /></div>
                </li>
              ))}
            </ul>
            <Message key={selected.key} group={selected} />
          </Card>
        )}
    </>
  )
}

function MessageRow({ group: { newest: message, earlier }, selected, onSelect }: { group: Repeated<MailRow>; selected: boolean; onSelect: () => void }) {
  const isRead = message.read && earlier.every(({ read }) => read)
  return (
    <PlainButton
      aria-current={selected || undefined}
      onClick={onSelect}
      className={cn('block w-full rounded-none px-4 py-3 text-left text-sm -outline-offset-2 transition-colors', selected ? 'bg-(--color-accent)/10' : 'hover:bg-(--color-surface-hi)')}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className={cn('min-w-0 truncate', isRead ? 'text-(--color-fg-muted)' : 'font-semibold')}>
          {!isRead && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-(--color-accent)"><span className="sr-only">Unread. </span></span>}
          {message.subject}
        </span>
        {message.created_at && <span className="shrink-0 text-xs text-(--color-fg-muted)">{formatRelative(message.created_at)}</span>}
      </span>
      <span className="mt-0.5 block truncate text-xs text-(--color-fg-muted)">{person(message.from)} to {person(message.to)}{earlier.length > 0 && `, ${timesText(earlier.length + 1)}`}</span>
    </PlainButton>
  )
}

function Message({ group: { newest: message, earlier } }: { group: Repeated<MailRow> }) {
  const unread = [message, ...earlier].filter(({ read }) => !read)
  return (
    <article className="flex min-w-0 flex-col gap-4 p-5 text-sm">
      <header>
        <h3 className="break-words text-base font-semibold">{message.subject}</h3>
        <p className="mt-1 text-xs text-(--color-fg-muted)">
          From {person(message.from)} to {person(message.to)}{message.created_at && `, ${formatAbsolute(message.created_at, { includeTime: true })}`}
        </p>
      </header>
      <p className="flex-1 whitespace-pre-wrap break-words">{message.body || 'This message has no text.'}</p>
      {earlier.length > 0 && (
        <details>
          <summary className="cursor-pointer text-(--color-fg-muted)">{earlier.length === 1 ? 'The same message from before' : `The same message from before, ${timesText(earlier.length)}`}</summary>
          <ul className="mt-2 divide-y divide-(--color-border) border-y border-(--color-border)">
            {earlier.map(({ bead, body, created_at }) => (
              <li key={bead.id} className="py-3">
                {created_at && <p className="mb-1 text-xs text-(--color-fg-muted)">{formatAbsolute(created_at, { includeTime: true })}</p>}
                <p className="whitespace-pre-wrap break-words">{body || 'This message has no text.'}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      <footer className="space-y-3 border-t border-(--color-border) pt-4">
        <Inspect report="thread" subject={message.bead.id} />
        {message.for_you && <Operations id={message.bead.id} options={['archive_mail', 'delete_mail']} />}
        {message.for_you && <AnswerMail message={message} unread={unread} />}
        <p className="flex items-center gap-2 text-xs text-(--color-fg-muted)">
          <Term id="mail">Mail</Term> is stored as a bead: <BeadButton bead={{ ...message.bead, title: null }} />
        </p>
      </footer>
    </article>
  )
}
