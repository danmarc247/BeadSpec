import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { CitySkyline, type SkylineBuilding } from '../shared/CitySkyline'
import { SearchField } from '../shared/SearchField'
import { CityDiagram } from './CityDiagram'
import { GLOSSARY, searchGlossary } from './glossary'

const DOCS_URL = 'https://docs.gascity.com'
const SOURCE_URL = 'https://github.com/gastownhall/gascity'

const SAMPLE: SkylineBuilding[] = [
  { name: 'web-shop', agents: ['working', 'working', 'idle', 'idle', 'stopped', 'working'] },
  { name: 'mobile-app', agents: ['working', 'idle', 'stopped'] },
  { name: 'website', agents: ['idle', 'working', 'stopped', 'idle', 'idle', 'stopped', 'working', 'stopped', 'idle'] },
  { name: 'HQ', agents: ['working'] },
]

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'ListPlus', title: 'You write the work down', text: 'As beads, by hand or from an OpenSpec change.' },
  { icon: 'Send', title: 'You hand it out', text: 'Sling a bead to an agent, or let an order do it for you.' },
  { icon: 'Bot', title: 'Agents do it', text: 'Gas City starts a session. It claims the bead and works on the code.' },
  { icon: 'MailQuestion', title: 'You hear back', text: 'The bead closes, or an agent sends you mail when it needs a decision.' },
]

const TOOLS: { name: string; does: string; text: string }[] = [
  { name: 'OpenSpec', does: 'says what to build', text: 'Specs and planned changes, as text files in your project.' },
  { name: 'Beads', does: 'keeps track of the work', text: 'Every task, its state and what blocks it.' },
  { name: 'Gas City', does: 'gets the work done', text: 'Agents take tasks from Beads and work on them.' },
  { name: 'BeadSpec', does: 'shows you all three', text: 'This app. It turns changes into beads, and shows who works on them.' },
]

export function AboutTab() {
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-xl">
          <h2 className="text-xl font-semibold text-balance">Gas City runs a team of coding agents on your projects</h2>
          <p className="mt-2 text-sm leading-6 text-(--color-fg-muted)">
            It is a free, separate program called <code className="font-mono text-(--color-fg)">gc</code>. One agent in a terminal is easy to follow. With many agents you need
            something that starts them, hands out the work and restarts what fails. Gas City does that, and BeadSpec shows you what is going on.
          </p>
        </div>
        <figure>
          <CitySkyline buildings={SAMPLE} height={112} label="Example drawing: four buildings whose windows show what each agent does" />
          <figcaption className="mt-1 text-xs text-(--color-fg-muted)">A building is a project. A blue window is an agent at work.</figcaption>
        </figure>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">How the parts fit together</h3>
        <CityDiagram />
      </section>

      <section>
        <h3 className="mb-3 text-sm font-semibold">What happens with a task</h3>
        <ol className="grid gap-x-6 gap-y-4 @sm:grid-cols-2 @lg:grid-cols-4">
          {STEPS.map(step => (
            <li key={step.title} className="border-t-2 border-(--color-border-strong) pt-3">
              <Icon name={step.icon} className="text-(--color-accent)" />
              <p className="mt-2 text-sm font-medium">{step.title}</p>
              <p className="mt-1 text-sm text-(--color-fg-muted)">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Gas City, Beads and OpenSpec</h3>
        <dl className="divide-y divide-(--color-border) rounded-lg border border-(--color-border) bg-(--color-surface)">
          {TOOLS.map(tool => (
            <div key={tool.name} className="grid gap-x-6 px-4 py-3 text-sm @sm:grid-cols-[16rem_minmax(0,1fr)]">
              <dt><strong className="font-semibold">{tool.name}</strong> {tool.does}</dt>
              <dd className="text-(--color-fg-muted)">{tool.text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-(--color-fg-muted)">Beads and OpenSpec also work without Gas City. Gas City needs Beads, and knows nothing about OpenSpec.</p>
      </section>

      <Glossary />

      <section className="flex flex-wrap gap-2">
        <Button size="sm" leadingIcon={<Icon name="BookOpen" size="sm" />} onClick={() => void openUrl(DOCS_URL)}>Gas City documentation</Button>
        <Button size="sm" variant="ghost" leadingIcon={<Icon name="Code" size="sm" />} onClick={() => void openUrl(SOURCE_URL)}>Source code</Button>
      </section>
    </div>
  )
}

function Glossary() {
  const [search, setSearch] = useState('')
  const terms = searchGlossary(search)
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Words you will see</h3>
        <SearchField label="Search the words" value={search} onChange={setSearch} />
      </div>
      <p role="status" className="sr-only">{terms.length} of {GLOSSARY.length} words</p>
      {terms.length === 0
        ? <p className="py-4 text-sm text-(--color-fg-muted)">No word matches “{search}”. The Gas City documentation may have it.</p>
        : (
          <dl className="gap-x-8 @md:columns-2">
            {terms.map(term => (
              <div key={term.id} className="break-inside-avoid border-b border-(--color-border) py-2.5 text-sm">
                <dt className="font-medium">
                  {term.term}
                  {term.also && <span className="ml-2 text-xs font-normal text-(--color-fg-muted)">{term.also.join(', ')}</span>}
                </dt>
                <dd className="mt-0.5 text-(--color-fg-muted)">{term.meaning}</dd>
              </div>
            ))}
          </dl>
        )}
    </section>
  )
}
