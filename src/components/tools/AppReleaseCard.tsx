import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { AppRelease } from '../../bindings'
import { useAppRelease } from '../../hooks/useTools'
import { startDownload, useAppUpdate } from '../../stores/appUpdate'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { MarkdownView } from '../markdown/MarkdownView'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../../stores/toasts'
import { AppUpdatePanel } from './AppUpdatePanel'

/** What happens next, in one sentence. */
function explain({ error, update_available, way, file_name }: AppRelease): string {
  if (error) return `Newest version unknown: ${error}`
  if (!update_available) return way.kind === 'in_app' ? 'A new version is installed only after you agree.' : 'New versions are shown here.'
  if (way.kind === 'in_app') return 'The download is checked before you can install it.'
  if (way.kind === 'command') return way.needs_file ? `Download ${file_name}, then run the command below in the folder with the file.` : 'This copy was installed with Homebrew, which also updates it.'
  if (way.reason) return way.reason
  return file_name ? `The file for this computer is ${file_name}.` : 'There is no ready-made file for this computer. The page also has the source code.'
}

/** The version of BeadSpec+ itself, and how to get a new one. */
export function AppReleaseCard() {
  const { data: release } = useAppRelease()
  const [showNotes, setShowNotes] = useState(false)
  const { version, stage, problem } = useAppUpdate()
  const { toast } = useToast()
  if (!release) return null
  const { installed_version, latest_version, update_available, notes, download_page, way } = release
  const isInApp = way.kind === 'in_app'
  const isIdle = version !== latest_version || stage.kind === 'idle'
  // After a problem the page is the other way to the new version.
  const showPage = isInApp ? version === latest_version && problem !== null : way.kind === 'page' || way.needs_file

  return (
    <section aria-label="BeadSpec+" data-testid="app-release" className="flex flex-col gap-3 rounded-lg border border-transparent bg-(--color-surface) p-4 shadow-(--shadow-panel)">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-(--color-fg)">BeadSpec+ {installed_version}</span>
            {update_available
              ? <Badge variant="info">{latest_version} is available</Badge>
              : latest_version && <Badge variant="success">Up to date</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-(--color-fg-subtle)">{explain(release)}</p>
        </div>
        {update_available && latest_version && (
          <div className="flex flex-wrap items-center gap-2">
            {notes && <Button variant="ghost" size="sm" aria-expanded={showNotes} onClick={() => setShowNotes(!showNotes)}>What is new</Button>}
            {showPage && (
              <Button
                variant={isInApp ? 'secondary' : 'primary'}
                size="sm"
                leadingIcon={<Icon name="ExternalLink" size="sm" />}
                onClick={() => { openUrl(download_page).catch(() => toast('Could not open the browser')) }}
              >
                Open the download page
              </Button>
            )}
            {isInApp && isIdle && (
              <Button variant="primary" size="sm" leadingIcon={<Icon name="Download" size="sm" />} onClick={() => void startDownload(latest_version)}>
                {problem && version === latest_version ? 'Try again' : `Download ${latest_version}`}
              </Button>
            )}
          </div>
        )}
      </div>
      {update_available && way.kind === 'command' && <CopyCommand command={way.command} label="Command, to run in a terminal" />}
      {update_available && isInApp && latest_version && <AppUpdatePanel version={latest_version} />}
      {showNotes && update_available && <MarkdownView source={notes} project={null} className="border-t border-(--color-border) pt-3 text-sm" />}
    </section>
  )
}
