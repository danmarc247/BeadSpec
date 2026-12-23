import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { SeenAs } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import type { NeedItem } from '../../lib/needs-you/items'
import { useTextDraft } from '../../stores/textDrafts'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Conversation } from './Conversation'
import { ActionError, DetailLayout, OpenIssueButton, type DetailProps } from './NeedDetail'
import { PutOffMenu } from './PutOffMenu'
import { TextBox } from './TextBox'
import { draftKey } from './useNeedActions'

type IssueItem = Extract<NeedItem, { kind: 'reply' | 'quiet' | 'blocked' | 'circle' | 'due' | 'finished' | 'mentioned' }>

/** What is going on, and what each button changes, in plain words. */
const EXPLAIN: Record<IssueItem['kind'], string> = {
  reply: 'Somebody wrote after your last comment.',
  quiet: 'Somebody started this and then nothing changed. Ask how it is going, or open it for others.',
  blocked: 'Work on this has stopped, and no other issue is named as the reason. Say what is missing, or let the work go on.',
  circle: 'None of these can start, because each waits for another. Open one and remove the dependency that is not needed.',
  due: 'You can take it up again, or put it off once more.',
  finished: 'Everything inside is done. If nothing is missing, close it.',
  mentioned: 'A commit names this issue. If that finished the work, close it.',
}

export function IssueDetail({ item, project, actions }: DetailProps<IssueItem>) {
  const id = item.issueId ?? ''
  const [text, setText] = useTextDraft(draftKey(project, id))
  const isBusy = actions.running !== null
  const name = actions.running?.key === item.key ? actions.running.name : null
  const seen: SeenAs = {
    status: 'issue' in item ? item.issue.status : 'open', is_question: false,
    // Any change means that somebody works on it after all.
    updated_at: item.kind === 'quiet' || item.kind === 'blocked' ? item.since : null,
  }
  const canWrite = item.kind === 'reply' || item.kind === 'quiet' || item.kind === 'blocked'
  const send = () => { if (text.trim() && !isBusy) void actions.comment(item, id, text.trim()) }

  const setStatus = (to: 'open' | 'closed', message: string) => () => void actions.setStatus(item, id, seen, to, message)
  const close = <Button variant="primary" disabled={isBusy} loading={name === 'closed'} onClick={setStatus('closed', `Closed ${id}.`)}>Close issue</Button>
  const own: Record<IssueItem['kind'], ReactNode> = {
    reply: <Button disabled={isBusy} onClick={() => actions.hide(item, 'Marked as read.')}>Mark as read</Button>,
    quiet: <Button disabled={isBusy} loading={name === 'open'} onClick={setStatus('open', `${id} is open for others again.`)}>Open it for others</Button>,
    blocked: <Button disabled={isBusy} loading={name === 'open'} onClick={setStatus('open', `Work on ${id} can go on.`)}>Let work go on</Button>,
    circle: null,
    due: <Button variant="primary" disabled={isBusy} loading={name === 'take-up'} onClick={() => void actions.takeUp(item, id)}>Take it up again</Button>,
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
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && <Button variant="primary" disabled={!text.trim() || isBusy} loading={name === 'comment'} onClick={send}>{item.kind === 'reply' ? 'Send reply' : 'Add comment'}</Button>}
          {own[item.kind]}
          {item.kind !== 'reply' && item.kind !== 'circle' && item.kind !== 'mentioned' && (
            <PutOffMenu disabled={isBusy} loading={name === 'put-off'} onChoose={day => void actions.putOff(item, id, day, seen)} />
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
