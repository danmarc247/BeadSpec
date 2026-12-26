import type { WorkspaceRole } from '../../../stores/moduleSettings'
import { cn } from '../../../lib/cn'
import { Flow, FlowLine } from '../../explainer/Flow'
import { HelpLink } from '../../help/HelpLink'
import { Icon, type IconName } from '../../ui/Icon'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

interface Stage { icon: IconName; title: string; tool: string; text: string }

/** One piece of work from left to right, twice three stages. The long version is in lib/toolFacts. */
const STAGES: Record<WorkspaceRole, readonly Stage[]> = {
  manager: [
    { icon: 'FileText', title: 'Plan', tool: 'Plans', text: 'Your team writes down why something changes and what the result must do.' },
    { icon: 'ListTodo', title: 'Split up', tool: 'Work items', text: 'Each task of the plan becomes a work item. What waits for what is added by hand.' },
    { icon: 'UserRound', title: 'Take', tool: 'Agent teams, or anyone', text: 'A person or an AI worker takes an item that nothing holds up.' },
    { icon: 'Hammer', title: 'Do', tool: 'Your team', text: 'The work is done and checked against the plan.' },
    { icon: 'CircleCheck', title: 'Close', tool: 'Work items', text: 'The item is closed, and work that waited for it can start.' },
    { icon: 'Eye', title: 'Follow', tool: 'BeadSpec+', text: 'You see how far it is, and step in where a decision is needed.' },
  ],
  developer: [
    { icon: 'FileText', title: 'Plan', tool: 'OpenSpec', text: 'You write a change: why, what the result must do, and a task list.' },
    { icon: 'ListTodo', title: 'Import', tool: 'Beads', text: 'Each task becomes an issue. You or an agent add what blocks what.' },
    { icon: 'Bot', title: 'Take', tool: 'Coding agent, Gas City', text: 'An agent takes an issue that nothing blocks. You start it, or Gas City does.' },
    { icon: 'CodeXml', title: 'Write', tool: 'GitNexus', text: 'The agent can ask what its change may affect, and then writes the code.' },
    { icon: 'CircleCheck', title: 'Close', tool: 'Beads', text: 'The agent closes the issue, which can unblock the next one.' },
    { icon: 'Eye', title: 'Follow', tool: 'BeadSpec+', text: 'You see all of it, and step in where a decision is needed.' },
  ],
}

export function TogetherStep() {
  const { role } = useSetup()
  const manager = role === 'manager'
  return (
    <StepPage
      title={manager ? 'How the work moves' : 'How the tools fit together'}
      lead={manager
        ? 'BeadSpec+ shows one piece of work from the plan to the result. You need only the work list; the rest is optional.'
        : 'Each tool does one part and keeps its own data. Beads alone is enough to track work; add the others when you want them.'}
      context={manager
        ? 'Start with the work list alone and turn on plans or agent teams later when your team uses them.'
        : 'Beads is the only required tool. OpenSpec, Gas City, and GitNexus are independent add-ons enabled per project.'}
    >
      <div className="mb-4 rounded-xl border border-(--color-border) bg-(--color-surface) px-4 py-3 text-sm">
        <p className="font-medium text-(--color-fg)">Why a software factory?</p>
        <p className="mt-1 text-pretty text-(--color-fg-muted)">
          {manager
            ? 'When people and AI helpers work in parallel, scattered chat threads lose context and hide what waits for a decision. A software factory turns ideas into written plans, ordered work items, and clear checkpoints so delivery stays steady and inspectable.'
            : 'When coding agents work across multiple tasks, ad-hoc chat prompts lose state between sessions and hide what is blocked. A software factory keeps plans, task dependencies, agent handoffs, and checks in plain project files so delivery stays repeatable and inspectable.'}
        </p>
      </div>
      <Flow>
        <ol className="grid grid-cols-3 gap-y-6 rounded-xl bg-(--color-surface) p-5">
          {STAGES[role].map(({ icon, title, tool, text }, index) => (
            <li key={title} className="relative pr-5">
              {/* The line to the next stage. The last one of a row has none: the next row starts at the left, as in a text. */}
              {index % 3 < 2 && <span className="absolute top-3 right-2 left-11"><FlowLine step={index - Math.floor(index / 3)} beside /></span>}
              <span className={cn('relative flex size-9 items-center justify-center rounded-lg', index === 5 ? 'bg-(--color-accent) text-(--color-accent-fg)' : 'bg-(--color-surface-hi) text-(--color-fg)')}>
                <Icon name={icon} size="md" />
              </span>
              <p className="mt-2.5 text-sm font-medium"><span className="mr-1.5 text-(--color-fg-subtle) tabular-nums">{index + 1}</span>{title}</p>
              <p className="text-xs text-(--color-fg-subtle)">{tool}</p>
              <p className="mt-1 text-sm text-pretty text-(--color-fg-muted)">{text}</p>
            </li>
          ))}
        </ol>
      </Flow>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1">
        <HelpLink topic="beadspec.software-factory" text="More on software factories" />
        <HelpLink topic="beadspec.together" text="What does not happen automatically?" />
      </p>
    </StepPage>
  )
}
