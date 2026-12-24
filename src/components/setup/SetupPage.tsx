import { useState, type ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { ToolActionKind, ToolStatus } from '../../bindings'
import { useToolsReport } from '../../hooks/useTools'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { wordingFor, type TopicId, type Wording } from '../../lib/help'
import { INTRODUCTIONS } from '../../lib/learn'
import { isSample } from '../../lib/learn/sample'
import type { TabKey } from '../../lib/tabs'
import { toolFacts, type ToolId } from '../../lib/toolFacts'
import { openIntroduction, openLearn } from '../../stores/learn'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { HelpLink } from '../help/HelpLink'
import { useHideTab } from '../layout/hideTab'
import { TOOL_ICONS } from '../learn/toolIcons'
import { MarkdownView } from '../markdown/MarkdownView'
import { openSettingsPage } from '../settings/SettingsDialog'
import { ToolManager } from '../tools/ToolManager'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { placeOf } from './place'
import { useLookAgain } from './useLookAgain'

interface SetupPageProps {
  tool: ToolId
  title: string
  /** The help topic about the tool. */
  topic: TopicId
  project: string | null
  /** The tab this page is in, which can be hidden from here. */
  tab: TabKey
  /** Where the commands run, such as "on this computer". */
  where?: string
  /** Something that has to be known first, such as a licence, or why it cannot be used here. */
  notice?: ReactNode
  /** The steps. Without them the tool cannot be used in this project. */
  children?: ReactNode
  /** A longer explanation below the page. */
  more?: ReactNode
  'data-tour'?: string
}

/**
 * What a view shows while its tool is missing or not set up. The same order everywhere: what it is,
 * why, how, what it changes, and where to read more. The texts come from lib/toolFacts.
 */
export function SetupPage({ tool, title, topic, project, tab, where, notice, children, more, 'data-tour': tour = 'tool-setup' }: SetupPageProps) {
  const role = useModuleSettingsStore(s => s.role)
  const { hide, reasonToKeep, hidden } = useHideTab()
  const { state, look } = useLookAgain(project)
  const facts = toolFacts(tool)
  const read = (text: Wording) => wordingFor(text, role)
  const introduction = INTRODUCTIONS.find(entry => entry.tool === tool)
  const { site } = facts

  return (
    <div className="h-full overflow-y-auto" data-tour={tour}>
      <article aria-labelledby={`setup-${tool}`} className="@container mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-8">
        <header className="flex gap-4">
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-(--color-surface-hi) text-(--color-fg-muted)">
            <Icon name={TOOL_ICONS[tool]} size="lg" />
          </span>
          <div className="min-w-0">
            <h2 id={`setup-${tool}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xl font-semibold text-balance">
              {title}
              <Badge variant="muted" className="font-normal">{facts.needed ? 'Needed for issues' : 'Optional'}</Badge>
            </h2>
            <SetupText className="mt-1">{read(facts.summary)}</SetupText>
          </div>
        </header>

        {notice}

        <Section title="Why it is useful">
          <SetupText>{read(facts.details.use)}</SetupText>
          <SetupText>{`**Example:** ${read(facts.details.example)}`}</SetupText>
          <SetupText>{`**Do you need it?** ${read(facts.details.need)}`}</SetupText>
        </Section>

        {children && (
          <Section title="Set it up">
            {where && (
              <p className="text-sm text-(--color-fg-muted)">
                {role === 'manager' ? `These steps happen ${where}. The later ones are usually done by a developer.` : `Run the commands in a terminal ${where}.`}
              </p>
            )}
            <ol className="flex flex-col gap-5 rounded-lg bg-(--color-surface) p-5 shadow-(--shadow-panel)">{children}</ol>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button loading={state === 'looking'} leadingIcon={<Icon name="RefreshCw" size="sm" />} onClick={() => void look()}>Look again</Button>
              <span role="status" className="text-xs text-(--color-fg-muted)">
                {state === 'done' ? 'BeadSpec+ looked again. The steps show what it found.'
                  : state === 'failed' ? 'BeadSpec+ could not read the project folder.'
                  : 'After a step was done outside BeadSpec+.'}
              </span>
            </div>
          </Section>
        )}

        {children && facts.changes && (
          <Section title="What it changes"><SetupText>{read(facts.changes)}</SetupText></Section>
        )}

        <Section title="Read more">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {!isSample() && (
              <Button variant="link" className="text-sm" onClick={() => introduction ? openIntroduction(introduction.id) : openLearn()}>
                {introduction ? 'Introduction in a sample project' : 'What each tool does'}
              </Button>
            )}
            <HelpLink topic={topic} text="Help" />
            {site && (
              <Button variant="link" className="text-sm" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(site.url)}>{site.label}</Button>
            )}
          </div>
        </Section>

        {!hidden.includes(tab) && reasonToKeep(tab) === null && (
          <footer className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-(--color-border) pt-4 text-sm text-(--color-fg-muted)">
            <p>{facts.needed ? 'If you do not need issues here:' : 'If you do not want to use it:'}</p>
            <Button size="sm" leadingIcon={<Icon name="EyeOff" size="sm" />} onClick={event => hide(tab, event.currentTarget)}>Hide this tab</Button>
          </footer>
        )}
      </article>
      {more && <div className="mx-auto max-w-6xl border-t border-(--color-border) p-5">{more}</div>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-(--color-fg)">{title}</h3>
      {children}
    </section>
  )
}

export function SetupText({ children, className }: { children: string; className?: string }) {
  return <MarkdownView source={children} project={null} className={cn('learn-text text-(--color-fg-muted) [&_code]:whitespace-nowrap', className)} />
}

/** Something to know before the steps. Amber is kept for what is stuck, and a missing tool is not. */
export function SetupNotice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="note" className="flex gap-3 rounded-lg bg-(--color-surface) p-4 text-sm shadow-(--shadow-panel)">
      <Icon name="Info" className="mt-0.5 shrink-0 text-(--color-info)" />
      <div className="min-w-0">
        <p className="font-medium text-(--color-fg)">{title}</p>
        <div className="mt-0.5 text-(--color-fg-muted)">{children}</div>
      </div>
    </div>
  )
}

export function SetupStep({ number, title, done = false, children }: { number: number; title: ReactNode; done?: boolean; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 gap-3">
      <span
        aria-hidden
        className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums', done ? 'border-(--color-success) text-(--color-success)' : 'border-(--color-border-strong) text-(--color-fg-muted)')}
      >
        {done ? <Icon name="Check" size="sm" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2 text-sm text-(--color-fg-muted)">
        <h4 className={cn('leading-6 font-medium', !done && 'text-(--color-fg)')}>{title}{done && <span className="sr-only"> (done)</span>}</h4>
        {children}
      </div>
    </li>
  )
}

/** A command to copy. Managers see it on request, to pass it on. */
export function SetupCommand({ command }: { command: string }) {
  const role = useModuleSettingsStore(s => s.role)
  if (role === 'developer') return <CopyCommand command={command} className="w-full" />
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-xs">For a developer: the command</summary>
      <CopyCommand command={command} className="mt-2" />
    </details>
  )
}

interface InstallStepProps {
  number: number
  /** Id in the tools report. */
  id: 'bd' | 'openspec' | 'gc' | 'gitnexus' | 'ruflo'
  name: string
  project: string | null
  /** The view found out itself that the version is too old. */
  tooOld?: boolean
  /** What else to know about the version. */
  children?: ReactNode
}

/** Installs a tool that BeadSpec+ can install: the command to copy, and a button that runs it after a confirmation. */
export function InstallStep({ number, id, name, project, tooOld = false, children }: InstallStepProps) {
  const { data, error, isPending } = useToolsReport(project)
  const [open, setOpen] = useState(false)
  const tool = data?.tools.find(entry => entry.id === id)
  const isOld = tooOld || tool?.status === 'outdated_unsupported'

  if (tool?.installed && !isOld) {
    return <SetupStep number={number} done title={`${name} is installed${tool.installed_version ? `, version ${tool.installed_version}` : ''}`} />
  }
  const action: ToolActionKind = tool?.installed ? 'update' : 'install'
  const label = `${action === 'update' ? 'Update' : 'Install'} ${name}`
  return (
    <SetupStep number={number} title={label}>
      {children}
      {isPending ? <div role="status" aria-label={`Looking for ${name}`} className="w-full"><Skeleton className="h-8 w-full rounded-md" /></div>
        : tool && open ? <div className="w-full"><ToolManager targetPath={project} only={id} start={action} /></div>
        : error ? <p>BeadSpec+ could not look for the program: {errorMessage(error)}</p>
        : tool && <Install tool={tool} action={action} label={label} onOpen={() => setOpen(true)} />}
      {/* Settings has no path for Gas City. */}
      {id !== 'gc' && <PathLink program={id} project={project} />}
    </SetupStep>
  )
}

/** For a program that BeadSpec+ does not find although it is there. The paths in Settings are only for this computer. */
export function PathLink({ program, project }: { program: string; project: string | null }) {
  const manager = useModuleSettingsStore(s => s.role) === 'manager'
  const place = project ? placeOf(project) : null
  if (place && place.kind !== 'local') {
    return <SetupText className="text-xs">{`If it is installed ${place.where} already, ${manager ? 'a developer has to set it up so that BeadSpec+ finds it.' : 'its folder has to be on the `PATH` there for BeadSpec+ to find it.'}`}</SetupText>
  }
  return <Button variant="link" className="text-xs" onClick={() => openSettingsPage('paths', program)}>It is installed, but BeadSpec+ does not find it</Button>
}

function Install({ tool, action, label, onOpen }: { tool: ToolStatus; action: 'install' | 'update'; label: string; onOpen: () => void }) {
  const plan = tool.plans[action]
  if (!plan.supported) return <>{plan.notes.map(note => <SetupText key={note}>{note}</SetupText>)}</>
  return (
    <>
      <SetupCommand command={plan.command_preview} />
      {plan.notes.map(note => <SetupText key={note}>{note}</SetupText>)}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="primary" size="lg" onClick={onOpen}>{label}</Button>
        <span className="text-xs">You see the command again before it runs.</span>
      </div>
    </>
  )
}
