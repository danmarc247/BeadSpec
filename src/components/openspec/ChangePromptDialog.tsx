import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Task } from '../../bindings'
import { useHasBeads } from '../../hooks/useProject'
import { useChangePlan, useChangeReview, useTaskFiles } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { ENVIRONMENTS } from '../../lib/agentEnvironments/facts'
import { openAction } from '../../lib/agentEnvironments/open'
import { changePrompt, projectPrompt, promptKinds, type ProjectPromptKind, type PromptKind } from '../../lib/openspec/prompt'
import type { ChangePosition } from '../../lib/openspec/stages'
import { closeChangePrompt, useChangePrompt } from '../../stores/changePrompt'
import { useTextDraft } from '../../stores/textDrafts'
import { useEnvironmentSwitches, useGithubRepository, useOpenIn } from '../agent-environments/useEnvironments'
import { Button } from '../ui/Button'
import { Choice } from '../ui/Choice'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { Notice } from './parts'

interface KindText { label: string; text: string }

const KINDS: Record<PromptKind, KindText> = {
  explore: { label: 'Explore', text: 'Talk about the plan. Nothing is changed.' },
  continue: { label: 'Continue', text: 'Write the next document only.' },
  update: { label: 'Revise', text: 'Check the plan and propose edits.' },
  verify: { label: 'Verify', text: 'Compare the code with the plan.' },
  sync: { label: 'Sync specs', text: 'Update the main specs and keep the change open.' },
  draft: { label: 'Draft', text: 'Write the missing documents.' },
  build: { label: 'Build', text: 'Do the open tasks.' },
  archive: { label: 'Archive', text: 'Check the change and move it into the main specs.' },
}

const PROJECT_KINDS: Record<ProjectPromptKind, KindText> = {
  propose: { label: 'Plan an idea', text: 'Write the documents of a new change.' },
  ask: { label: 'Other request', text: 'Let the agent choose the OpenSpec step.' },
  'bulk-archive': { label: 'Archive several', text: 'Compare finished changes and archive them.' },
  onboard: { label: 'Learn', text: 'Go through one small change, step by step.' },
}

const T3 = ENVIRONMENTS.flatMap(environment => environment.products).find(product => product.app === 't3code')!
const NO_ISSUES: Task[] = []

/** Shows a prompt about a change or the project and copies it. No agent is started. */
export function ChangePromptDialog() {
  const about = useChangePrompt(state => state.about)
  return (
    <Dialog.Root open={about !== null} onOpenChange={open => { if (!open) closeChangePrompt() }}>
      <Dialog.Content size="wide" data-tour="openspec-prompt" aria-describedby={undefined}>
        {about && (about.change === null
          ? <ProjectPrompt key={about.project} project={about.project} first={about.kind} changes={about.changes} />
          : <Content key={`${about.project}\n${about.change}`} {...about} />)}
      </Dialog.Content>
    </Dialog.Root>
  )
}

const FIELD = 'mt-1 block w-full resize-y rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-2 text-sm font-normal text-(--color-fg) placeholder:text-(--color-fg-subtle) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)'

function ProjectPrompt({ project, first, changes }: { project: string; first: ProjectPromptKind; changes: readonly string[] }) {
  const [kind, setKind] = useState(first)
  // The idea is the same text as in the dialog “New change”.
  const [idea, setIdea] = useTextDraft(`new-change\n${project}`)
  const [request, setRequest] = useTextDraft(`openspec-request\n${project}`)
  const field = kind === 'propose' ? { label: 'What should change, and why?', text: idea, onChange: setIdea }
    : kind === 'ask' ? { label: 'What do you need?', text: request, onChange: setRequest } : null
  return (
    <>
      <Dialog.Header>Agent prompts</Dialog.Header>
      <PromptText project={project} prompt={projectPrompt(kind, { text: field?.text ?? '', changes })} kinds={PROJECT_KINDS} offered={Object.keys(PROJECT_KINDS) as ProjectPromptKind[]} kind={kind} onKind={setKind}>
        {field && (
          <label className="block text-sm font-medium text-(--color-fg)">
            {field.label}
            <textarea rows={2} value={field.text} onChange={event => field.onChange(event.target.value)} className={FIELD} />
          </label>
        )}
      </PromptText>
    </>
  )
}

