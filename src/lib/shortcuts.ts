/**
 * Every keyboard shortcut in the main window. The shortcut list, the tooltips and
 * the key handling (components/shortcuts/useShortcut) all read this table.
 */
export interface ShortcutDef {
  group: 'Navigation' | 'Issues' | 'Tabs and panes' | 'App'
  description: string
  /** Any of these triggers it; the first is the one shown. `mod` is Command on macOS, Ctrl elsewhere. */
  combos: string[]
  /** What to show, when that is not just the first combo. */
  display?: string[]
  /** Also works while typing in a field: all of the combos, or only these. */
  inFields?: boolean | readonly string[]
  /** Also works while a dialog or menu has focus. */
  inDialogs?: boolean
}

const everywhere = { inFields: true, inDialogs: true }

export const SHORTCUTS = {
  palette: { group: 'Navigation', description: 'Open command palette', combos: ['mod+k'], ...everywhere },
  previewNext: { group: 'Navigation', description: 'Next issue, with preview', combos: ['arrowdown'] },
  previewPrevious: { group: 'Navigation', description: 'Previous issue, with preview', combos: ['arrowup'] },
  focusNext: { group: 'Navigation', description: 'Next issue, highlight only', combos: ['j'] },
  focusPrevious: { group: 'Navigation', description: 'Previous issue, highlight only', combos: ['k'] },
  columnLeft: { group: 'Navigation', description: 'Board: column to the left', combos: ['arrowleft'] },
  columnRight: { group: 'Navigation', description: 'Board: column to the right', combos: ['arrowright'] },
  pinFocused: { group: 'Navigation', description: 'Open highlighted issue in its own tab', combos: ['enter'] },
  goBack: { group: 'Navigation', description: 'Back to the issue you came from, or to the list in a narrow window', combos: ['backspace', 'alt+arrowleft'], display: ['backspace', 'alt+arrowleft'] },
  focusSearch: { group: 'Issues', description: 'Search issues', combos: ['/'] },
  quickStatus: { group: 'Issues', description: 'Change status of highlighted issue', combos: ['space'] },
  moveLeft: { group: 'Issues', description: 'Board: move the card one column to the left', combos: ['shift+arrowleft'] },
  moveRight: { group: 'Issues', description: 'Board: move the card one column to the right', combos: ['shift+arrowright'] },
  newIssue: { group: 'Issues', description: 'New issue', combos: ['n'] },
  setPriority: { group: 'Issues', description: 'Set priority', combos: ['p'] },
  assign: { group: 'Issues', description: 'Assign', combos: ['a'] },
  addLabel: { group: 'Issues', description: 'Add a label', combos: ['l'] },
  editDescription: { group: 'Issues', description: 'Edit the description', combos: ['e'] },
  writeComment: { group: 'Issues', description: 'Write a comment', combos: ['c'] },
  issueMenu: { group: 'Issues', description: 'All actions for the highlighted or selected issues', combos: ['.', 'shift+f10'] },
  toggleSelected: { group: 'Issues', description: 'Select or deselect highlighted issue', combos: ['x'] },
  selectAll: { group: 'Issues', description: 'Select every issue in the list, while the list has focus', combos: ['mod+a'] },
  undo: { group: 'Issues', description: 'Undo the last change to issues', combos: ['mod+z'] },
  dismiss: { group: 'Issues', description: 'Close status menu or clear selection', combos: ['escape'] },
  closeTab: { group: 'Tabs and panes', description: 'Close tab', combos: ['mod+w'] },
  reopenTab: { group: 'Tabs and panes', description: 'Reopen last closed tab', combos: ['mod+shift+t'] },
  nextTab: { group: 'Tabs and panes', description: 'Next tab', combos: ['ctrl+tab'] },
  previousTab: { group: 'Tabs and panes', description: 'Previous tab', combos: ['ctrl+shift+tab'] },
  jumpToTab: {
    group: 'Tabs and panes',
    description: 'Go to tab 1 to 9',
    combos: ['mod+1', 'mod+2', 'mod+3', 'mod+4', 'mod+5', 'mod+6', 'mod+7', 'mod+8', 'mod+9'],
    display: ['mod+1–9'],
  },
  splitRight: { group: 'Tabs and panes', description: 'Split pane right', combos: ['mod+\\'] },
  splitDown: { group: 'Tabs and panes', description: 'Split pane down', combos: ['mod+shift+\\'] },
  help: { group: 'App', description: 'Open help', combos: ['?', 'f1'], display: ['?', 'f1'], inFields: ['f1'] },
  settings: { group: 'App', description: 'Open settings', combos: ['mod+,'], ...everywhere },
  refresh: { group: 'App', description: 'Refresh', combos: ['mod+r'], ...everywhere },
  zoomIn: { group: 'App', description: 'Zoom in', combos: ['mod+=', 'mod++', 'mod+shift+='], ...everywhere },
  zoomOut: { group: 'App', description: 'Zoom out', combos: ['mod+-'], ...everywhere },
  zoomReset: { group: 'App', description: 'Reset zoom', combos: ['mod+0'], ...everywhere },
} satisfies Record<string, ShortcutDef>

