import { useState } from 'react'
import type { CityMail, MailRow } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { matches } from '../shared/matches'
import { Nothing } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { Term } from '../shared/Term'
import { useCity } from '../shared/cityContext'
import { useMail } from '../useGasCity'
import { PlainButton } from '../shared/PlainButton'

export function MailTab() {
  const query = useMail()
  return (
    <CitySection query={query} needs="city" what="mail">
      {data => <Mailbox data={data} />}
    </CitySection>
  )
}

const person = (name: string) => name === 'human' ? 'you' : name

function Mailbox({ data }: { data: CityMail }) {
  const [box, setBox] = useState<'yours' | 'agents'>('yours')
  const [search, setSearch] = useState('')
  const [selectedId, select] = useState<string | null>(null)
  const inBox = data.messages.filter(message => message.for_you === (box === 'yours'))
  const found = inBox.filter(message => matches(search, message.subject, message.body, message.from, message.to))
  const selected: MailRow | undefined = found.find(message => message.bead.id === selectedId) ?? found[0]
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
            <Button key={id} size="sm" variant={box === id ? 'secondary' : 'ghost'} aria-pressed={box === id} onClick={() => { setBox(id); select(null) }}>{label}</Button>
          ))}
        </div>
        <SearchField label="Search mail" value={search} onChange={setSearch} />
      </div>
      {data.only_yours && <p className="text-xs text-(--color-fg-muted)">While the city is off, only unread mail for you can be read.</p>}
      <Truncated shown={data.messages.length} total={data.total} what="messages" />
      {!selected
        ? !data.info.needs_details && (
          <Card>
            <Nothing icon="Mail">{search ? 'No mail matches your search.' : box === 'yours' ? 'No mail for you. Agents write here when they need a decision.' : 'Agents have not written to each other yet.'}</Nothing>
          </Card>
        )
        : (
          <Card className="grid min-h-64 overflow-hidden @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <ul aria-label="Messages" className="max-h-[60vh] divide-y divide-(--color-border) overflow-y-auto border-(--color-border) @max-md:border-b @md:border-r">
              {found.map(message => (
                <li key={message.bead.id}>
                  <MessageRow message={message} selected={message === selected} onSelect={() => select(message.bead.id)} />
                </li>
              ))}
            </ul>
            <Message message={selected} />
          </Card>
        )}
    </>
  )
}

function MessageRow({ message, selected, onSelect }: { message: MailRow; selected: boolean; onSelect: () => void }) {
  return (
    <PlainButton
      aria-current={selected || undefined}
      onClick={onSelect}
      className={cn('block w-full rounded-none px-4 py-3 text-left text-sm -outline-offset-2 transition-colors', selected ? 'bg-(--color-accent)/10' : 'hover:bg-(--color-surface-hi)')}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className={cn('min-w-0 truncate', message.read ? 'text-(--color-fg-muted)' : 'font-semibold')}>
          {!message.read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-(--color-accent)"><span className="sr-only">Unread. </span></span>}
          {message.subject}
        </span>
        {message.created_at && <span className="shrink-0 text-xs text-(--color-fg-muted)">{formatRelative(message.created_at)}</span>}
      </span>
      <span className="mt-0.5 block truncate text-xs text-(--color-fg-muted)">{person(message.from)} to {person(message.to)}</span>
    </PlainButton>
  )
}

function Message({ message }: { message: MailRow }) {
  const { city } = useCity()
  const id = message.bead.id
  return (
    <article className="flex min-w-0 flex-col gap-4 p-5 text-sm">
      <header>
        <h3 className="break-words text-base font-semibold">{message.subject}</h3>
        <p className="mt-1 text-xs text-(--color-fg-muted)">
          From {person(message.from)} to {person(message.to)}{message.created_at && `, ${formatAbsolute(message.created_at, { includeTime: true })}`}
        </p>
      </header>
      <p className="flex-1 whitespace-pre-wrap break-words">{message.body || 'This message has no text.'}</p>
      <footer className="space-y-3 border-t border-(--color-border) pt-4">
        {message.for_you && <CopyCommand label="Answer from a terminal" command={gcCommand(city.path, 'mail', 'reply', id, '-m', 'Your answer')} />}
        {message.for_you && !message.read && <CopyCommand label="Mark as read" command={gcCommand(city.path, 'mail', 'read', id)} />}
        <p className="flex items-center gap-2 text-xs text-(--color-fg-muted)">
          <Term id="mail">Mail</Term> is stored as a bead: <BeadButton bead={{ ...message.bead, title: null }} />
        </p>
      </footer>
    </article>
  )
}