function Content({ project, change, kind, refusal }: { project: string; change: string; kind?: PromptKind; refusal?: string }) {
  const review = useChangeReview(project, change)
  const plan = useChangePlan(project, change)
  const taskFiles = useTaskFiles(project, change)
  const hasBeads = useHasBeads()
  const slug = change.replace(/^\d{4}-\d\d-\d\d-/, '')
  const issues = useQuery({
    queryKey: ['tasks', project, 'change', slug],
    queryFn: () => unwrap(commands.listTasks(project, null, null, [`openspec:${slug}`], null, null)),
    enabled: hasBeads,
  })
  const error = review.error ?? plan.error
  const isReady = review.source && plan.data && taskFiles && (!hasBeads || issues.data || issues.error)

  return (
    <>
      <Dialog.Header>Prompt for {change}</Dialog.Header>
      {error ? (
        <div className="p-5">
          <Notice tone="warning" role="alert" action={<Button size="xs" onClick={() => { review.retry(); void plan.refetch() }}>Try again</Button>}>
            Could not read this change. {errorMessage(error, 'Unknown error')}
          </Notice>
        </div>
      ) : !isReady ? (
        <div role="status" aria-label="Loading the change" className="space-y-3 p-5"><Skeleton className="h-16 w-full" /><Skeleton className="h-48 w-full" /></div>
      ) : (
        <Prompt
          project={project} change={change} first={kind} refusal={refusal} issues={issues.data?.tasks ?? NO_ISSUES} issuesMissing={issues.error !== null}
          tasks={review.source!.documents.filter(({ path }) => taskFiles!.some(file => path.endsWith(`/${change}/${file}`))).map(({ text }) => text).join('\n') || null}
          position={{
            plan: plan.data!, review: review.progress, isArchived: review.source!.is_archived,
            openQuestions: review.questions.filter(question => question.answer === null).length,
          }}
        />
      )}
    </>
  )
}

function Prompt({ project, change, first, refusal, position, tasks, issues, issuesMissing }: {
  project: string; change: string; first?: PromptKind; refusal?: string; position: ChangePosition; tasks: string | null; issues: Task[]; issuesMissing: boolean
}) {
  const kinds = promptKinds(position)
  // An archive that was refused is worth asking about, whatever is missing.
  if (refusal !== undefined && !kinds.includes('archive')) kinds.push('archive')
  const [picked, setPicked] = useState<PromptKind | null>(first ?? null)

  const kind: PromptKind | undefined = picked && kinds.includes(picked) ? picked : kinds[kinds.length - 1]
  if (!kind) {
    return <div className="p-5"><Notice>This change is archived. Its requirements are part of the main specs, so there is nothing left to write or build.</Notice></div>
  }
  const { total, accepted } = position.review
  return (
    <PromptText project={project} prompt={changePrompt(kind, { change, plan: position.plan, tasks, issues, refusal })} kinds={KINDS} offered={kinds} kind={kind} onKind={setPicked}>
      {(kind === 'build' || kind === 'archive') && accepted < total && <Notice>{total - accepted} of {total} requirements are not accepted yet.</Notice>}
      {issuesMissing && <Notice tone="warning">The issues of this change could not be loaded, so the text does not name them.</Notice>}
    </PromptText>
  )
}

/** The kinds, the text and the ways to take it along. */
function PromptText<Kind extends string>({ project, prompt, kinds, offered, kind, onKind, children }: {
  project: string; prompt: string; kinds: Record<Kind, KindText>; offered: readonly Kind[]; kind: Kind; onKind: (kind: Kind) => void; children: ReactNode
}) {
  const { on } = useEnvironmentSwitches()
  const hasT3Code = on.includes('t3code')
  const { data: repository = null, isLoading } = useGithubRepository(project, hasT3Code)
  const { copy, open } = useOpenIn()
  const draft = hasT3Code ? openAction(T3, { project, prompt, repository }) : null

  return (
    <>
      <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        <p className="text-sm text-(--color-fg-muted)">Copy this text and paste it into your coding agent, in the folder of the project. BeadSpec+ does not start an agent.</p>
        <div role="radiogroup" aria-label="What the agent should do" className="grid gap-2 @compact:grid-cols-2 @lg:grid-cols-3">
          {offered.map(value => (
            <Choice key={value} name="prompt-kind" value={value} checked={value === kind} onChoose={() => onKind(value)} mark={false} className="flex-1">
              <span className="min-w-0"><span className="block font-medium">{kinds[value].label}</span><span className="block text-xs text-(--color-fg-muted)">{kinds[value].text}</span></span>
            </Choice>
          ))}
        </div>
        {children}
        {/* A scrolling area has to be reachable with the keyboard. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <pre tabIndex={0} aria-label="Prompt" data-testid="change-prompt" className="min-h-40 flex-1 overflow-y-auto rounded-md bg-(--color-bg) px-3 py-2.5 font-sans text-sm leading-6 whitespace-pre-wrap text-(--color-fg) select-text [overflow-wrap:anywhere]">{prompt}</pre>
        {draft && repository && <p className="text-xs text-(--color-fg-subtle)">T3 Code also gets the name of the repository: {repository}</p>}
      </div>
      <Dialog.Footer>
        <Button onClick={closeChangePrompt}>Close</Button>
        {draft && <Button loading={isLoading} onClick={() => void open(draft)}>Open as draft in T3 Code</Button>}
        <Button variant="primary" leadingIcon={<Icon name="Copy" size="sm" />} onClick={() => void copy(prompt, 'prompt')}>Copy prompt</Button>
      </Dialog.Footer>
    </>
  )
}
