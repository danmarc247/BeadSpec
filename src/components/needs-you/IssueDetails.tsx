import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { IssueChange } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { dayAfter, dueChoices } from '../../lib/issueChanges'
import type { NeedItem } from '../../lib/needs-you/items'
import { useTextDraft } from '../../stores/textDrafts'
import { MarkdownView } from '../markdown/MarkdownView'
import { DayChoices } from '../shared/DayChoices'
import { Button } from '../ui/Button'
import { Popover } from '../ui/Popover'
import { Conversation } from './Conversation'
import { ActionError, DetailLayout, OpenIssueButton, ViewOnlyNote, type DetailProps } from './NeedDetail'
import { PutOffMenu } from './PutOffMenu'
import { TextBox } from './TextBox'
import { draftKey } from './useNeedActions'

type IssueItem = Extract<NeedItem, { kind: 'reply' | 'quiet' | 'blocked' | 'circle' | 'due' | 'overdue' | 'finished' | 'mentioned' }>

/** What is going on, and what each button changes, in plain words. */
const EXPLAIN: Record<IssueItem['kind'], string> = {
  reply: 'There is a new comment after your last one.',
  quiet: 'This was started, but nothing has changed since. Ask how it is going, or open it for others.',
  blocked: 'Work on this has stopped, and no other issue is named as the reason. Say what is missing, or let the work go on.',
  circle: 'None of these can start, because each waits for another. Open one and remove the dependency that is not needed.',
  due: 'You can take it up again, or put it off once more.',
  overdue: 'The due date has passed. Choose a new one, or open the issue to see what is missing.',
  finished: 'Everything inside is done. If nothing is missing, close it.',
  mentioned: 'A commit names this issue. If that finished the work, close it.',
}

export function IssueDetail({ item, project, actions }: DetailProps<IssueItem>) {
  const id = item.issueId ?? ''
  const [text, setText] = useTextDraft(draftKey(project, id))
  const isBusy = actions.running !== null
  const name = actions.running?.key === item.key ? actions.running.name : null
  const { isViewOnly, webEditor } = actions
  const canWrite = !isViewOnly && (item.kind === 'reply' || item.kind === 'quiet' || item.kind === 'blocked')
  const send = () => { if (text.trim() && !isBusy) void actions.comment(item, id, text.trim()) }

  const change = (what: IssueChange) => () => void actions.change(item, id, what)
  const button = (label: string, what: IssueChange, isMain = false) => (
    <Button variant={isMain ? 'primary' : 'secondary'} disabled={isBusy} loading={name === what.kind} onClick={change(what)}>{label}</Button>
  )
  const close = button('Close issue', { kind: 'close', reason: null, force: false }, true)
  const own: Record<IssueItem['kind'], ReactNode> = {
    reply: <Button disabled={isBusy} onClick={() => actions.hide(item, 'Marked as read.')}>Mark as read</Button>,
    quiet: button('Open it for others', { kind: 'release' }),
    blocked: button('Let work go on', { kind: 'status', status: 'open' }),
    circle: null,
    due: button('Take it up again', { kind: 'status', status: 'open' }, true),
    overdue: <NewDueDate disabled={isBusy} loading={name === 'edit'} onChoose={value => change({ kind: 'edit', field: 'due', value })()} />,
    finished: close,
    mentioned: close,
  }

  return (
    <DetailLayout footer={
      <>
        {canWrite && (
          <TextBox
            label={item.kind === 'reply' ? 'Your reply' : 'Comment'} value={text} readOnly={isBusy} onChange={setText}
            onSend={send} sends={item.kind === 'reply' ? 'send the reply' : 'add the comment'}
          />
        )}
        {isViewOnly && <ViewOnlyNote />}
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && <Button variant="primary" disabled={!text.trim() || isBusy} loading={name === 'comment'} onClick={send}>{item.kind === 'reply' ? 'Send reply' : 'Add comment'}</Button>}
          {/* Marking a reply as read only changes this list. */}
          {((!isViewOnly && !webEditor) || item.kind === 'reply') && own[item.kind]}
          {!isViewOnly && !webEditor && item.kind !== 'reply' && item.kind !== 'circle' && item.kind !== 'mentioned' && (
            <PutOffMenu disabled={isBusy} loading={name === 'put_off'} onChoose={until => change({ kind: 'put_off', until })()} />
          )}
          {(item.kind === 'finished' || item.kind === 'mentioned' || item.kind === 'circle') && (
            <Button variant="ghost" disabled={isBusy} onClick={() => actions.hide(item, 'Hidden until something changes.')}>Leave it for now</Button>
          )}
        </div>
      </>
    }>
      <p>{EXPLAIN[item.kind]}</p>
      {item.kind === 'circle' && <Circle item={item} />}
      <Description project={project} id={id} />
      <Conversation project={project} id={id} />
      {item.kind !== 'circle' && <OpenIssueButton id={id} />}
    </DetailLayout>
  )
}

function NewDueDate({ disabled, loading, onChoose }: { disabled: boolean; loading: boolean; onChoose: (day: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="primary" disabled={disabled} loading={loading}>New due date…</Button>
      </Popover.Trigger>
      {open && (
        <DayChoices
          label="New due date" align="start" choices={dueChoices} min={dayAfter(new Date(), 0)} confirm="Set"
          onChoose={day => { setOpen(false); onChoose(day) }}
        />
      )}
    </Popover.Root>
  )
}

function Circle({ item }: { item: Extract<IssueItem, { issue: unknown }> }) {
  const { openTask } = useOpenTask()
  return (
    <ul aria-label="Issues that wait for each other" className="divide-y divide-(--color-border) border-y border-(--color-border)">
      {item.issue.circle.map(member => (
        <li key={member.id}>
          <Button variant="ghost" onClick={() => openTask(member.id)} className="h-auto w-full justify-start whitespace-normal py-2 text-left font-normal">
            <span className="min-w-0 flex-1">{member.title}</span>
            <span className="font-mono text-xs">{member.id}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

function Description({ project, id }: { project: string; id: string }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['task', project, id],
    queryFn: () => unwrap(commands.getTask(project, id)),
    retry: false,
  })
  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--color-danger-fg)">
        The description could not be loaded: {errorMessage(error)}
        <Button size="xs" onClick={() => void refetch()}>Try again</Button>
      </div>
    )
  }
  return data?.description ? <MarkdownView source={data.description} project={project} /> : null
}
