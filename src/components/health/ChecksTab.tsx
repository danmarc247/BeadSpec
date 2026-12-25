import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { commands, getStoreHealth, unwrap } from '../../ipc'
import { useOpenTask } from '../../hooks/useOpenTask'
import { cn } from '../../lib/cn'
import { overallText, readCheck, type Answer, type CheckId, type CheckState, type Finding } from '../../lib/health/checks'
import { useGitViews } from '../../stores/moduleSettings'
import { visibleText } from '../../lib/visibleText'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { openSettingsPage } from '../settings/SettingsDialog'
import { TextWithIssues } from '../shared/TextWithIssues'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon, type IconName } from '../ui/Icon'
import { OrphansPanel } from './OrphansPanel'
import { ProjectBackendPanel } from './ProjectBackendPanel'
import { RawOutput } from './RawOutput'

interface Check {
  id: CheckId
  title: string
  command: string
  /** About commits or pull requests, so it goes away with the Git views. */
  git?: boolean
  run: (project: string) => ReturnType<typeof commands.bdDoctor>
}

const CHECKS: readonly Check[] = [
  { id: 'doctor', title: 'Installation and database', command: 'bd doctor', run: commands.bdDoctor },
  { id: 'lint', title: 'Complete descriptions', command: 'bd lint', run: commands.bdLint },
  { id: 'stale', title: 'Forgotten issues', command: 'bd stale', run: commands.bdStale },
  { id: 'orphans', title: 'Finished, but still open', command: 'bd orphans', git: true, run: commands.bdOrphans },
  { id: 'preflight', title: 'Before a pull request', command: 'bd preflight', git: true, run: commands.bdPreflight },
]
const WITHOUT_GIT = CHECKS.filter(check => !check.git)

const STATES: Record<CheckState, { icon: IconName; className: string; label: string }> = {
  good: { icon: 'CircleCheck', className: 'text-(--color-success)', label: 'In order' },
  look: { icon: 'CircleAlert', className: 'text-(--color-accent)', label: 'Worth a look' },
  failed: { icon: 'CircleX', className: 'text-(--color-danger)', label: 'Problem' },
  info: { icon: 'ListChecks', className: 'text-(--color-fg-subtle)', label: 'Checklist' },
  unknown: { icon: 'CircleHelp', className: 'text-(--color-fg-subtle)', label: 'No clear answer' },
  unavailable: { icon: 'CircleMinus', className: 'text-(--color-fg-subtle)', label: 'Not available' },
}

type Answers = Partial<Record<CheckId, Answer>>

/** One after the other, because bd works on one command at a time. */
function useChecks(project: string, checks: readonly Check[]) {
  const [answers, setAnswers] = useState<Answers>({})
  const [round, setRound] = useState(0)
  const [stopped, setStopped] = useState<'bd-missing' | 'not-connected' | null>(null)
  const [running, setRunning] = useState(true)

  useEffect(() => {
    let isCurrent = true
    setAnswers({})
    setStopped(null)
    setRunning(true)
    void (async () => {
      for (const check of checks) {
        const answer = await unwrap(check.run(project)).then(
          text => ({ ok: true, text }),
          reason => ({ ok: false, text: reason instanceof Error ? reason.message : String(reason) }),
        )
        if (!isCurrent) return
        const stop = answer.ok ? null
          : answer.text.includes('bd CLI not found') ? 'bd-missing' as const
          : answer.text.includes('project_not_connected') ? 'not-connected' as const : null
        if (stop) {
          setStopped(stop)
          break
        }
        setAnswers(before => ({ ...before, [check.id]: answer }))
      }
      setRunning(false)
    })()
    return () => { isCurrent = false }
  }, [project, checks, round])

  return { answers, stopped, running, again: () => setRound(number => number + 1) }
}

