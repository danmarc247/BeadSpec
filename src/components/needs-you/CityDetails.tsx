import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CityMessage, SessionQuestion } from '../../bindings'
import { useSetAppState } from '../../contexts/HashStateContext'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { formatAbsolute } from '../../lib/format/date'
import { timesText } from '../../lib/gas-city/repeated'
import type { NeedItem } from '../../lib/needs-you/items'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useTextDraft } from '../../stores/textDrafts'
import { visibleCommand } from '../../lib/visibleText'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { gcCommand } from '../gas-city/shared/commands'
import { WorkerCauses } from '../gas-city/shared/WorkerCauses'
import { GAS_CITY_KEY } from '../gas-city/useGasCity'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { ActionError, DetailLayout, OpenIssueButton, ViewOnlyNote, type DetailProps } from './NeedDetail'
import { TextBox } from './TextBox'
import { draftKey } from './useNeedActions'

function OpenCityButton({ path, tab, children }: { path: string; tab: string; children: string }) {
  const setState = useSetAppState()
  return (
    <Button variant="ghost" trailingIcon={<Icon name="ArrowRight" size="sm" />} onClick={() => setState({ view: 'gascity', gasCity: path, gasCityTab: tab })}>
      {children}
    </Button>
  )
}

const isSame = (a: SessionQuestion, b: SessionQuestion) =>
  a.request_id === b.request_id && a.prompt === b.prompt && a.command === b.command && a.description === b.description

/** The new request appears where the button to show it was. */
const focusOnMount = (element: HTMLElement | null) => element?.focus()

