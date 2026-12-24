import type { ReactNode } from 'react'
import { openLastProject, useProjectStore, type ConnectionFailure } from '../../hooks/useProject'
import { connectionProblem } from '../../lib/connectionProblem'
import { isSample } from '../../lib/learn/sample'
import { projectBaseName } from '../../lib/projectPath'
import { openSampleProject } from '../../stores/sampleProject'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'

/** Takes the place of every view while the project of the last session does not open. */
export function ConnectionFailed({ failure }: { failure: ConnectionFailure }) {
  const connecting = useProjectStore(s => s.connecting !== null)
  const setSwitcherOpen = useProjectStore(s => s.setSwitcherOpen)
  const { reason, command, step, tools } = connectionProblem(failure.error)

  return (
    <main data-tour="connection-failed" className="@container h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-8 @regular:pt-20">
        <div role="alert">
          <h2 className="flex items-start gap-3 text-2xl font-medium text-(--color-fg)">
            <Icon name="CircleX" size="lg" className="mt-1.5 shrink-0 text-(--color-danger)" />
            <span className="min-w-0 [overflow-wrap:anywhere]">Could not open {projectBaseName(failure.path)}</span>
          </h2>
          <p className="mt-2 text-sm text-pretty text-(--color-fg-muted)">{reason}</p>
          {failure.repeated && <p className="mt-1 text-sm text-(--color-fg-muted)">Tried again just now, with the same result.</p>}
        </div>

        <div className="divide-y divide-(--color-border) rounded-lg border border-transparent bg-(--color-surface) px-4 shadow-(--shadow-panel)">
          {tools && (
            <Step icon="Package" title="Look at the tools" text="See what is installed, and get what is missing">
              <Button variant="secondary" onClick={() => openSettingsPage('tools')}>Open tools</Button>
            </Step>
          )}
          {command && (
            <Step icon="SquareTerminal" title={step?.title ?? 'Start the database'} text={step?.text ?? 'Run this in the project’s folder, then try again'}>
              <CopyCommand command={command} />
            </Step>
          )}
          <Step icon="RefreshCw" title="Connect again" text={command || tools ? 'Once that is done' : 'This is enough if something was still starting'}>
            <Button variant="primary" loading={connecting} onClick={() => void openLastProject(failure.path)}>Try again</Button>
          </Step>
          <Step icon="FolderOpen" title="Open another project" text="Choose one from your list, or add one">
            <Button variant="secondary" onClick={() => setSwitcherOpen(true)}>Choose</Button>
          </Step>
          {!isSample() && (
            <Step icon="FlaskConical" title="Try the sample project" text="An invented project that needs no tools and no connection">
              <Button variant="secondary" onClick={openSampleProject}>Open sample</Button>
            </Step>
          )}
        </div>

        <details className="text-sm">
          <summary className="w-fit cursor-default text-(--color-fg-muted) select-none hover:text-(--color-fg)">Technical details</summary>
          <p className="mt-3 text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{failure.path}</p>
          <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-(--color-surface) p-3 font-mono text-xs whitespace-pre-wrap text-(--color-fg-muted) select-text [overflow-wrap:anywhere]">{failure.error}</pre>
        </details>
      </div>
    </main>
  )
}

function Step({ icon, title, text, children }: { icon: IconName; title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-3.5 @compact:flex-row @compact:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Icon name={icon} className="shrink-0 text-(--color-fg-subtle)" />
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-(--color-fg)">{title}</h3>
          <p className="text-xs text-(--color-fg-muted)">{text}</p>
        </div>
      </div>
      {children}
    </div>
  )
}
