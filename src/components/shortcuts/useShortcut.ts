import { useEffect, useRef } from 'react'
import { SHORTCUTS, isMac, matchesCombo, type ShortcutDef, type ShortcutId } from '../../lib/shortcuts'

const FIELDS = 'input:not([type=checkbox],[type=radio],[type=button],[type=range]), textarea, select, [contenteditable=""], [contenteditable=true]'
const CONTROLS = 'button, a[href], summary, [role=button], [role=tab], [role=switch], [role=menuitem]'

function isBlocked(event: KeyboardEvent, def: ShortcutDef, combo: string): boolean {
  const target = event.target
  if (!(target instanceof Element)) return false
  const inFields = typeof def.inFields === 'object' ? def.inFields.includes(combo) : def.inFields
  if (!inFields && target.closest(FIELDS)) return true
  if (!def.inDialogs && target.closest('[role=dialog], [role=menu]')) return true
  // Enter and Space belong to a focused button, except on issue rows.
  return (event.key === 'Enter' || event.key === ' ') &&
    target.closest(CONTROLS) !== null && target.closest('[data-issue-row]') === null
}

/**
 * Register the keys of one entry of the shortcut table.
 * The handler gets the index of the combo that was pressed.
 * When two components use the same entry, the one mounted first gets the key first,
 * whichever was enabled last.
 */
export function useShortcut(id: ShortcutId, handler: (comboIndex: number) => void, enabled = true) {
  const latest = useRef({ handler, enabled })
  useEffect(() => { latest.current = { handler, enabled } })

  useEffect(() => {
    const def: ShortcutDef = SHORTCUTS[id]
    const mac = isMac()
    const onKeyDown = (event: KeyboardEvent) => {
      if (!latest.current.enabled || event.defaultPrevented || event.isComposing) return
      const index = def.combos.findIndex(combo => matchesCombo(event, combo, mac))
      if (index === -1 || isBlocked(event, def, def.combos[index])) return
      event.preventDefault()
      latest.current.handler(index)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [id])
}
