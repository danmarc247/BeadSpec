import { useState, type ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { wordingFor, type HelpAudience, type Wording } from '../../lib/help'
import {
  forReader, GAPS, INTRO, SETUPS, STEPS, STORY, storyText, TOOLS, TOOLS_CHECKED,
  type Keeper, type Setup, type StoryStep, type ToolFacts,
} from '../../lib/toolFacts'
import { cn } from '../../lib/cn'
import { MarkdownView } from '../markdown/MarkdownView'
import { openIntroduction } from '../../stores/learn'
import { INTRODUCTIONS } from '../../lib/learn'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { TOOL_ICONS } from './toolIcons'
import { ToolsPicture } from './ToolsPicture'

const SECTIONS = [
  { id: 'learn-factory', title: 'Software factories' },
  { id: 'learn-tools', title: 'What each tool does' },
  { id: 'learn-story', title: 'How they work together' },
  { id: 'learn-gaps', title: 'What does not happen automatically' },
] as const

const SOFTWARE_FACTORY: Wording = {
  manager: `A **software factory** is a repeatable way of building software where written plans, an ordered work list, AI workers, and human decisions connect step by step instead of living in separate chat threads.

**Why teams need one.** Ad-hoc chats work for one quick change, but they break down when several tasks run in parallel: decisions get buried, requirements drift, and nobody can tell what is ready or what is stuck. Keeping plans, work items, and checkpoints together makes delivery predictable.

**How BeadSpec+ supports it.** BeadSpec+ gives you one place to read plans, follow **Progress**, answer blockers in **Needs you**, supervise **Agent teams**, and track **Costs** — while every underlying file stays owned by your project.`,
  developer: `A **software factory** is a repeatable engineering pipeline where written specs, a durable dependency graph, coding agents, and verification checks operate on plain repository files instead of disposable chat transcripts.

**Why you need one.** Once coding agents generate changes across several tasks in parallel, pure chat workflows lose context across restarts, forget what blocks what, and hide stalled work or runaway token burn. A factory model keeps specifications, issue state, agent handoffs, and checks inspectable and resumable.

**How BeadSpec+ supports it.** BeadSpec+ acts as the desktop and web control window over independent open tools — [OpenSpec](https://openspec.dev) for plans and requirements, [Beads](https://github.com/gastownhall/beads) for durable issues and dependencies, [Gas City](https://gascity.com) for multi-agent orchestration, and [GitNexus](https://www.npmjs.com/package/gitnexus) for code impact — adding **Needs you**, **Progress**, **Costs**, and review loops without locking in your data.`,
}

/** What each tool does, how they work together on one piece of work, and where that breaks. */
export function ToolsPage({ audience }: { audience: HelpAudience }) {
  const read = (text: Wording) => wordingFor(text, audience)
  return (
    <div className="@container mx-auto w-full max-w-5xl space-y-12 px-5 py-6">
      <section>
        <h2 className="text-xl font-semibold text-balance">Which tool does what?</h2>
        <Text className="mt-2 max-w-3xl">{read(INTRO)}</Text>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-(--color-fg-subtle)">
          {audience === 'manager'
            ? 'New to BeadSpec+? Start with Work items first, then read Plans. Expand any row below for examples and limits, or open Introductions to try a guided walkthrough in the sample project.'
            : 'New to BeadSpec+? Start with Beads, which is the only required tool. Expand any row below for usage and limits, or open Introductions for guided walkthroughs in the sample project.'}
        </p>
        <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-2">
          {SECTIONS.map(({ id, title }) => <Button key={id} size="sm" onClick={() => jumpTo(id)}>{title}</Button>)}
        </nav>
      </section>

      <Section {...SECTIONS[0]}>
        <div className="rounded-xl border border-(--color-border) bg-(--color-surface) p-5">
          <Text className="max-w-3xl">{read(SOFTWARE_FACTORY)}</Text>
        </div>
      </Section>

      <Section {...SECTIONS[1]}>
        <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
          {forReader<ToolFacts>(TOOLS, audience).map(tool => <ToolRow key={tool.id} tool={tool} read={read} />)}
        </ul>
      </Section>

      <Section {...SECTIONS[2]}>
        <Text className="max-w-3xl">{read(STORY)}</Text>
        <Story audience={audience} />
      </Section>

      <Section {...SECTIONS[3]}>
        <dl className="divide-y divide-(--color-border) border-y border-(--color-border)">
          {forReader(GAPS, audience).map(gap => (
            <div key={gap.id} className="grid gap-x-8 gap-y-1 py-4 @regular:grid-cols-[16rem_minmax(0,1fr)]">
              <dt className="text-sm font-semibold text-balance"><Text strong>{read(gap.title)}</Text></dt>
              <dd><Text>{read(gap.text)}</Text></dd>
            </div>
          ))}
        </dl>
        <Text className="mt-6 max-w-3xl text-xs">{read(TOOLS_CHECKED)}</Text>
      </Section>
    </div>
  )
}

function jumpTo(id: string) {
  const heading = document.getElementById(id)
  heading?.scrollIntoView({ block: 'start' })
  heading?.focus({ preventScroll: true })
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h3 id={id} tabIndex={-1} className="mb-3 scroll-mt-4 text-lg font-semibold outline-none">{title}</h3>
      {children}
    </section>
  )
}

function Text({ children, className, strong = false }: { children: string; className?: string; strong?: boolean }) {
  return <MarkdownView source={children} project={null} className={cn('learn-text leading-6', !strong && 'text-(--color-fg-muted)', className)} />
}

