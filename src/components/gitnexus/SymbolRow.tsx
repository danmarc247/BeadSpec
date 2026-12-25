import type { SymbolRef } from '../../bindings'
import { Button } from '../ui/Button'
import { sourceLocation } from './PathActions'

/** A symbol in a list. Opens it, or picks it when `onSelect` says so. */
export function SymbolRow({ symbol, line = null, note, onSelect }: {
  symbol: SymbolRef
  line?: number | null
  note?: string
  onSelect: (symbol: SymbolRef) => void
}) {
  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={() => onSelect(symbol)}
      className="h-auto w-full justify-start gap-3 rounded-sm px-2 py-1 text-left font-normal"
    >
      <span className="shrink-0 text-(--color-fg)">{symbol.name}</span>
      <span className="shrink-0 text-(--color-fg-subtle)">{symbol.kind.toLowerCase()}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-(--color-fg-subtle)">
        {sourceLocation(symbol.file, line)}
      </span>
      {note && <span className="shrink-0 text-(--color-fg-muted)">{note}</span>}
    </Button>
  )
}
