import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useAppRelease } from '../../hooks/useTools'
import { MarkdownView } from '../markdown/MarkdownView'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/useToast'

/** The version of BeadSpec+ itself. A new one is downloaded and installed by the user. */
export function AppReleaseCard() {
  const { data: release } = useAppRelease()
  const [showNotes, setShowNotes] = useState(false)
  const { toast } = useToast()
  if (!release) return null
  const { installed_version, latest_version, update_available, notes, file_name, download_page, error } = release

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
          <p className="mt-0.5 text-xs text-(--color-fg-subtle)">
            {error ? `Newest version unknown: ${error}`
              : !update_available ? 'BeadSpec+ does not install its own updates. New versions are shown here.'
                : file_name ? `The file for this computer is ${file_name}.`
                  : 'There is no ready-made file for this computer. The page also has the source code.'}
          </p>
        </div>
        {update_available && (
          <div className="flex flex-wrap items-center gap-2">
            {notes && <Button variant="ghost" size="sm" aria-expanded={showNotes} onClick={() => setShowNotes(!showNotes)}>What is new</Button>}
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<Icon name="ExternalLink" size="sm" />}
              onClick={() => { openUrl(download_page).catch(() => toast('Could not open the browser')) }}
            >
              Open the download page
            </Button>
          </div>
        )}
      </div>
      {showNotes && update_available && <MarkdownView source={notes} project={null} className="border-t border-(--color-border) pt-3 text-sm" />}
    </section>
  )
}
