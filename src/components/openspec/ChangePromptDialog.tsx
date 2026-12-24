import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Task } from '../../bindings'
import { useHasBeads } from '../../hooks/useProject'
import { useChangePlan, useChangeReview, useTaskFiles } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { ENVIRONMENTS } from '../../lib/agentEnvironments/facts'
import { openAction } from '../../lib/agentEnvironments/open'
import { changePrompt, promptKinds, type PromptKind } from '../../lib/openspec/prompt'
import type { ChangePosition } from '../../lib/openspec/stages'
import { closeChangePrompt, useChangePrompt } from '../../stores/changePrompt'
import { useEnvironmentSwitches, useGithubRepository, useOpenIn } from '../agent-environments/useEnvironments'
import { Button } from '../ui/Button'
import { Choice } from '../ui/Choice'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { Notice } from './parts'

const KINDS: Record<PromptKind, { label: string; text: string }> = {
  explore: { label: 'Explore', text: 'Talk about the plan. Nothing is changed.' },
  continue: { label: 'Continue', text: 'Write the next document only.' },
  update: { label: 'Revise', text: 'Check the plan and propose edits.' },
  verify: { label: 'Verify', text: 'Compare the code with the plan.' },
  sync: { label: 'Sync specs', text: 'Update the main specs and keep the change open.' },
  draft: { label: 'Draft', text: 'Write the missing documents.' },
  build: { label: 'Build', text: 'Do the open tasks.' },
}

const T3 = ENVIRONMENTS.flatMap(environment => environment.products).find(product => product.app === 't3code')!
const NO_ISSUES: Task[] = []

/** Shows a prompt about a change and copies it. No agent is started. */
export function ChangePromptDialog() {
  const about = useChangePrompt(state => state.about)
  return (
    <Dialog.Root open={about !== null} onOpenChange={open => { if (!open) closeChangePrompt() }}>
      <Dialog.Content size="wide" data-tour="openspec-prompt" aria-describedby={undefined}>
        {about && <Content key={`${about.project}\n${about.change}`} {...about} />}
      </Dialog.Content>
    </Dialog.Root>
  )
}

function Content({ project, change }: { project: string; change: string }) {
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
            Could not read this change. {String(error)}
          </Notice>
        </div>
      ) : !isReady ? (
        <div role="status" aria-label="Loading the change" className="space-y-3 p-5"><Skeleton className="h-16 w-full" /><Skeleton className="h-48 w-full" /></div>
      ) : (
        <Prompt
          project={project} change={change} issues={issues.data?.tasks ?? NO_ISSUES} issuesMissing={issues.error !== null}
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

function Prompt({ project, change, position, tasks, issues, issuesMissing }: {
  project: string; change: string; position: ChangePosition; tasks: string | null; issues: Task[]; issuesMissing: boolean
}) {
  const kinds = promptKinds(position)
  const [picked, setPicked] = useState<PromptKind | null>(null)
  const { on } = useEnvironmentSwitches()
  const hasT3Code = on.includes('t3code')
  const { data: repository = null, isLoading } = useGithubRepository(project, hasT3Code)
  const { copy, open } = useOpenIn()

  const kind: PromptKind | undefined = picked && kinds.includes(picked) ? picked : kinds[kinds.length - 1]
  if (!kind) {
    return <div className="p-5"><Notice>This change is archived. Its requirements are part of the main specs, so there is nothing left to write or build.</Notice></div>
  }
  const prompt = changePrompt(kind, { change, plan: position.plan, tasks, issues })
  const { total, accepted } = position.review
  const draft = hasT3Code ? openAction(T3, { project, prompt, repository }) : null

  return (
    <>
      <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        <p className="text-sm text-(--color-fg-muted)">Copy this text and paste it into your coding agent, in the folder of the project. BeadSpec+ does not start an agent.</p>
        <div role="radiogroup" aria-label="What the agent should do" className="grid gap-2 @compact:grid-cols-2 @lg:grid-cols-3">
          {kinds.map(value => (
            <Choice key={value} name="prompt-kind" value={value} checked={value === kind} onChoose={() => setPicked(value)} mark={false} className="flex-1">
              <span className="min-w-0"><span className="block font-medium">{KINDS[value].label}</span><span className="block text-xs text-(--color-fg-muted)">{KINDS[value].text}</span></span>
            </Choice>
          ))}
        </div>
        {kind === 'build' && accepted < total && <Notice>{total - accepted} of {total} requirements are not accepted yet.</Notice>}
        {issuesMissing && <Notice tone="warning">The issues of this change could not be loaded, so the text does not name them.</Notice>}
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
