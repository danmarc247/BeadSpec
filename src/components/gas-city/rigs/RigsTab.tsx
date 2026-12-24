import { Operations } from '../operations/Operations'
import type { CityRigs, RigRow } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { cn } from '../../../lib/cn'
import { useGitViews } from '../../../stores/moduleSettings'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { ActionButton } from '../control/ActionButtons'
import { rigAction } from '../control/cityActions'
import { useCityControls } from '../control/controls'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { folderOf, gcCommand, hostOf } from '../shared/commands'
import { Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import { useCity } from '../shared/cityContext'
import { useCityNavigation } from '../shared/useCityNavigation'
import { useRigs } from '../useGasCity'

export function RigsTab() {
  const query = useRigs()
  return (
    <CitySection query={query} needs="city" what="agent counts">
      {data => <RigList data={data} />}
    </CitySection>
  )
}

function RigList({ data }: { data: CityRigs }) {
  return (
    <>
      <p className="text-sm text-(--color-fg-muted)">
        A <Term id="rig">rig</Term> is a project that agents of this city may work on. Each one opens in BeadSpec+ as a normal project.
      </p>
      <Truncated shown={data.rigs.length} total={data.total} what="rigs" />
      <ul className="grid gap-3 @md:grid-cols-2">
        {data.rigs.map(rig => <RigCard key={`${rig.hq}-${rig.name}`} rig={rig} />)}
      </ul>
      <AddRig rigs={data.rigs} />
    </>
  )
}

function RigCard({ rig }: { rig: RigRow }) {
  const gitViews = useGitViews()
  const { city } = useCity()
  const { canChange } = useCityControls()
  const { isOpen, openProject } = useCityNavigation()
  const open = rig.path !== null && isOpen(rig.path, rig.hq ? null : rig.name)
  const usable = rig.path !== null && rig.exists && rig.has_beads
  return (
    <li className={cn('flex flex-col gap-3 rounded-lg border bg-(--color-surface) p-4', rig.exists ? 'border-(--color-border)' : 'border-dashed border-(--color-border-strong)')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Icon name={rig.hq ? 'Landmark' : 'Building'} size="sm" className="shrink-0 text-(--color-fg-subtle)" />
            <span className="truncate">{rig.name}</span>
            {rig.hq && <span className="text-xs font-normal text-(--color-fg-muted)"><Term id="hq">HQ</Term></span>}
          </h3>
          <p className="mt-1 truncate font-mono text-xs text-(--color-fg-muted)" title={rig.path ?? undefined}>{rig.path ?? 'No folder on this computer'}</p>
        </div>
        {open
          ? <Pill tone="info">Open now</Pill>
          : usable && <Button size="xs" className="shrink-0 whitespace-nowrap" aria-label={`Open project ${rig.name}`} onClick={() => void openProject(rig.path!)}>Open project</Button>}
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {!rig.hq && <Fact label="Agents running" value={rig.agents_running === null ? 'Not known' : `${rig.agents_running} of ${rig.agents_total}`} />}
        {rig.prefix && <Fact label="Bead IDs" value={`${rig.prefix}-…`} />}
        {gitViews && rig.default_branch && <Fact label="Main branch" value={rig.default_branch} />}
      </dl>
      {rig.suspended && <Paused />}
      {!rig.exists && <Warning icon="FolderX">The folder is missing. It was moved, deleted, or is on a drive that is not connected.</Warning>}
      {rig.exists && !rig.has_beads && <Warning icon="CircleHelp">It has no Beads database yet, so BeadSpec+ cannot open it.</Warning>}
      {canChange && !rig.hq && rig.suspended !== null && (
        <div className="mt-auto"><ActionButton action={rigAction(city.path, rig)} about={rig.name} size="sm" /></div>
      )}
      {!rig.hq && <Operations id={rig.name} options={['change_branch', 'remove_rig']} />}
      {rig.also_in.length > 0 && <Warning icon="Copy">Also a rig of {rig.also_in.join(', ')}. Agents of both cities may work on the same beads.</Warning>}
    </li>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-(--color-fg-muted)">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

/** On purpose, so it is no warning. */
const Paused = () => (
  <p className="flex items-center gap-2 text-sm text-(--color-fg-muted)">
    <Icon name="Pause" size="sm" className="shrink-0" />Paused. Agents take no work from it.
  </p>
)

function Warning({ icon, children }: { icon: 'FolderX' | 'CircleHelp' | 'Copy'; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-(--color-fg-muted)">
      <Icon name={icon} size="sm" className="mt-0.5 shrink-0 text-(--color-warning)" />
      <span>{children}</span>
    </p>
  )
}

function AddRig({ rigs }: { rigs: RigRow[] }) {
  const gitViews = useGitViews()
  const { city } = useCity()
  const { isOpen } = useCityNavigation()
  const project = useActiveProject()
  const outside = project !== null && hostOf(project) === hostOf(city.path)
    && !rigs.some(rig => rig.path !== null && isOpen(rig.path, rig.hq ? null : rig.name))
  const folder = outside ? folderOf(project) : '~/path/to/project'
  return (
    <Panel title={outside ? 'Add the open project to this city' : 'Add another project'} icon="Plus">
      <div className="space-y-2 p-4">
        {outside && <Operations id={project} options={['add_rig']} />}
        <CopyCommand command={gcCommand(city.path, 'rig', 'add', folder)} />
        <p className="text-xs text-(--color-fg-muted)">This changes the project: it sets up Beads there{gitViews ? ', edits .gitignore and may make a commit' : ' and may change other project files'}.</p>
      </div>
    </Panel>
  )
}
