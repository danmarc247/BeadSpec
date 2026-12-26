import type { ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { TraceError } from '../../bindings'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useToast } from '../../stores/toasts'

/** A calm line about the results. Not for problems that need somebody. */
export function Note({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 py-2 text-sm text-(--color-fg-muted)">
      <Icon name="Info" size="sm" className="mt-0.5 shrink-0 text-(--color-fg-subtle)" />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
      {action}
    </div>
  )
}

/** Something optional is missing or not set up. Only a real failure looks like an error. */
export function Problem({ error, retry }: { error: TraceError; retry: () => void }) {
  if (error.kind === 'failed') {
    return (
      <div className="-mx-(--gutter)">
        <ErrorState title={error.message} details={error.detail ?? undefined} retry={retry} />
      </div>
    )
  }
  return (
    <Note action={<Button size="sm" onClick={retry}>Try again</Button>}>
      <p>{error.message}</p>
      {error.detail && (
        <details className="mt-1 text-xs text-(--color-fg-subtle)">
          <summary className="cursor-default select-none">Technical details</summary>
          <p className="mt-1 font-mono whitespace-pre-wrap">{error.detail}</p>
        </details>
      )}
    </Note>
  )
}

/** Opens a web page in the user's browser. Anything but https is not offered. */
export function ExternalLink({ url, label }: { url: string; label: string }) {
  const { toast } = useToast()
  if (!url.startsWith('https://')) return null
  return (
    <IconButton
      size="sm" label={label}
      onClick={() => { openUrl(url).catch(() => toast('Could not open the browser')) }}
    >
      <Icon name="ExternalLink" size="sm" />
    </IconButton>
  )
}

export function LineCounts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="shrink-0 whitespace-nowrap tabular-nums">
      <span className="sr-only">{additions} lines added, {deletions} removed</span>
      <span aria-hidden className="text-(--color-success-fg)">+{additions.toLocaleString()}</span>{' '}
      <span aria-hidden className="text-(--color-danger-fg)">−{deletions.toLocaleString()}</span>
    </span>
  )
}
