import { useState } from 'react'
import { useViewOnlyProps } from '../../hooks/useProjectPermission'
import { ENVIRONMENTS } from '../../lib/agentEnvironments/facts'
import { issuePrompt, openAction } from '../../lib/agentEnvironments/open'
import type { Environment } from '../../lib/agentEnvironments/types'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { openAgentEnvironments } from './openGuide'
import { PromptPreview } from './PromptPreview'
import { useEnvironmentSwitches, useGithubRepository, useOpenIn } from './useEnvironments'

interface Issue {
  id: string
  title: string
  assignee: string | null
}

/** "Open in" for an issue. Not there while every environment is switched off. */
export function OpenInMenu({ issue, project }: { issue: Issue; project: string }) {
  const { on } = useEnvironmentSwitches()
  const [open, setOpen] = useState(false)
  if (on.length === 0 || !project) return null
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button size="sm" trailingIcon={<Icon name="ChevronDown" size="sm" />}>Open in</Button>
      </Popover.Trigger>
      <Popover.Content align="end" aria-label={`Open ${issue.id} in an agent environment`} className="max-h-(--radix-popover-content-available-height) w-[24rem] max-w-[calc(100vw-2rem)] overflow-y-auto p-3">
        <Choices
          issue={issue}
          project={project}
          environments={ENVIRONMENTS.filter(({ id }) => on.includes(id))}
          close={() => setOpen(false)}
        />
      </Popover.Content>
    </Popover.Root>
  )
}

const HINTS = {
  draft: 'A draft with this prompt. Nothing is sent until you send it.',
  folder: 'The project folder. Copy the prompt and paste it there.',
  worktree: 'A new worktree, without an agent. Copy the prompt and paste it there.',
  session: 'The session that works on this issue.',
}

function Choices({ issue, project, environments, close }: {
  issue: Issue
  project: string
  environments: Environment[]
  close: () => void
}) {
  const { open } = useOpenIn()
  const viewOnly = useViewOnlyProps(project)
  const products = environments.flatMap(environment => environment.products.map(product => ({ environment, product })))
  const hasT3Code = products.some(({ product }) => product.app === 't3code')
  const { data: repository = null, isLoading } = useGithubRepository(project, hasT3Code)
  const prompt = issuePrompt(issue)

  return (
    <div className="flex flex-col gap-3">
      <PromptPreview prompt={prompt} repository={hasT3Code ? repository : null} />
      <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
        {products.map(({ environment, product }) => {
          const action = openAction(product, { project, prompt, repository, assignee: issue.assignee, issue: issue.id })
          return (
            <li key={product.app} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="text-sm text-(--color-fg)">{product.name}</div>
                <div className="text-xs text-(--color-fg-muted)">
                  {action ? HINTS[action.request.kind] : 'Cannot be opened from here. Copy the prompt and paste it there.'}
                </div>
              </div>
              {action ? (
                <Button
                  size="sm"
                  className="shrink-0"
                  aria-label={`${action.label} in ${product.name}`}
                  loading={action.request.kind === 'draft' && isLoading}
                  onClick={() => { close(); void open(action) }}
                  {...(action.request.kind === 'worktree' ? viewOnly : {})}
                >
                  {action.label}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" className="shrink-0" aria-label={`Why not ${product.name}?`} onClick={() => { close(); openAgentEnvironments(environment.id) }}>
                  Why?
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
