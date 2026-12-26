import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import {
  findTopic, productsFor, termsFor, wordingFor,
  type HelpAudience, type HelpModule, type HelpTopic, type ProductHelp, type TopicEntry, type TopicId,
} from '../../lib/help'
import { errorMessage } from '../../lib/errorMessage'
import { SHORTCUTS, shortcutLabel } from '../../lib/shortcuts'
import { isSample } from '../../lib/learn/sample'
import { openAddProject } from '../../stores/addProject'
import { openSetup } from '../../stores/onboarding'
import { goTo } from '../../stores/help'
import { openLearn } from '../../stores/learn'
import { openSettingsPage } from '../settings/SettingsDialog'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { MarkdownView } from '../markdown/MarkdownView'
import { GuideButton } from '../trackers/GuideButton'
import { GuideButton as SessionsGuideButton } from '../past-sessions/GuideButton'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Kbd } from '../ui/Kbd'
import { useToast } from '../../stores/toasts'
import { MODULE_NAMES, useHelpModules } from './useHelp'

const KIND_TITLES: { kind: HelpTopic['kind']; title: string }[] = [
  { kind: 'explain', title: 'Good to know' },
  { kind: 'task', title: 'How to' },
  { kind: 'error', title: 'When something is wrong' },
]

const OPENS = {
  setup: { label: 'Open the setup', run: () => openSetup() },
  'add-project': { label: 'Add a project', run: () => openAddProject() },
}

function TopicLink({ id, title }: { id: string; title: string }) {
  return (
    <Button variant="link" className="justify-start border-0 py-1 text-left text-sm font-normal whitespace-normal" onClick={() => goTo({ kind: 'topic', id })}>
      {title}
    </Button>
  )
}