/** The short answer for every tool at a glance; the details render only when expanded. */
function ToolRow({ tool, read }: { tool: ToolFacts; read: (text: Wording) => string }) {
  const [open, setOpen] = useState(false)
  const { use, example, limits, need, missing } = tool.details
  const intro = INTRODUCTIONS.find(entry => entry.tool === tool.id)
  return (
    <li>
      <details className="group" onToggle={e => setOpen(e.currentTarget.open)}>
        <summary className="grid cursor-pointer list-none grid-cols-[1rem_minmax(0,1fr)] gap-x-3 py-4 @regular:grid-cols-[1rem_15rem_minmax(0,1fr)]">
          <Icon name="ChevronRight" size="sm" className="mt-1.5 text-(--color-fg-subtle) transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          <span className="flex items-start gap-2 text-sm leading-6 font-semibold">
            <Icon name={TOOL_ICONS[tool.id]} className="mt-1 shrink-0 text-(--color-fg-muted)" />
            <span className="min-w-0">{read(tool.name)}</span>
          </span>
          <span className="col-start-2 grid gap-1 @regular:col-start-3">
            <Text strong>{read(tool.summary)}</Text>
            <Text>{`**Stores:** ${read(tool.stores)}`}</Text>
          </span>
        </summary>
        {open && (
          <div className="pb-6 pl-7 @regular:pl-[17.75rem]">
            <dl className="grid gap-x-8 gap-y-4 @regular:grid-cols-2">
              <Fact name="Day to day">{read(use)}</Fact>
              <Fact name="Example">{read(example)}</Fact>
              <Fact name="What it does not do">{read(limits)}</Fact>
              {tool.changes && <Fact name="What it changes">{read(tool.changes)}</Fact>}
              <Fact name="Do you need it?">{read(need)}</Fact>
              <Fact name="If it is missing">{read(missing)}</Fact>
            </dl>
            {(intro || tool.site) && (
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                {intro && <Button size="sm" leadingIcon={<Icon name="GraduationCap" size="sm" />} onClick={() => openIntroduction(intro.id)}>Try it step by step</Button>}
                {tool.site && (
                  <Button variant="link" className="text-sm" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(tool.site!.url)}>
                    {tool.site.label}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </details>
    </li>
  )
}

function Fact({ name, children }: { name: string; children: string }) {
  return (
    <div>
      <dt className="text-xs font-medium">{name}</dt>
      <dd className="mt-0.5"><Text>{children}</Text></dd>
    </div>
  )
}

function Story({ audience }: { audience: HelpAudience }) {
  const [{ setup, plays }, choose] = useState<{ setup: Setup; plays: number }>({ setup: SETUPS[1], plays: 0 })
  const steps = STEPS.filter(step => step.setups.includes(setup.id))
  return (
    <>
      <div role="group" aria-label="Tools in use" className="mt-4 flex flex-wrap gap-2">
        {SETUPS.map(choice => (
          <Button key={choice.id} aria-pressed={choice.id === setup.id} onClick={() => choose({ setup: choice, plays: plays + 1 })}>{choice.name}</Button>
        ))}
      </div>
      <Text className="mt-3">{wordingFor(setup.fits, audience)}</Text>
      {/* A new picture for each press, so that its arrows move again. Pressing the current choice repeats them. */}
      <ToolsPicture key={plays} setup={setup.id} audience={audience} />
      <ol aria-label={`Steps: ${setup.name}`} className="mt-6 divide-y divide-(--color-border) border-y border-(--color-border)">
        {steps.map((step, index) => <StepRow key={step.id} step={step} number={index + 1} setup={setup} audience={audience} />)}
      </ol>
    </>
  )
}

const KEEPER_ICONS: Record<Keeper, IconName> = { beads: 'ListTodo', openspec: 'FileText', code: 'Code', nobody: 'CircleOff' }
const PASSED_ICONS: Record<StoryStep['passed']['how'], IconName> = { copied: 'Copy', linked: 'Link', nothing: 'Minus' }

function StepRow({ step, number, setup, audience }: { step: StoryStep; number: number; setup: Setup; audience: HelpAudience }) {
  const read = (text: Wording) => storyText(text, audience, setup)
  return (
    <li className="grid gap-x-8 gap-y-3 py-5 @regular:grid-cols-2">
      <div className="flex gap-3">
        <span aria-hidden className="w-5 shrink-0 text-sm leading-6 text-(--color-fg-subtle) tabular-nums">{number}</span>
        <div className="min-w-0">
          <h4 className="text-sm leading-6 font-semibold">{read(step.title)}</h4>
          <Text className="mt-1">{read(step.text)}</Text>
        </div>
      </div>
      <dl className="grid content-start gap-3 @max-regular:pl-8">
        <StepFact icon={KEEPER_ICONS[step.truth.keeper]} name="Where to check">{read(step.truth.text)}</StepFact>
        <StepFact icon={PASSED_ICONS[step.passed.how]} name="Copied or linked">{read(step.passed.text)}</StepFact>
      </dl>
    </li>
  )
}

function StepFact({ icon, name, children }: { icon: IconName; name: string; children: string }) {
  return (
    <div className="grid grid-cols-[1.5rem_minmax(0,1fr)]">
      <dt className="contents text-xs leading-6 font-medium">
        <Icon name={icon} size="sm" className="mt-1.5 text-(--color-fg-subtle)" />
        <span className="text-xs leading-6 font-medium">{name}</span>
      </dt>
      <dd className="col-start-2"><Text>{children}</Text></dd>
    </div>
  )
}
