import { useContext, useEffect, useRef, useState } from 'react'
import type { SymbolHit } from '../../bindings'
import { Popover } from '../ui/Popover'
import { InlineAction } from './InlineAction'
import { MarkdownContext } from './markdownContext'
import { SymbolMentionPopover } from './SymbolMentionPopover'

const CLOSE_DELAY_MS = 150

export function SymbolMention({ name, hit }: { name: string; hit: SymbolHit }) {
  const { onOpenImpact } = useContext(MarkdownContext)
  const [open, setOpen] = useState(false)
  const openedByPointer = useRef(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  const keepOpen = () => {
    clearTimeout(closeTimer.current)
    if (!open) openedByPointer.current = true
    setOpen(true)
  }
  const closeSoon = () => {
    if (!openedByPointer.current) return
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS)
  }

  return (
    <Popover.Root open={open} onOpenChange={next => { openedByPointer.current = false; setOpen(next) }}>
      <Popover.Trigger asChild>
        <InlineAction className="symbol-mention" onPointerEnter={keepOpen} onPointerLeave={closeSoon}>
          {name}
        </InlineAction>
      </Popover.Trigger>
      {open && (
        <Popover.Content
          data-mention-popover=""
          align="start"
          className="border-0 bg-transparent"
          onPointerEnter={() => clearTimeout(closeTimer.current)}
          onPointerLeave={closeSoon}
          // Hovering must not take the keyboard away from what the user is doing.
          onOpenAutoFocus={event => { if (openedByPointer.current) event.preventDefault() }}
          onCloseAutoFocus={event => { if (openedByPointer.current) event.preventDefault() }}
        >
          <SymbolMentionPopover hit={hit} onOpenImpact={onOpenImpact && (symbol => { setOpen(false); onOpenImpact(symbol) })} />
        </Popover.Content>
      )}
    </Popover.Root>
  )
}
