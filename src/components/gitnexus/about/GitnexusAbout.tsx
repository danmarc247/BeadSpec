import { Fragment, type ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { GITNEXUS_HELP, GITNEXUS_LICENCE } from '../../../lib/help/content/gitnexus'
import { Flow } from '../../explainer/Flow'
import { DiagramArrow, FactList } from '../../explainer/parts'
import { HelpLink } from '../../help/HelpLink'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../ui/useToast'
import { EXAMPLE } from './example'
import { MapDiagram } from './MapDiagram'

const Path = ({ children }: { children: string }) => <code className="font-mono text-(--color-fg)">{children}</code>

const STORED: { name: string; text: ReactNode }[] = [
  {
    name: 'In your project',
    text: <>The map, in the folder <Path>.gitnexus</Path>. Git ignores it. It also holds copies of your source text, so treat it like the source itself. In our tests it took 5 MB for 12 files and 61 MB for 601 files.</>,
  },
  { name: 'In your home folder', text: <>A list of the projects you have indexed, also in a folder <Path>.gitnexus</Path>.</> },
  {
    name: 'On the internet',
    text: 'BeadSpec uploads nothing, and the commands it uses work on files on your computer. On its first run GitNexus may try to download an add-on for its own text search. BeadSpec does not need that add-on.',
  },
]

const LIMITS: { name: string; text: ReactNode }[] = [
  { name: 'It is a snapshot', text: 'The map describes one commit. It is out of date after new commits, and it does not contain edits you have not committed.' },
  {
    name: 'No callers is no proof',
    text: <>Code that is started by name is easy to miss. In Harbor, a table of jobs starts <Path>cleanOldPositions</Path>, and GitNexus finds nothing that calls it. Search all text before you delete anything.</>,
  },
  { name: 'Risk is a count', text: 'The level comes from the number of functions and flows. It knows nothing about what matters to your users.' },
  { name: 'Large files are left out', text: 'GitNexus skips files over 512 KB.' },
]

/** "What is GitNexus?" Every text is our own; its licence does not allow copying it into BeadSpec. */
export function GitnexusAbout() {
  const { toast } = useToast()
  const open = (url: string) => { openUrl(url).catch(error => toast(`Could not open the link: ${String(error)}`)) }
  return (
    <div data-tour="gitnexus-about" className="@container mx-auto w-full max-w-6xl space-y-8 p-5">
      <section className="max-w-2xl">
        <h2 className="text-xl font-semibold text-balance">GitNexus draws a map of your code</h2>
        <p className="mt-2 text-sm leading-6 text-(--color-fg-muted)">
          It is a separate, optional program. It reads your source code and records which function calls which. BeadSpec uses that map to answer two
          questions: how does this code run, and what else can break when you change it? You can use everything else in BeadSpec without it.
        </p>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">How code becomes a map</h3>
        <MapDiagram />
      </section>

      <Example />

      <section>
        <h3 className="mb-2 text-sm font-semibold">What it stores, and where</h3>
        <FactList facts={STORED} />
      </section>

      <section>
        <div className="mb-2 flex items-center gap-1">
          <h3 className="text-sm font-semibold">What the map cannot tell you</h3>
          <HelpLink topic="gitnexus.limits" />
        </div>
        <FactList facts={LIMITS} />
      </section>

      <section className="max-w-2xl text-sm">
        <h3 className="mb-2 font-semibold">Free for noncommercial use only</h3>
        <p className="leading-6 text-(--color-fg-muted)">
          GitNexus is under the {GITNEXUS_LICENCE.name} licence. For commercial work you need a separate licence from its authors. This is not the licence of
          BeadSpec. BeadSpec does not contain GitNexus and installs it only when you say so.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" leadingIcon={<Icon name="Scale" size="sm" />} onClick={() => open(GITNEXUS_LICENCE.url)}>Read the licence</Button>
          <Button size="sm" variant="ghost" leadingIcon={<Icon name="Code" size="sm" />} onClick={() => open(GITNEXUS_HELP.source.url)}>{GITNEXUS_HELP.source.label}</Button>
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Words you will see</h3>
        <FactList facts={GITNEXUS_HELP.terms.map(({ term, meaning }) => ({ name: term, text: meaning }))} />
      </section>
    </div>
  )
}

const DISTANCE = ['Call it directly', 'Call those']

function Example() {
  const count = EXAMPLE.callers.flat().length
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">Example: what does changing <span className="font-mono">{EXAMPLE.target.name}</span> affect?</h3>
      <p className="mb-3 max-w-2xl text-sm text-(--color-fg-muted)">
        Harbor is a small invented app for a marina. This function saves a reservation for a berth.
      </p>
      <Flow className="grid items-center gap-3 @sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Column title="You change" functions={[EXAMPLE.target]} changed />
        {EXAMPLE.callers.map((functions, step) => (
          <Fragment key={DISTANCE[step]}>
            <DiagramArrow step={step}>used by</DiagramArrow>
            <Column title={DISTANCE[step]} functions={functions} />
          </Fragment>
        ))}
      </Flow>
      <div className="mt-3 max-w-2xl space-y-2 text-sm leading-6">
        <p>
          <strong className="font-semibold">{count} functions, low risk.</strong>{' '}
          <span className="text-(--color-fg-muted)">
            So test two things: a reservation that arrives over the web, and the import of the old spreadsheet. The import is the one people forget, because its
            code is in another folder.
          </span>
        </p>
        <p className="text-xs text-(--color-fg-muted)">Recorded with GitNexus {GITNEXUS_HELP.checked.version}. For your own code, open the Impact tab of an issue.</p>
      </div>
    </section>
  )
}

function Column({ title, functions, changed = false }: { title: string; functions: readonly { name: string; file: string }[]; changed?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs text-(--color-fg-muted)">{title}</p>
      <ul className="space-y-2">
        {functions.map(({ name, file }) => (
          <li key={name} className={`rounded-md border bg-(--color-surface) shadow-(--shadow-panel) px-3 py-2 ${changed ? 'border-(--color-accent)' : 'border-transparent'}`}>
            <span className="block truncate font-mono text-sm" title={name}>{name}</span>
            <span className="block truncate font-mono text-2xs text-(--color-fg-muted)" title={file}>{file}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