export type ShortcutId = keyof typeof SHORTCUTS

export function isMac(): boolean {
  return typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)
}

interface Combo { mod: boolean; ctrl: boolean; shift: boolean; alt: boolean; key: string }

function parseCombo(combo: string): Combo {
  // The key itself may be "+", as in "mod++".
  const cut = combo.lastIndexOf('+', combo.length - 2)
  const modifiers = cut === -1 ? [] : combo.slice(0, cut).split('+')
  const has = (name: string) => modifiers.includes(name)
  return { mod: has('mod'), ctrl: has('ctrl'), shift: has('shift'), alt: has('alt'), key: combo.slice(cut + 1) }
}

/** Where these characters sit on a US keyboard. */
const PUNCTUATION_CODES: Record<string, string> = { '/': 'Slash', '=': 'Equal', '-': 'Minus', '\\': 'Backslash', ',': 'Comma' }

function physicalCode(key: string): string | undefined {
  if (/^[a-z]$/.test(key)) return `Key${key.toUpperCase()}`
  if (/^[0-9]$/.test(key)) return `Digit${key}`
  return PUNCTUATION_CODES[key]
}

export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>

const ALL_COMBOS = (Object.entries(SHORTCUTS) as Array<[ShortcutId, ShortcutDef]>).flatMap(([id, def]) =>
  def.combos.map(combo => ({ id, combo, parsed: parseCombo(combo) })),
)
const COMBO_OWNER = new Map<string, ShortcutId>(ALL_COMBOS.map(entry => [entry.combo, entry.id]))

function matchesDirectKey(event: KeyPress, want: Combo, mac: boolean): boolean {
  const meta = want.mod && mac
  const ctrl = want.ctrl || (want.mod && !mac)
  if (event.metaKey !== meta || event.ctrlKey !== ctrl || event.altKey !== want.alt) return false

  const typed = event.key === ' ' ? 'space' : event.key.toLowerCase()
  if (typed !== want.key) return false
  const code = physicalCode(want.key)
  const isPunctuation = want.key.length === 1 && !/[a-z0-9]/.test(want.key)
  // Shift that was only needed to type the character is not a modifier.
  if (isPunctuation && event.shiftKey && event.code !== code) return !want.shift
  return event.shiftKey === want.shift
}

/**
 * Match by the character typed, so punctuation works on any keyboard layout.
 * With a modifier held, fall back to the physical key, because then the character
 * may differ (Shift+\ gives "|") or belong to another script — unless the typed
 * character already directly matches another shortcut (e.g. AZERTY Ctrl+- on Digit6).
 */
export function matchesCombo(event: KeyPress, combo: string, mac: boolean): boolean {
  const want = parseCombo(combo)
  if (matchesDirectKey(event, want, mac)) return true

  const meta = want.mod && mac
  const ctrl = want.ctrl || (want.mod && !mac)
  if (event.metaKey !== meta || event.ctrlKey !== ctrl || event.altKey !== want.alt) return false
  if (!meta && !ctrl) return false

  const typed = event.key === ' ' ? 'space' : event.key.toLowerCase()
  if (/^[a-z]$/.test(want.key) && /^[a-z]$/.test(typed)) return false

  const owner = COMBO_OWNER.get(combo)
  if (ALL_COMBOS.some(entry => entry.id !== owner && matchesDirectKey(event, entry.parsed, mac))) {
    return false
  }

  const code = physicalCode(want.key)
  return event.shiftKey === want.shift && code !== undefined && event.code === code
}

const KEY_NAMES: Record<string, string> = {
  arrowdown: 'Down', arrowup: 'Up', arrowleft: 'Left', arrowright: 'Right', enter: 'Enter', space: 'Space',
  backspace: 'Backspace', escape: 'Esc', tab: 'Tab',
}

/** "⌘⇧T" on macOS, "Ctrl+Shift+T" elsewhere. Also accepts Tauri's "CmdOrCtrl+Shift+N". */
export function formatCombo(combo: string, mac: boolean): string {
  const want = parseCombo(combo.toLowerCase().replace(/cmdorctrl|commandorcontrol/g, 'mod'))
  const key = KEY_NAMES[want.key] ?? want.key.toUpperCase()
  if (mac) {
    return [want.ctrl && '⌃', want.alt && '⌥', want.shift && '⇧', want.mod && '⌘', key].filter(Boolean).join('')
  }
  return [(want.ctrl || want.mod) && 'Ctrl', want.alt && 'Alt', want.shift && 'Shift', key].filter(Boolean).join('+')
}

/** The text to show for a shortcut on this computer. */
export function shortcutLabel(id: ShortcutId, mac = isMac()): string {
  const def: ShortcutDef = SHORTCUTS[id]
  return (def.display ?? def.combos.slice(0, 1)).map(combo => formatCombo(combo, mac)).join(' or ')
}