export function ChecksTab({ project }: { project: string }) {
  const showGitViews = useGitViews()
  const checks = showGitViews ? CHECKS : WITHOUT_GIT
  const { answers, stopped, running, again } = useChecks(project, checks)
  const states = checks.flatMap(({ id }) => {
    const answer = answers[id]
    return answer ? [readCheck(id, answer).state] : []
  })

  return (
    <div className="h-full overflow-y-auto" data-tour="health-checks">
      <div className="@container mx-auto flex max-w-3xl flex-col gap-6 px-6 py-6">
        {stopped === 'bd-missing' ? (
          <ErrorState
            title="The program bd is missing"
            description="BeadSpec+ needs it to check this project. Install Beads, or set the path of bd in Settings."
            retry={again}
            action={<Button variant="ghost" size="sm" onClick={() => openSettingsPage('tools')}>Open tools</Button>}
          />
        ) : stopped === 'not-connected' ? (
          <ErrorState title="This project is not connected" description="Open it again from the project menu, then check again." retry={again} />
        ) : (
          <section aria-label="Checks">
            <div className="mb-3 flex min-h-8 items-center justify-between gap-4">
              <p role="status" className="text-sm text-(--color-fg-muted)">{running ? 'Checking the project…' : overallText(states)}</p>
              <Button variant="secondary" size="sm" loading={running} leadingIcon={<Icon name="RefreshCw" size="sm" />} onClick={again}>Check again</Button>
            </div>
            <ul className="divide-y divide-(--color-border) rounded-lg border border-transparent bg-(--color-surface) px-4 shadow-(--shadow-panel)">
              {checks.map(({ id, title, command }) => (
                <CheckRow key={id} id={id} title={title} command={command} answer={answers[id]} />
              ))}
            </ul>
          </section>
        )}
        {showGitViews && <OrphansPanel project={project} />}
        <StoreSize project={project} />
        <ProjectBackendPanel project={project} />
      </div>
    </div>
  )
}

function CheckRow({ id, title, command, answer }: { id: CheckId; title: string; command: string; answer?: Answer }) {
  const reading = answer && readCheck(id, answer)
  const state = reading && STATES[reading.state]
  return (
    <li data-check={id} className="flex gap-3 py-3.5">
      {state
        ? <Icon name={state.icon} aria-label={state.label} className={cn('mt-0.5 shrink-0', state.className)} />
        : <Icon name="LoaderCircle" className="mt-0.5 shrink-0 animate-spin text-(--color-fg-subtle)" />}
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium text-(--color-fg)">{title}</h3>
        <p className="mt-0.5 text-sm text-pretty text-(--color-fg-muted)">{reading?.text ?? 'Checking…'}</p>
        {reading && reading.findings.length > 0 && <Findings findings={reading.findings} />}
        {answer && <RawOutput label={`What ${command} answered`}><TextWithIssues>{visibleText(answer.text.trim()) || 'Nothing'}</TextWithIssues></RawOutput>}
      </div>
    </li>
  )
}

const SHOWN = 5

function Findings({ findings }: { findings: Finding[] }) {
  const { openTask } = useOpenTask()
  const [showAll, setShowAll] = useState(false)
  return (
    <>
      <ul className="mt-2 flex flex-col gap-0.5">
        {(showAll ? findings : findings.slice(0, SHOWN)).map((finding, index) => {
          const words = (
            <span className="min-w-0">
              <span className="block text-sm text-(--color-fg) [overflow-wrap:anywhere]">{visibleText(finding.title)}</span>
              {finding.detail && <span className="block text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{visibleText(finding.detail)}</span>}
              {finding.fix && <span className="block text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">What helps: {visibleText(finding.fix)}</span>}
            </span>
          )
          return (
            <li key={`${finding.issue ?? finding.title} ${index}`}>
              {finding.issue ? (
                <Button
                  variant="ghost"
                  onClick={() => openTask(finding.issue!, { pin: true })}
                  className="-mx-2 h-auto w-[calc(100%+1rem)] justify-between gap-4 border-0 px-2 py-1.5 text-left font-normal whitespace-normal"
                >
                  {words}
                  <span className="shrink-0 font-mono text-xs text-(--color-fg-subtle)">{finding.issue}</span>
                </Button>
              ) : <div className="py-1.5">{words}</div>}
            </li>
          )
        })}
      </ul>
      {findings.length > SHOWN && !showAll && (
        <Button variant="link" className="mt-1 text-xs" onClick={() => setShowAll(true)}>Show all {findings.length}</Button>
      )}
    </>
  )
}

function StoreSize({ project }: { project: string }) {
  const { data } = useQuery({ queryKey: ['store-health', project], queryFn: () => getStoreHealth(project), staleTime: 60_000 })
  if (!data?.needs_gc || !data.recommended_command) return null
  return (
    <section className="flex gap-3 rounded-lg bg-(--color-warning-subtle) p-4">
      <Icon name="TriangleAlert" className="mt-0.5 shrink-0 text-(--color-warning)" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="text-sm font-medium text-(--color-fg)">The Beads database has grown large</h3>
        <p className="text-sm text-(--color-fg-muted)">
          It uses {Math.round(data.store_size_kb / 1024)} MB for {data.issue_count} issues. This command removes old history and keeps every issue, also the closed ones.
        </p>
        <CopyCommand command={data.recommended_command} />
      </div>
    </section>
  )
}
