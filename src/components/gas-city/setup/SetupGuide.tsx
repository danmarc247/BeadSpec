import type { ReactNode } from 'react'
import type { GasCityList } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { cn } from '../../../lib/cn'
import { useGitViews } from '../../../stores/moduleSettings'
import { HelpLink } from '../../help/HelpLink'
import { openSettingsPage } from '../../settings/SettingsDialog'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { CopyCommand } from '../shared/CopyCommand'
import { folderOf, gcCommand, hostOf, isInWsl, shellCommand } from '../shared/commands'
import { Term } from '../shared/Term'

const EXAMPLE_CITY = '~/my-city'

/**
 * Shown until there is a city: what to do, with the finished steps ticked.
 * `unsure` means that there may be cities which BeadSpec could not read.
 */
export function SetupGuide({ gc, unsure }: { gc: GasCityList['gc']; unsure: boolean }) {
  const gitViews = useGitViews()
  const project = useActiveProject()
  const host = project ? hostOf(project) : null
  const folder = project ? folderOf(project) : '~/path/to/project'
  if (project && isInWsl(project)) {
    return (
      <Card className="p-5">
        <h2 className="text-base font-semibold">This project is inside WSL</h2>
        <p className="mt-1 text-sm text-(--color-fg-muted)">BeadSpec looks for Gas City on Windows, so it cannot find a city inside WSL yet. Use gc in a WSL terminal for now.</p>
      </Card>
    )
  }
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">{!gc.found ? 'Gas City is not installed' : unsure ? 'No city found' : 'You have no city yet'}</h2>
      <p className="mt-1 text-sm text-(--color-fg-muted)">
        {host
          ? `BeadSpec looked on ${host}. Run these commands there.`
          : 'It is optional. BeadSpec works without it. To try it, run these commands in a terminal.'}
      </p>
      {!gc.found && gc.note && <p className="mt-2 flex items-start gap-2 text-sm"><Icon name="TriangleAlert" size="sm" className="mt-0.5 shrink-0 text-(--color-warning)" />{gc.note}</p>}
      <ol className="mt-4 grid gap-x-8 gap-y-4 @md:grid-cols-2">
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
          <p className="mt-1 text-xs text-(--color-fg-muted)">It asks which coding tool your agents should use, and installs a background service that starts with your computer. To remove it later, stop the city, then run <code className="font-mono">gc supervisor uninstall</code>.</p>
        </Step>
        <Step number={3} title={<>Add this project as a <Term id="rig">rig</Term></>}>
          <CopyCommand command={gcCommand(EXAMPLE_CITY, 'rig', 'add', folder)} />
          <p className="mt-1 text-xs text-(--color-fg-muted)">This changes the project: it sets up Beads there{gitViews ? ', edits .gitignore and may make a commit' : ' and may change other project files'}.</p>
        </Step>
        <Step number={4} title="Start the city">
          <CopyCommand command={shellCommand('gc', 'start', EXAMPLE_CITY)} />
          <p className="mt-1 text-xs text-(--color-fg-muted)">Agents use your own account with the coding tool, and can cost money while they work. The model must be one that the account can use.</p>
          <p className="mt-1 text-xs text-(--color-fg-muted)">Unless you change it, Claude Code and Codex run commands without asking, and Codex without its sandbox.</p>
          <HelpLink topic="gas-city.sandbox" text="What agents may do" />
        </Step>
      </ol>
      <p className="mt-4 text-sm text-(--color-fg-muted)">
        Your coding tools can work with BeadSpec too.{' '}
        <Button variant="link" className="text-sm" onClick={() => openSettingsPage('agents')}>Set up coding agents</Button>
      </p>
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
