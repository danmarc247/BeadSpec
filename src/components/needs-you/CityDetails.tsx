import { useQuery } from '@tanstack/react-query'
import { useAppState } from '../../contexts/HashStateContext'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import type { NeedItem } from '../../lib/needs-you/items'
import { useTextDraft } from '../../stores/textDrafts'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { gcCommand } from '../gas-city/shared/commands'
import { GAS_CITY_KEY } from '../gas-city/useGasCity'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { ActionError, DetailLayout, OpenIssueButton, type DetailProps } from './NeedDetail'
import { TextBox } from './TextBox'
import { draftKey } from './useNeedActions'

function OpenCityButton({ path, tab, children }: { path: string; tab: string; children: string }) {
  const { setState } = useAppState()
  return (
    <Button variant="ghost" trailingIcon={<Icon name="ArrowRight" size="sm" />} onClick={() => setState({ view: 'gascity', gasCity: path, gasCityTab: tab })}>
      {children}
    </Button>
  )
}

export function SessionDetail({ item, actions }: DetailProps<NeedItem & { kind: 'session' }>) {
  const { session, city } = item
  const isBusy = actions.running !== null
  const name = actions.running?.key === item.key ? actions.running.name : null
  const { data: question, isLoading, error, refetch } = useQuery({
    queryKey: [GAS_CITY_KEY, 'session-question', city.path, session.id],
    queryFn: () => unwrap(commands.getSessionQuestion(city.path, session.id)),
    // Never answer from an old copy: the agent may ask something else by now.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
  const canAnswer = question?.kind === 'approval' || question?.kind === 'tool-approval'
  const answer = (allow: boolean) => { if (question) void actions.answerSession(item, question.request_id, allow) }

  return (
    <DetailLayout footer={
      <>
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          {canAnswer && (
            <>
              <Button variant="primary" disabled={isBusy} loading={name === 'allow'} onClick={() => answer(true)}>Allow once</Button>
              <Button disabled={isBusy} loading={name === 'refuse'} onClick={() => answer(false)}>Do not allow</Button>
            </>
          )}
          <OpenCityButton path={city.path} tab="agents">Show the agent</OpenCityButton>
        </div>
        {canAnswer && <p className="text-xs text-(--color-fg-muted)">Your answer goes to Gas City at once and cannot be taken back. It counts for this one request only.</p>}
      </>
    }>
      {isLoading ? <p role="status" className="text-(--color-fg-muted)">Reading the question…</p>
        : error ? <ErrorState title="The question could not be read" description={errorMessage(error)} retry={() => void refetch()} />
        : !question ? <p>Gas City cannot show this question any more. It may be answered already, or it can only be seen in the session itself.</p>
        : (
          <>
            <p>{session.title ?? session.id} wants to {question.tool ? <>use <span className="font-medium">{question.tool}</span></> : 'go on'} and asks for permission.</p>
            {question.description && <p>{question.description}</p>}
            {question.command ? (
              <div>
                <p className="mb-1 text-xs font-medium text-(--color-fg-muted)">Exactly this would run</p>
                <pre className="select-text whitespace-pre-wrap rounded-md border border-(--color-border-strong) bg-(--color-bg) px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">{question.command}</pre>
              </div>
            ) : <p className="select-text whitespace-pre-wrap">{question.prompt}</p>}
            {!canAnswer && <p>This kind of question can only be answered in the session itself.</p>}
          </>
        )}
      <details className="text-xs text-(--color-fg-muted)">
        <summary className="cursor-pointer">Answer in the session instead</summary>
        <CopyCommand className="mt-2" label="Run this in a terminal to open the session" command={gcCommand(city.path, 'session', 'attach', session.id)} />
      </details>
    </DetailLayout>
  )
}

export function CityMessageDetail({ item, project, actions }: DetailProps<NeedItem & { kind: 'mail' }>) {
  const [text, setText] = useTextDraft(draftKey(project, item.key))
  const isBusy = actions.running !== null
  const name = actions.running?.key === item.key ? actions.running.name : null
  const send = () => { if (text.trim() && !isBusy) void actions.replyToMail(item, text.trim()) }
  return (
    <DetailLayout footer={
      <>
        <TextBox label={`Reply to ${item.message.from}`} value={text} readOnly={isBusy} onChange={setText} onSend={send} sends="send the reply" />
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={!text.trim() || isBusy} loading={name === 'reply'} onClick={send}>Send reply</Button>
          <Button disabled={isBusy} loading={name === 'read'} onClick={() => void actions.markMailRead(item)}>Mark as read</Button>
          <OpenCityButton path={item.city.path} tab="mail">Open mail</OpenCityButton>
        </div>
        <p className="text-xs text-(--color-fg-muted)">A sent reply cannot be taken back.</p>
      </>
    }>
      {item.message.body ? <MarkdownView source={item.message.body} project={project} /> : <p className="text-(--color-fg-muted)">The message is empty.</p>}
    </DetailLayout>
  )
}

export function CityProblemDetail({ item, actions }: DetailProps<NeedItem & { kind: 'failed' | 'stuck' }>) {
  const text = item.kind === 'failed'
    ? 'Gas City does not try this again by itself. The rest of the workflow may wait for it.'
    : item.attention.detail ?? 'Gas City reports that this does not move.'
  return (
    <DetailLayout footer={
      <div className="flex flex-wrap items-center gap-2">
        <OpenCityButton path={item.city.path} tab={item.kind === 'stuck' && item.attention.kind === 'rig' ? 'rigs' : 'overview'}>Open in Gas City</OpenCityButton>
        {item.issueId && <OpenIssueButton id={item.issueId} />}
        <Button variant="ghost" onClick={() => actions.hide(item, 'Hidden here. Nothing was changed in Gas City.')}>I have seen to it</Button>
      </div>
    }>
      <p>{text}</p>
      {item.kind === 'failed' && item.step.reason && (
        <div>
          <p className="mb-1 text-xs font-medium text-(--color-fg-muted)">What Gas City reports</p>
          <p className="select-text whitespace-pre-wrap rounded-md border border-(--color-border) px-3 py-2 [overflow-wrap:anywhere]">{item.step.reason}</p>
        </div>
      )}
      {item.kind === 'stuck' && item.attention.bead?.title && <p><span className="font-mono text-xs">{item.attention.bead.id}</span> {item.attention.bead.title}</p>}
      <p className="text-(--color-fg-muted)">BeadSpec cannot repair this itself. The Gas City view shows the agents and the commands that help.</p>
    </DetailLayout>
  )
}
