import { openUrl } from '@tauri-apps/plugin-opener'
import type { OutsideIssue } from '../../bindings'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../../stores/toasts'

/** The backend passes on addresses of the tracker's own host only. Here they must also be https. */
export function OpenInTracker({ issue, facts }: { issue: OutsideIssue; facts: TrackerFacts }) {
  const { toast } = useToast()
  const { url } = issue
  if (!url?.startsWith('https://')) return null
  return (
    <Button
      size="sm" trailingIcon={<Icon name="ExternalLink" size="sm" />}
      onClick={() => { openUrl(url).catch(() => toast('Could not open the browser')) }}
    >
      Open in {facts.name}
    </Button>
  )
}
