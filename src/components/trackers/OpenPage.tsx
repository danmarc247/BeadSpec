import { openUrl } from '@tauri-apps/plugin-opener'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../../stores/toasts'

/** Opens a page of the tracker in the browser. Null as long as its address is not known. */
export function OpenPage({ url, children, size }: { url: string | null; children: string; size?: 'sm' }) {
  const { toast } = useToast()
  return (
    <Button
      size={size} disabled={!url} title={url ?? 'Enter the address first'} trailingIcon={<Icon name="ExternalLink" size="sm" />}
      onClick={() => { if (url) openUrl(url).catch(() => toast('Could not open the browser')) }}
    >
      {children}
    </Button>
  )
}
