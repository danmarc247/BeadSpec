import { describe, expect, it } from 'vitest'
import { appSources } from '../test/sources'
import { SHORTCUTS, formatCombo, matchesCombo, shortcutLabel, type KeyPress, type ShortcutDef, type ShortcutId } from './shortcuts'

const DEFS = Object.entries(SHORTCUTS) as Array<[ShortcutId, ShortcutDef]>

function key(key: string, code: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  return { key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers }
}

describe('the shortcut table', () => {
  it('has no two entries on the same keys', () => {
    const combos = DEFS.flatMap(([, def]) => def.combos)
    expect(new Set(combos).size).toBe(combos.length)
  })

  it('has a handler for every entry, and no shortcuts outside it', () => {
    const sources = appSources()
    const registered = new Set(sources.flatMap(({ text }) =>
      Array.from(text.matchAll(/useShortcut\('(\w+)'/g), match => match[1])))
    expect([...registered].sort()).toEqual(DEFS.map(([id]) => id).sort())
    expect(sources.filter(({ text }) => text.includes('useHotkeys')).map(({ path }) => path))
      .toEqual([])
  })

  it('is the only place that writes the Command symbol', () => {
    expect(appSources().filter(({ text }) => text.includes('⌘')).map(({ path }) => path)).toEqual(['lib/shortcuts.ts'])
  })
})

describe('matchesCombo', () => {
  it.each([
    ['?', key('?', 'Slash', { shiftKey: true })],
    ['/', key('/', 'Slash')],
    ['mod+,', key(',', 'Comma', { ctrlKey: true })],
    ['mod+=', key('=', 'Equal', { ctrlKey: true })],
    ['mod++', key('+', 'NumpadAdd', { ctrlKey: true })],
    ['mod+shift+=', key('+', 'Equal', { ctrlKey: true, shiftKey: true })],
    ['mod+-', key('-', 'Minus', { ctrlKey: true })],
    ['mod+\\', key('\\', 'Backslash', { ctrlKey: true })],
    ['mod+shift+\\', key('|', 'Backslash', { ctrlKey: true, shiftKey: true })],
    ['mod+1', key('1', 'Digit1', { ctrlKey: true })],
    ['mod+shift+t', key('T', 'KeyT', { ctrlKey: true, shiftKey: true })],
    ['ctrl+shift+tab', key('Tab', 'Tab', { ctrlKey: true, shiftKey: true })],
    ['space', key(' ', 'Space')],
  ])('%s on a US keyboard', (combo, press) => {
    expect(matchesCombo(press, combo, false)).toBe(true)
  })

  it.each([
    // German: "/" is Shift+7, "?" is Shift+ß.
    ['/', key('/', 'Digit7', { shiftKey: true })],
    ['?', key('?', 'Minus', { shiftKey: true })],
    // French: digits need Shift, so Ctrl+1 types "&".
    ['mod+1', key('&', 'Digit1', { ctrlKey: true })],
    // Russian: the K key types "л".
    ['mod+k', key('л', 'KeyK', { ctrlKey: true })],
  ])('%s on other layouts', (combo, press) => {
    expect(matchesCombo(press, combo, false)).toBe(true)
  })

  it('goes by the letter typed where the layout moves letters around', () => {
    // French: the key labelled W is where US keyboards have Z.
    expect(matchesCombo(key('w', 'KeyZ', { ctrlKey: true }), 'mod+w', false)).toBe(true)
    expect(matchesCombo(key('z', 'KeyW', { ctrlKey: true }), 'mod+w', false)).toBe(false)
  })

  it('does not trigger Digit6 jumpToTab when AZERTY Ctrl+- directly matches zoomOut', () => {
    // French AZERTY: "-" sits on the physical Digit6 key without Shift.
    const azertyMinus = key('-', 'Digit6', { ctrlKey: true })
    expect(matchesCombo(azertyMinus, 'mod+-', false)).toBe(true)
    expect(matchesCombo(azertyMinus, 'mod+6', false)).toBe(false)

    // macOS Cmd+- on AZERTY Digit6 behaves the same.
    const macAzertyMinus = key('-', 'Digit6', { metaKey: true })
    expect(matchesCombo(macAzertyMinus, 'mod+-', true)).toBe(true)
    expect(matchesCombo(macAzertyMinus, 'mod+6', true)).toBe(false)

    // AZERTY digits that type non-shortcut characters (like "&" on Digit1) still match jumpToTab.
    expect(matchesCombo(key('&', 'Digit1', { ctrlKey: true }), 'mod+1', false)).toBe(true)
  })

  it('does not take keys with other modifiers', () => {
    expect(matchesCombo(key('k', 'KeyK', { ctrlKey: true, altKey: true }), 'mod+k', false)).toBe(false)
    expect(matchesCombo(key('K', 'KeyK', { ctrlKey: true, shiftKey: true }), 'mod+k', false)).toBe(false)
    expect(matchesCombo(key('j', 'KeyJ', { ctrlKey: true }), 'j', false)).toBe(false)
    expect(matchesCombo(key('|', 'Backslash', { ctrlKey: true, shiftKey: true }), 'mod+\\', false)).toBe(false)
  })

  it('uses Command on macOS and Ctrl elsewhere', () => {
    expect(matchesCombo(key('k', 'KeyK', { metaKey: true }), 'mod+k', true)).toBe(true)
    expect(matchesCombo(key('k', 'KeyK', { ctrlKey: true }), 'mod+k', true)).toBe(false)
    expect(matchesCombo(key('k', 'KeyK', { metaKey: true }), 'mod+k', false)).toBe(false)
    expect(matchesCombo(key('Tab', 'Tab', { ctrlKey: true }), 'ctrl+tab', true)).toBe(true)
  })

  const CODES: Record<string, string> = { '\\': 'Backslash', '=': 'Equal', '-': 'Minus', ',': 'Comma', '/': 'Slash' }

  it('triggers at most one entry for any combination in the table', () => {
    for (const mac of [true, false]) {
      for (const [id, def] of DEFS) {
        for (const combo of def.combos) {
          const parts = combo.endsWith('++') ? [...combo.slice(0, -2).split('+'), '+'] : combo.split('+')
          const typed = parts.pop()!
          const mod = parts.includes('mod')
          const press = key(typed === 'space' ? ' ' : typed, CODES[typed] ?? '', {
            metaKey: mod && mac, ctrlKey: parts.includes('ctrl') || (mod && !mac),
            altKey: parts.includes('alt'), shiftKey: parts.includes('shift'),
          })
          const hits = DEFS.filter(([, other]) => other.combos.some(c => matchesCombo(press, c, mac))).map(([other]) => other)
          expect(hits, combo).toEqual([id])
        }
      }
    }
  })
})

describe('labels', () => {
  it('shows Ctrl off macOS and the symbols on it', () => {
    expect(formatCombo('mod+shift+t', false)).toBe('Ctrl+Shift+T')
    expect(formatCombo('mod+shift+t', true)).toBe('⇧⌘T')
    expect(shortcutLabel('settings', false)).toBe('Ctrl+,')
    expect(shortcutLabel('settings', true)).toBe('⌘,')
    expect(shortcutLabel('jumpToTab', false)).toBe('Ctrl+1–9')
    expect(shortcutLabel('goBack', false)).toBe('Backspace or Alt+Left')
  })

  it('reads the notation of the global shortcut setting', () => {
    expect(formatCombo('CmdOrCtrl+Shift+N', false)).toBe('Ctrl+Shift+N')
    expect(formatCombo('CmdOrCtrl+Shift+N', true)).toBe('⇧⌘N')
  })
})