export function SessionDetail({ item, actions }: DetailProps<NeedItem & { kind: 'session' }>) {
  const { session, city } = item
  const isManager = useModuleSettingsStore(s => s.role === 'manager')
  const isBusy = actions.running !== null
  const name = actions.running?.key === item.key ? actions.running.name : null
  const { data: latest, isLoading, error, refetch } = useQuery({
    queryKey: [GAS_CITY_KEY, 'session-question', city.path, session.id],
    queryFn: () => unwrap(commands.getSessionQuestion(city.path, session.id)),
    // Never answer from an old copy: the agent may ask something else by now.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
  // A refresh never swaps the command under the pointer. A later request is shown when asked for.
  const [shown, setShown] = useState<{ question: SessionQuestion; isLater: boolean } | null>(null)
  if (latest && !shown) setShown({ question: latest, isLater: false })
  const question = latest && shown ? shown.question : null
  const hasChanged = latest && question ? !isSame(latest, question) : false
  const canAnswer = !error && !hasChanged && (question?.kind === 'approval' || question?.kind === 'tool-approval')
  const answer = (allow: boolean) => { if (question) void actions.answerSession(item, question, allow) }

  return (
    <DetailLayout footer={
      <>
        {actions.isViewOnly && <ViewOnlyNote />}
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          {canAnswer && !actions.isViewOnly && (
            <>
              {question?.is_complete && <Button variant="primary" disabled={isBusy} loading={name === 'allow'} onClick={() => answer(true)}>Allow once</Button>}
              <Button disabled={isBusy} loading={name === 'refuse'} onClick={() => answer(false)}>Do not allow</Button>
            </>
          )}
          {!actions.webEditor && <OpenCityButton path={city.path} tab="agents">Show the agent</OpenCityButton>}
        </div>
        {canAnswer && !actions.isViewOnly && <p className="text-xs text-(--color-fg-muted)">Your answer goes to Gas City at once and cannot be taken back. It counts for this one request only.</p>}
      </>
    }>
      {isLoading ? <p role="status" className="text-(--color-fg-muted)">Reading the question…</p>
        : error ? <ErrorState title="The question could not be read" description={errorMessage(error)} retry={() => void refetch()} />
        : !question ? <p>Gas City cannot show this question any more. It may be answered already, or it can only be seen in the session itself.</p>
        : hasChanged && latest ? (
          <div role="alert" className="space-y-3">
            <p>The agent asks for something else now. The earlier request can no longer be answered.</p>
            <Button onClick={() => setShown({ question: latest, isLater: true })}>Show the new request</Button>
          </div>
        ) : (
          <div key={question.request_id} ref={shown?.isLater ? focusOnMount : undefined} tabIndex={-1} className="space-y-5 outline-none">
            <p>{session.title ?? session.id} wants to {question.tool ? <>use <span className="font-medium">{visibleCommand(question.tool)}</span></> : 'go on'} and asks for permission.</p>
            {question.command ? (
              <div>
                <p className="mb-1 text-xs font-medium text-(--color-fg-muted)">This would run, as Gas City reads it in the terminal</p>
                <pre className="select-text whitespace-pre-wrap rounded-md border border-(--color-border-strong) bg-(--color-bg) px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">{visibleCommand(question.command)}</pre>
                {question.description && (
                  <>
                    <p className="mb-1 mt-3 text-xs font-medium text-(--color-fg-muted)">Shown with the command: a note, or the rest of a long command</p>
                    <p className="select-text whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]">{visibleCommand(question.description)}</p>
                  </>
                )}
                <p className="mt-3 text-xs text-(--color-fg-muted)">Line breaks and indentation can differ. If they matter, look at it in the session.</p>
              </div>
            ) : <p className="select-text whitespace-pre-wrap [overflow-wrap:anywhere]">{visibleCommand(question.prompt)}</p>}
            {canAnswer && !question.is_complete && <p className="font-medium">Gas City can read only a part of this request, so it cannot be allowed from here. Open the session to see all of it.</p>}
            {!canAnswer && <p>This kind of question can only be answered in the session itself.{isManager && ' Ask a developer to do that.'}</p>}
          </div>
        )}
      <details className="text-xs text-(--color-fg-muted)">
        <summary className="cursor-pointer">{isManager ? 'For a developer: answer in the session instead' : 'Answer in the session instead'}</summary>
        <CopyCommand className="mt-2" label="Run this in a terminal to open the session" command={gcCommand(city.path, 'session', 'attach', session.id)} />
      </details>
    </DetailLayout>
  )
}

function MessageText({ message, project }: { message: CityMessage; project: string }) {
  return message.body ? <MarkdownView source={message.body} project={project} /> : <p className="text-(--color-fg-muted)">The message is empty.</p>
}

export function CityMessageDetail({ item, project, actions }: DetailProps<NeedItem & { kind: 'mail' }>) {
  const [text, setText] = useTextDraft(draftKey(project, item.key))
  const isBusy = actions.running !== null
  const name = actions.running?.key === item.key ? actions.running.name : null
  const send = () => { if (text.trim() && !isBusy) void actions.replyToMail(item, text.trim()) }
  return (
    <DetailLayout footer={
      <>
        {actions.isViewOnly ? <ViewOnlyNote /> : <TextBox label={`Reply to ${item.message.from}`} value={text} readOnly={isBusy} onChange={setText} onSend={send} sends="send the reply" />}
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          {!actions.isViewOnly && <Button variant="primary" disabled={!text.trim() || isBusy} loading={name === 'reply'} onClick={send}>Send reply</Button>}
          {!actions.isViewOnly && <Button disabled={isBusy} loading={name === 'read'} onClick={() => void actions.markMailRead(item)}>{item.earlier.length > 0 ? `Mark all ${item.earlier.length + 1} as read` : 'Mark as read'}</Button>}
          <OpenCityButton path={item.city.path} tab="mail">Open mail</OpenCityButton>
        </div>
        {!actions.isViewOnly && <p className="text-xs text-(--color-fg-muted)">A sent reply cannot be taken back.</p>}
      </>
    }>
      <MessageText message={item.message} project={project} />
      {item.earlier.length > 0 && (
        <details>
          <summary className="cursor-pointer text-(--color-fg-muted)">{item.earlier.length === 1 ? 'The same message from before' : `The same message from before, ${timesText(item.earlier.length)}`}</summary>
          <ul className="mt-2 divide-y divide-(--color-border) border-y border-(--color-border)">
            {item.earlier.map(message => (
              <li key={message.id} className="py-3">
                {message.at && <p className="mb-1 text-xs text-(--color-fg-muted)">{formatAbsolute(message.at, { includeTime: true })}</p>}
                <MessageText message={message} project={project} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </DetailLayout>
  )
}

export function CityProblemDetail({ item, actions }: DetailProps<NeedItem & { kind: 'failed' | 'stuck' }>) {
  const isManager = useModuleSettingsStore(s => s.role === 'manager')
  const text = item.kind === 'failed'
    ? 'Gas City does not retry this automatically. The rest of the workflow may be waiting for it.'
    : item.attention.detail ?? 'Gas City reports no progress on this.'
  return (
    <DetailLayout footer={
      <div className="flex flex-wrap items-center gap-2">
        <OpenCityButton path={item.city.path} tab={item.kind === 'stuck' && item.attention.kind === 'rig' ? 'rigs' : 'overview'}>Open in Gas City</OpenCityButton>
        {item.issueId && <OpenIssueButton id={item.issueId} />}
        <Button variant="ghost" onClick={() => actions.hide(item, 'Hidden here. Nothing was changed in Gas City.')}>I have seen to it</Button>
      </div>
    }>
      {/* The line above the title says it already. */}
      {!(item.kind === 'stuck' && item.attention.worker) && <p>{text}</p>}
      {item.kind === 'failed' && item.step.reason && (
        <div>
          <p className="mb-1 text-xs font-medium text-(--color-fg-muted)">What Gas City reports</p>
          <p className="select-text whitespace-pre-wrap rounded-md border border-transparent bg-(--color-bg) px-3 py-2 [overflow-wrap:anywhere]">{item.step.reason}</p>
        </div>
      )}
      {item.kind === 'stuck' && item.attention.bead?.title && <p><span className="font-mono text-xs">{item.attention.bead.id}</span> {item.attention.bead.title}</p>}
      {item.kind === 'stuck' && item.attention.worker && <WorkerCauses worker={item.attention.worker} cityPath={item.city.path} session={item.attention.target} />}
      <p className="text-(--color-fg-muted)">BeadSpec+ cannot repair this itself. {isManager ? 'Ask a developer to look at it. The Gas City view shows the agents.' : 'The Gas City view shows the agents and the commands that help.'}</p>
    </DetailLayout>
  )
}
