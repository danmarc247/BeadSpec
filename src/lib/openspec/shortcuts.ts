/** Single-key shortcuts of the review. The legend on screen is made from this list. */
export type ReviewShortcut = 'next' | 'previous' | 'accept' | 'undo' | 'comment' | 'edit' | 'view' | 'filter'

export const REVIEW_SHORTCUTS: { id: ReviewShortcut; keys: string[]; label: string; also: string[] }[] = [
  { id: 'next', keys: ['J'], label: 'Next', also: ['ArrowDown'] },
  { id: 'previous', keys: ['K'], label: 'Previous', also: ['ArrowUp'] },
  { id: 'accept', keys: ['A'], label: 'Accept', also: [' '] },
  { id: 'undo', keys: ['Z'], label: 'Undo', also: [] },
  { id: 'comment', keys: ['C'], label: 'Comment', also: [] },
  { id: 'edit', keys: ['E'], label: 'Edit', also: [] },
  { id: 'view', keys: ['V'], label: 'Switch view', also: [] },
  { id: 'filter', keys: ['F'], label: 'Filter', also: [] },
]

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented' | 'isComposing'>

export function reviewShortcut(event: KeyPress): ReviewShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented || event.isComposing) return null
  // On a keyboard without Latin letters, the position of the key counts.
  const letter = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase()
    : /^\P{ASCII}$/u.test(event.key) ? /^Key([A-Z])$/.exec(event.code)?.[1] : undefined
  return REVIEW_SHORTCUTS.find(({ keys, also }) => (letter ? keys.includes(letter) : also.includes(event.key)))?.id ?? null
}

/** Whether the focused element needs this key itself. */
export function usesKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return true
  if (key === ' ' || key === 'Enter') return !!target.closest('button, a, summary, [role="button"], [role="tab"]')
  return key.startsWith('Arrow') && !!target.closest('[role="tab"]')
}
