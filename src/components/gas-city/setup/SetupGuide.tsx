import type { ReactNode } from 'react'
import type { GasCityList } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { cn } from '../../../lib/cn'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { CopyCommand } from '../shared/CopyCommand'
import { folderOf, gcCommand, hostOf, shellCommand } from '../shared/commands'
import { Term } from '../shared/Term'

const EXAMPLE_CITY = '~/my-city'

/** Shown until there is a city: what to do, with the finished steps ticked. */
export function SetupGuide({ gc }: { gc: GasCityList['gc'] }) {
  const project = useActiveProject()
  const host = project ? hostOf(project) : null
  const folder = project ? folderOf(project) : '~/path/to/project'
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">{gc.found ? 'You have no city yet' : 'Gas City is not installed'}</h2>
      <p className="mt-1 text-sm text-(--color-fg-muted)">
        {host
          ? `BeadSpec looked on ${host}. Run these commands there.`
          : 'It is optional. BeadSpec works without it. To try it, run these commands in a terminal.'}
      </p>
      {!gc.found && gc.note && <p className="mt-2 flex items-start gap-2 text-sm"><Icon name="TriangleAlert" size="sm" className="mt-0.5 shrink-0 text-(--color-warning)" />{gc.note}</p>}
      <ol className="mt-4 grid gap-x-8 gap-y-4 md:grid-cols-2">
        <Step number={1} done={gc.found} title={gc.found ? `Gas City is installed${gc.version ? `, version ${gc.version}` : ''}` : 'Install Gas City'}>
          {!gc.found && (
            <>
              <CopyCommand command="brew install gascity" />
              <p className="mt-1 text-xs text-(--color-fg-muted)">For macOS and Linux with Homebrew. The documentation below has other ways.</p>
            </>
          )}
        </Step>
        <Step number={2} title={<>Create a <Term id="city">city</Term>, in a folder of its own</>}>
          <CopyCommand command={shellCommand('gc', 'init', EXAMPLE_CITY)} />
          <p className="mt-1 text-xs text-(--color-fg-muted)">It asks which coding tool your agents should use.</p>
        </Step>
        <Step number={3} title={<>Add this project as a <Term id="rig">rig</Term></>}>
          <CopyCommand command={gcCommand(EXAMPLE_CITY, 'rig', 'add', folder)} />
          <p className="mt-1 text-xs text-(--color-fg-muted)">This changes the project: it sets up Beads there, edits .gitignore and may make a commit.</p>
        </Step>
        <Step number={4} title="Start the city">
          <CopyCommand command={shellCommand('gc', 'start', EXAMPLE_CITY)} />
          <p className="mt-1 text-xs text-(--color-fg-muted)">Agents use your own account with the coding tool, and can cost money while they work.</p>
        </Step>
      </ol>
    </Card>
  )
}

function Step({ number, title, done = false, children }: { number: number; title: ReactNode; done?: boolean; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 gap-3">
      <span aria-hidden className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium', done ? 'border-(--color-success) text-(--color-success)' : 'border-(--color-border-strong) text-(--color-fg-muted)')}>
        {done ? <Icon name="Check" size="sm" /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('mb-1.5 mt-0.5 text-sm font-medium', done && 'text-(--color-fg-muted)')}>{title}{done && <span className="sr-only"> (done)</span>}</p>
        {children}
      </div>
    </li>
  )
}
