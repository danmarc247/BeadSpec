/** What had the focus before a dialog or menu opened, by its element. */
const openers = new WeakMap<Element, Element>()

export function noteOpener(layer: Element, opener: Element | null) {
  if (opener && opener !== document.body && !layer.contains(opener)) openers.set(layer, opener)
}

/** Where to go back to. If that was inside another dialog or menu that is gone, what had opened that one counts. */
function stillThere(opener: Element | undefined): HTMLElement | null {
  let target = opener
  while (target && !target.isConnected) {
    let layer: Element | null = target
    while (layer && !openers.has(layer)) layer = layer.parentElement
    target = layer ? openers.get(layer) : undefined
  }
  return target instanceof HTMLElement ? target : null
}

/**
 * Gives the focus back after a dialog closed. Radix does it only for a dialog with a trigger of its own,
 * and here nearly every dialog is opened from code.
 */
export function returnFocus(event: Event, layer: Element | null) {
  const target = layer && stillThere(openers.get(layer))
  if (!target) return
  event.preventDefault()
  // Something that opened in the meantime keeps the focus.
  const current = document.activeElement
  if (!current || current === document.body || layer.contains(current)) target.focus()
}
