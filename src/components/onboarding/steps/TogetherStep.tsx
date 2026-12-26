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
    { icon: 'FileText', title: 'Plan', tool: 'Plans', text: 'Describe the problem and how you’ll know it’s fixed.' },
    { icon: 'ListTodo', title: 'Split up', tool: 'Work items', text: 'Turn tasks into work items. Link any that must happen in order.' },
    { icon: 'UserRound', title: 'Take', tool: 'Agent teams, or anyone', text: 'A person or an agent picks up a work item that’s ready.' },
    { icon: 'Hammer', title: 'Do', tool: 'Your team', text: 'Check the result against the plan.' },
    { icon: 'CircleCheck', title: 'Close', tool: 'Work items', text: 'Close the item so the next task can start.' },
    { icon: 'Eye', title: 'Follow', tool: 'BeadSpec+', text: 'Check Progress and answer questions in Needs you.' },
  ],
  developer: [
    { icon: 'FileText', title: 'Plan', tool: 'OpenSpec', text: 'Describe the change, list its requirements and break it into tasks.' },
    { icon: 'ListTodo', title: 'Import', tool: 'Beads', text: 'Import tasks as issues. Add dependencies by hand or ask an agent.' },
    { icon: 'Bot', title: 'Take', tool: 'Coding agent, Gas City', text: 'Start an agent yourself or let Gas City assign the work.' },
    { icon: 'CodeXml', title: 'Write', tool: 'GitNexus', text: 'Use GitNexus to check which callers a code change could affect.' },
    { icon: 'CircleCheck', title: 'Close', tool: 'Beads', text: 'Closing the issue can unblock the next one.' },
    { icon: 'Eye', title: 'Follow', tool: 'BeadSpec+', text: 'Review progress and answer questions in Needs you.' },
  ],
}

export function TogetherStep() {
  const { role } = useSetup()
  const manager = role === 'manager'
  return (
    <StepPage
      title={manager ? 'How the work moves' : 'How the tools fit together'}
      lead={manager
        ? 'Start with the work list. Add plans or agent teams when you need them.'
        : 'Beads tracks issues. Add OpenSpec for plans, Gas City for agent teams or GitNexus to explore code.'}
      context={manager
        ? 'Here’s how your team might handle a change from start to finish.'
        : 'This example uses all four tools. You can choose which ones to use for each project.'}
    >
      <div className="mb-4 rounded-xl border border-(--color-border) bg-(--color-surface) px-4 py-3 text-sm">
        <p className="font-medium text-(--color-fg)">What happens when work changes hands?</p>
        <p className="mt-1 text-pretty text-(--color-fg-muted)">
          {manager
            ? 'Suppose two customers book the same berth. The plan describes how bookings should work. The work list shows who’s fixing the problem and who will check the result.'
            : 'Suppose two customers book the same berth. One agent can fix the booking check while another writes a test. Link both issues to the plan so the next person can verify the fix.'}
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
