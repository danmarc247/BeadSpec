import { usePalette } from './uiState'

interface HeldKeys {
  text: string
  /** Enter was pressed after the text. */
  isSent: boolean
}

let held: HeldKeys = { text: '', isSent: false }

function hold(event: KeyboardEvent) {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key === 'Escape') usePalette.setState({ open: false })
  else if (event.key === 'Enter') held.isSent = held.text !== ''
  else if (event.key === 'Backspace') held.text = held.text.slice(0, -1)
  else if ([...event.key].length === 1) { if (!held.isSent) held.text += event.key }
  else if (event.key !== 'Tab') return
  event.preventDefault()
  event.stopImmediatePropagation()
}

/** Ends the keeping of keys. The caller has the focus now and gets what was typed. */
export function takeHeldKeys(): HeldKeys {
  window.removeEventListener('keydown', hold, true)
  const taken = held
  held = { text: '', isSent: false }
  return taken
}

/**
 * Keeps what is typed between the shortcut and the moment the palette has the focus: its code
 * may still be loading. Without this, the keys would be lost or act on the list behind it.
 */
export function holdPaletteKeys(): () => void {
  const stop = usePalette.subscribe((now, before) => {
    if (now.open === before.open) return
    takeHeldKeys()
    if (now.open) window.addEventListener('keydown', hold, true)
  })
  return () => { stop(); takeHeldKeys() }
}
