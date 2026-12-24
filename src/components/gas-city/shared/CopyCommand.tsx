import { useEffect, useState } from 'react'
import { cn } from '../../../lib/cn'
import { Icon } from '../../ui/Icon'
import { PlainButton } from './PlainButton'

/** A command to run in a terminal. BeadSpec+ only copies it. */
export function CopyCommand({ command, label, className }: { command: string; label?: string; className?: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(null), 2_000)
    return () => clearTimeout(timer)
  }, [result])

  const copy = () => navigator.clipboard.writeText(command).then(() => setResult('copied'), () => setResult('failed'))

  return (
    <div className={cn('min-w-0', className)}>
      {label && <p className="mb-1 text-xs text-(--color-fg-muted)">{label}</p>}
      <div className="flex min-w-0 items-stretch overflow-hidden rounded-md border border-(--color-border) bg-(--color-bg)">
        <code className="min-w-0 flex-1 whitespace-pre-wrap px-2.5 [overflow-wrap:anywhere] py-1.5 font-mono text-xs text-(--color-fg)">{command}</code>
        <PlainButton
          onClick={() => void copy()}
          aria-label={`Copy: ${command}`}
          className="flex shrink-0 items-center gap-1 border-l border-(--color-border) px-2 text-xs text-(--color-fg-muted) transition-colors hover:bg-(--color-surface-hi) hover:text-(--color-fg)"
        >
          <Icon name={result === 'copied' ? 'Check' : 'Copy'} size="sm" className={result === 'copied' ? 'text-(--color-success)' : undefined} />
          <span aria-live="polite">{result === 'copied' ? 'Copied' : result === 'failed' ? 'Select it instead' : 'Copy'}</span>
        </PlainButton>
      </div>
    </div>
  )
}
