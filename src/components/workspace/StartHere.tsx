import { useMemo, type ReactNode } from 'react'
import { useSettings } from '../../contexts/SettingsContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { useActiveProject, useHasBeads, useProjectStore } from '../../hooks/useProject'
import { useReadyIssues, useTasks } from '../../hooks/useTasks'
import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { cn } from '../../lib/cn'
import { formatRelative } from '../../lib/format/date'
import { TONE_CLASSES, type Tone } from '../../lib/palettes'
import { isSample } from '../../lib/learn/sample'
import { shortcutLabel } from '../../lib/shortcuts'
import { openLearn } from '../../stores/learn'
import { openAddProject } from '../../stores/addProject'
import { openNewIssue } from '../../stores/newIssue'
import { openSetup } from '../../stores/onboarding'
import { openSampleProject } from '../../stores/sampleProject'
import { useWorkspaceStore } from '../../stores/workspace'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { Kbd } from '../ui/Kbd'
import { WebGitSummary } from '../WebGitSummary'
import { suggest, type Reason, type Suggestion } from './startSuggestions'

const REASONS: Record<Reason, { icon: IconName; tone: Tone; action: string; why: (when: string) => string }> = {
  decision: { icon: 'MessageCircleQuestionMark', tone: 'warning', action: 'Answer', why: () => 'Waits for your answer' },
  mine: { icon: 'CircleDot', tone: 'info', action: 'Continue', why: when => `You are working on this, last changed ${when}` },
  ready: { icon: 'Circle', tone: 'neutral', action: 'Look at it', why: () => 'Ready to start and not assigned' },
}

/** An empty pane: what to do next instead of a blank area. */
export function StartHere({ paneId, isRoot }: { paneId: string; isRoot: boolean }) {
  const closePane = useWorkspaceStore(s => s.closePane)
  const project = useActiveProject()
  const connecting = useProjectStore(s => s.connecting !== null)
  const hasBeads = useHasBeads()

  return (
    <div className="@container h-full overflow-y-auto" data-tour="start-here">
      <div className="mx-auto flex max-w-xl flex-col items-start gap-5 px-6 py-8 @regular:pt-16">
        {!project && !connecting && isWebCompanionBrowser() ? (
          <>
            <Heading title="Choose a project" text="Select No project at the top, then choose a workspace. The badge beside its name shows whether you can edit issues." />
            <details className="text-sm text-(--color-fg-muted)">
              <summary className="cursor-pointer text-(--color-fg)">Missing a project?</summary>
              <p className="mt-2">On the Linux host or in WSL, start the server with <code>--projects-in ~/code</code> to discover Beads projects. Replace <code>~/code</code> with your projects folder, then reconnect.</p>
            </details>
          </>
        ) : !project ? !connecting && (
          <>
            <Heading title="No project is open" text="Pick a project at the top to see its work, or add one." />
            <Actions>
              <Button variant="primary" onClick={() => openAddProject()}>Add a project</Button>
              <Button onClick={openSetup}>Open the setup</Button>
              {!isSample() && <Button onClick={openSampleProject}>Try the sample project</Button>}
            </Actions>
          </>
        ) : hasBeads ? (
          <Work paneId={paneId} />
        ) : (
          <>
            <Heading title="Nothing is open" text="Open a document from OpenSpec to read it here. This project has no work list yet." />
            {!isWebCompanionBrowser() && <Button onClick={() => openAddProject({ address: project })}>Set up Beads</Button>}
          </>
        )}
        {project && !connecting && isWebCompanionBrowser() && <WebGitSummary projectPath={project} />}
        {!isRoot && (
          <Button variant="secondary" onClick={event => { event.stopPropagation(); closePane(paneId) }}>Close pane</Button>
        )}
      </div>
    </div>
  )
}

const Actions = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-2">{children}</div>

function Heading({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h2 className="text-xl font-medium text-(--color-fg)">{title}</h2>
      <p className="mt-1 text-sm text-(--color-fg-muted)">{text}</p>
    </div>
  )
}

function Work({ paneId }: { paneId: string }) {
  const project = useActiveProject()
  const { settings: { actor } } = useSettings()
  const { allTasks, hasData, error } = useTasks()
  const { readyIssues } = useReadyIssues(hasData)
  const { items } = useNeedsYou()
  const suggestions = useMemo(() => {
    const questions = items.flatMap(item => item.kind === 'question' ? [item.issue.id] : [])
    return suggest(allTasks, readyIssues.map(issue => issue.task), actor, questions)
  }, [allTasks, readyIssues, actor, items])

  // The list next to this pane says what is going on in these cases.
  if (error && !hasData) return <Heading title="Nothing is open" text="The issues of this project could not be loaded." />
  if (hasData && allTasks.length === 0) {
    return (
      <>
        <Heading title="Nothing here yet" text="This project has no issues. The first one can be a single sentence about what should happen." />
        <Button variant="primary" onClick={() => openNewIssue(project)}>Create the first issue</Button>
      </>
    )
  }

  return (
    <>
      <Heading
        title="Where do you want to start?"
        text={suggestions.length > 0 ? 'Pick something from the list, or take one of these.' : 'Pick something from the list.'}
      />
      {suggestions.length > 0 && (
        <ul className="flex w-full flex-col gap-2" aria-label="Suggestions">
          {suggestions.map(suggestion => (
            <li key={suggestion.task.id}><SuggestionRow {...suggestion} paneId={paneId} /></li>
          ))}
        </ul>
      )}
      <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-(--color-fg-subtle) pointer-coarse:hidden">
        <span className="flex items-center gap-1.5">
          <Kbd>{shortcutLabel('previewPrevious')}</Kbd><Kbd>{shortcutLabel('previewNext')}</Kbd> move through the list
        </span>
        <span className="flex items-center gap-1.5"><Kbd>{shortcutLabel('focusSearch')}</Kbd> search issues</span>
        <span className="flex items-center gap-1.5"><Kbd>{shortcutLabel('palette')}</Kbd> jump to anything</span>
      </p>
      {!isSample() && (
        <Button variant="link" className="border-0 font-normal" leadingIcon={<Icon name="GraduationCap" size="sm" />} onClick={() => openLearn()}>
          Learn what each tool does
        </Button>
      )}
    </>
  )
}

function SuggestionRow({ task, reason, paneId }: Suggestion & { paneId: string }) {
  const { openTask } = useOpenTask()
  const { icon, tone, action, why } = REASONS[reason]
  return (
    <Button
      variant="ghost"
      onClick={() => {
        // A split has several panes: open it in the one that was clicked.
        useWorkspaceStore.getState().setActivePane(paneId)
        openTask(task.id)
      }}
      className="h-auto w-full justify-start gap-3 rounded-lg border-0 bg-(--color-surface-hi) px-4 py-3 text-left font-normal whitespace-normal hover:bg-(--color-surface-active)"
    >
      <Icon name={icon} className={cn('shrink-0', TONE_CLASSES[tone].glyph)} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium text-(--color-fg)" title={task.title}>{task.title}</span>
        <span className="text-xs text-(--color-fg-muted)">{why(formatRelative(task.updated_at))}</span>
      </span>
      <span className="hidden shrink-0 text-xs text-(--color-fg-muted) @compact:inline">{action}</span>
      <Icon name="ChevronRight" size="sm" className="shrink-0 text-(--color-fg-subtle)" />
    </Button>
  )
}