export function HomePage({ audience, viewTopic }: { audience: HelpAudience; viewTopic?: TopicId }) {
  const { isOn } = useHelpModules()
  const current = viewTopic && findTopic(viewTopic, audience)?.product.id
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {!isSample() && <Button size="sm" leadingIcon={<Icon name="GraduationCap" size="sm" />} onClick={() => openLearn()}>Learn</Button>}
        <Button size="sm" leadingIcon={<Icon name="Keyboard" size="sm" />} onClick={() => goTo({ kind: 'shortcuts' })}>Keyboard shortcuts</Button>
        <Button size="sm" leadingIcon={<Icon name="BookOpen" size="sm" />} onClick={() => goTo({ kind: 'words' })}>Words</Button>
        <Button size="sm" leadingIcon={<Icon name="Scale" size="sm" />} onClick={() => openSettingsPage('credits')}>Credits</Button>
      </div>
      <div className="divide-y divide-(--color-border) border-y border-(--color-border)">
        {productsFor(audience).map(product => (
          <details key={product.id} open={product.id === current} className="group">
            <summary className="flex cursor-pointer list-none items-start gap-2 py-3 text-sm">
              <Icon name="ChevronRight" size="sm" className="mt-0.5 shrink-0 text-(--color-fg-subtle) transition-transform group-open:rotate-90 motion-reduce:transition-none" />
              <span className="min-w-0">
                <span className="font-semibold">{product.name}</span>
                {!isOn(product.module) && <Badge variant="muted" className="ml-2">Switched off</Badge>}
                <span className="mt-0.5 block text-(--color-fg-muted)">{wordingFor(product.summary, audience)}</span>
              </span>
            </summary>
            <div className="space-y-3 pb-4 pl-6">
              {KIND_TITLES.map(({ kind, title }) => {
                const topics = product.topics.filter(topic => topic.kind === kind)
                return topics.length > 0 && (
                  <section key={kind}>
                    <h3 className="mb-0.5 text-xs text-(--color-fg-muted)">{title}</h3>
                    <ul>{topics.map(topic => <li key={topic.id}><TopicLink id={topic.id} title={topic.title} /></li>)}</ul>
                  </section>
                )
              })}
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}

export function TopicPage({ entry: { topic, product }, audience }: { entry: TopicEntry; audience: HelpAudience }) {
  const commands = audience === 'developer' ? topic.commands ?? [] : []
  const related = (topic.related ?? []).flatMap(id => findTopic(id, audience) ?? [])
  return (
    <div className="space-y-5">
      <SwitchedOff module={product.module} />
      <MarkdownView source={wordingFor(topic.text, audience)} project={null} />

      {topic.opens === 'tracker-guide' && <GuideButton variant="primary" />}
      {topic.opens === 'session-search' && <SessionsGuideButton variant="primary" />}
      {topic.opens && topic.opens !== 'tracker-guide' && topic.opens !== 'session-search' && <Button variant="primary" onClick={OPENS[topic.opens].run}>{OPENS[topic.opens].label}</Button>}

      {topic.shortcuts && topic.shortcuts.length > 0 && (
        <dl className="space-y-1 text-sm">
          {topic.shortcuts.map(id => (
            <div key={id} className="flex items-center justify-between gap-3">
              <dt className="text-(--color-fg-muted)">{SHORTCUTS[id].description}</dt>
              <dd><Kbd>{shortcutLabel(id)}</Kbd></dd>
            </div>
          ))}
        </dl>
      )}

      {commands.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold">In a terminal</h3>
          <ul className="space-y-3">
            {commands.map(({ command, does, changes }) => (
              <li key={command}>
                <CopyCommand command={command} />
                <MarkdownView className="mt-1" source={`${does} ${changes ? `**Changes data:** ${changes}` : 'Only reads.'}`} project={null} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {related.length > 0 && (
        <nav aria-label="Read next" data-related>
          <h3 className="mb-1 text-sm font-semibold">Read next</h3>
          <ul>{related.map(next => <li key={next.topic.id}><TopicLink id={next.topic.id} title={next.topic.title} /></li>)}</ul>
        </nav>
      )}

      <Source topic={topic} product={product} />
    </div>
  )
}

/** Help stays readable for a module that is off, but nobody should look for its view in vain. */
function SwitchedOff({ module }: { module: HelpModule }) {
  const { isOn, switchOn } = useHelpModules()
  if (module === null || isOn(module)) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-(--color-surface-hi) px-3 py-2 text-sm">
      <span>{MODULE_NAMES[module]} is switched off.</span>
      <Button size="sm" onClick={() => switchOn(module)}>Switch on {MODULE_NAMES[module]}</Button>
    </div>
  )
}

const DATE = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

function Source({ topic, product }: { topic: HelpTopic; product: ProductHelp }) {
  const { toast } = useToast()
  const { label, url } = topic.source ?? product.source
  return (
    <footer data-source className="border-t border-(--color-border) pt-3 text-xs text-(--color-fg-muted)">
      <p>
        Checked{product.checked.version && ` with ${product.name} ${product.checked.version}`} on {DATE.format(new Date(product.checked.date))}.
      </p>
      <Button
        variant="link"
        className="border-0 text-xs font-normal"
        trailingIcon={<Icon name="ExternalLink" size="sm" />}
        title={url}
        onClick={() => { openUrl(url).catch(error => toast(`Could not open the link: ${errorMessage(error, 'Unknown error')}`)) }}
      >
        {label}
      </Button>
    </footer>
  )
}

export function WordsPage({ term: wanted, audience }: { term?: string; audience: HelpAudience }) {
  const [terms] = useState(() => [...termsFor(audience)].sort((a, b) => a.term.term.localeCompare(b.term.term)))
  // Two products can have the same word; the first one gets the focus.
  const target = terms.find(({ term }) => term.id === wanted)
  return (
    <dl className="divide-y divide-(--color-border)">
      {terms.map(entry => {
        const { term, product } = entry
        const isTarget = entry === target
        return (
          <div key={`${product.id}:${term.id}`} className={`py-2.5 text-sm ${isTarget ? 'bg-(--color-accent-subtle)' : ''}`}>
            <dt tabIndex={isTarget ? -1 : undefined} data-help-target={isTarget || undefined} className="font-medium outline-none">
              {term.term}
              <span className="ml-2 text-xs font-normal text-(--color-fg-muted)">{[product.name, ...(term.also ?? [])].join(' · ')}</span>
            </dt>
            <dd className="mt-0.5 text-(--color-fg-muted)">{wordingFor(term.meaning, audience)}</dd>
          </div>
        )
      })}
    </dl>
  )
}
