import type { SymbolHit } from '../../bindings'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

function describeCallers(callers: number) {
  if (callers === 0) return 'No callers found in the index'
  return `${callers} ${callers === 1 ? 'caller' : 'callers'}`
}

export function SymbolMentionPopover({
  hit,
  onOpenImpact,
}: {
  hit: SymbolHit
  /** Leave out where there is no impact view to open. */
  onOpenImpact?: (symbol: string) => void
}) {
  return (
    <div className="w-80 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-3 shadow-xl">
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 truncate font-mono text-sm text-(--color-fg)">{hit.symbol.name}</span>
        <span className="shrink-0 text-xs text-(--color-fg-subtle)">{hit.symbol.kind.toLowerCase()}</span>
      </div>
      <div className="mt-1 break-all font-mono text-xs text-(--color-fg-muted)">{hit.symbol.file}</div>
      <div className="mt-2 text-xs text-(--color-fg-muted)">{describeCallers(hit.callers)}</div>
      {hit.same_name_count > 1 && (
        <div className="mt-1 text-xs text-(--color-fg-subtle)">
          {hit.same_name_count} symbols share this name. This one has the most callers.
        </div>
      )}
      {onOpenImpact && (
        <Button
          variant="link"
          size="xs"
          onClick={() => onOpenImpact(hit.symbol.name)}
          trailingIcon={<Icon name="ArrowRight" size="sm" />}
          className="mt-3 h-auto px-0 py-0 text-xs text-(--color-accent)"
        >
          See what a change affects
        </Button>
      )}
    </div>
  )
}
