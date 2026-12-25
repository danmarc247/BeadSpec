import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SHORTCUTS, type ShortcutDef, type ShortcutId } from './shortcuts'
import { DEFAULT_SETTINGS } from '../stores/settingsStore'

const SHORTCUTS_DOC_PATH = resolve(import.meta.dirname, '../../docs-site/guide/keyboard-shortcuts.md')

const GROUP_TO_SECTION: Record<ShortcutDef['group'], string> = {
  Navigation: 'Navigation',
  Issues: 'Task Actions',
  'Tabs and panes': 'Workspace & Tabs',
  App: 'App',
}

const KEY_ALIASES: Record<string, string> = {
  '↓': 'arrowdown',
  down: 'arrowdown',
  '↑': 'arrowup',
  up: 'arrowup',
  '←': 'arrowleft',
  left: 'arrowleft',
  '→': 'arrowright',
  right: 'arrowright',
  esc: 'escape',
  escape: 'escape',
  enter: 'enter',
  space: 'space',
  backspace: 'backspace',
  tab: 'tab',
}

interface ParsedShortcut {
  section: string
  combo: string
  raw: string
}

interface ParseResult {
  entries: ParsedShortcut[]
  errors: string[]
}

function normalizeKeyToken(raw: string): string {
  const trimmed = raw.trim()
  const lower = trimmed.toLowerCase()
  return KEY_ALIASES[trimmed] ?? KEY_ALIASES[lower] ?? lower
}

function formatCanonical(mods: { mod: boolean; ctrl: boolean; alt: boolean; shift: boolean }, key: string): string {
  return [
    mods.mod && 'mod',
    mods.ctrl && 'ctrl',
    mods.alt && 'alt',
    mods.shift && 'shift',
    normalizeKeyToken(key),
  ]
    .filter(Boolean)
    .join('+')
}

function normalizeMacToken(raw: string): string {
  const cleaned = raw.replace(/`/g, '').trim()
  // Range syntax such as ⌘1–⌘9
  const rangeMatch = cleaned.match(/^([⌘⌃⌥⇧]+)(\d)[–-]\1(\d)$/)
  if (rangeMatch) {
    const [, glyphs, start, end] = rangeMatch
    return formatCanonical(
      {
        mod: glyphs.includes('⌘'),
        ctrl: glyphs.includes('⌃'),
        alt: glyphs.includes('⌥'),
        shift: glyphs.includes('⇧'),
      },
      `${start}–${end}`,
    )
  }

  let rest = cleaned
  const mods = { mod: false, ctrl: false, alt: false, shift: false }
  while (rest.length > 0) {
    const head = rest[0]
    if (head === '⌘') mods.mod = true
    else if (head === '⌃') mods.ctrl = true
    else if (head === '⌥') mods.alt = true
    else if (head === '⇧') mods.shift = true
    else break
    rest = rest.slice(1)
  }
  return formatCanonical(mods, rest)
}

function normalizeStandardToken(raw: string, ctrlMeansMod: boolean): string {
  const cleaned = raw.replace(/`/g, '').trim()
  // Range syntax such as Ctrl+1–Ctrl+9
  const rangeMatch = cleaned.match(/^((?:(?:Ctrl|Alt|Shift|CmdOrCtrl)\+)+)(\d)[–-]\1(\d)$/i)
  if (rangeMatch) {
    const prefix = rangeMatch[1].toLowerCase()
    return formatCanonical(
      {
        mod: prefix.includes('cmdorctrl+') || (ctrlMeansMod && prefix.includes('ctrl+')),
        ctrl: !ctrlMeansMod && prefix.includes('ctrl+'),
        alt: prefix.includes('alt+'),
        shift: prefix.includes('shift+'),
      },
      `${rangeMatch[2]}–${rangeMatch[3]}`,
    )
  }

  // Handle trailing "+" as the key itself, e.g. Ctrl++
  const cut = cleaned.lastIndexOf('+', cleaned.length - 2)
  const modParts = cut === -1 ? [] : cleaned.slice(0, cut).split('+').map(p => p.trim().toLowerCase())
  const key = cut === -1 ? cleaned : cleaned.slice(cut + 1)
  const hasCtrl = modParts.includes('ctrl')
  const hasCmdOrCtrl = modParts.includes('cmdorctrl') || modParts.includes('commandorcontrol') || modParts.includes('mod')
  return formatCanonical(
    {
      mod: hasCmdOrCtrl || (ctrlMeansMod && hasCtrl),
      ctrl: !ctrlMeansMod && hasCtrl,
      alt: modParts.includes('alt'),
      shift: modParts.includes('shift'),
    },
    key,
  )
}

function hasMacModifier(token: string): boolean {
  return /[⌘⌃⌥⇧]/.test(token)
}

function hasStandardModifier(token: string): boolean {
  return /\b(?:Ctrl|Alt|Shift)\+/i.test(token)
}

function parseShortcutCell(section: string, cell: string): ParseResult {
  const entries: ParsedShortcut[] = []
  const errors: string[] = []

  for (const alternative of cell.split(/\s+or\s+/i)) {
    const parts = alternative.split(/\s+\/\s+/).map(p => p.trim()).filter(Boolean)
    if (parts.length === 2 && hasMacModifier(parts[0]) && hasStandardModifier(parts[1])) {
      const macCombo = normalizeMacToken(parts[0])
      const winCombo = normalizeStandardToken(parts[1], parts[0].includes('⌘'))
      if (macCombo !== winCombo) {
        errors.push(`Section "${section}": macOS/Windows mismatch in "${alternative}" (${macCombo} vs ${winCombo})`)
      } else {
        entries.push({ section, combo: macCombo, raw: alternative })
      }
      continue
    }

    for (const part of parts) {
      const combo = hasMacModifier(part) ? normalizeMacToken(part) : normalizeStandardToken(part, false)
      entries.push({ section, combo, raw: part })
    }
  }

  return { entries, errors }
}

/** Parse Markdown shortcut tables from keyboard-shortcuts.md grouped by ## section heading. */
function parseShortcutsDoc(markdown: string): ParseResult {
  const entries: ParsedShortcut[] = []
  const errors: string[] = []
  let section = ''

  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+?)\s*$/)
    if (heading) {
      section = heading[1]
      continue
    }
    const row = line.match(/^\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/)
    if (!row || !section) continue
    const shortcutCell = row[1].trim()
    if (shortcutCell === 'Shortcut' || /^-+$/.test(shortcutCell)) continue

    const parsed = parseShortcutCell(section, shortcutCell)
    entries.push(...parsed.entries)
    errors.push(...parsed.errors)
  }

  return { entries, errors }
}

function compareShortcutsDoc(markdown: string): string[] {
  const { entries, errors } = parseShortcutsDoc(markdown)
  const problems = [...errors]

  const mainEntries = entries.filter(e => e.section !== 'Quick Capture')
  const quickCaptureEntries = entries.filter(e => e.section === 'Quick Capture')

  // 1. Every user-facing shortcut in SHORTCUTS must be documented in the matching section.
  for (const [id, def] of Object.entries(SHORTCUTS) as Array<[ShortcutId, ShortcutDef]>) {
    const expectedSection = GROUP_TO_SECTION[def.group]
    const requiredCombos = def.display ?? def.combos.slice(0, 1)
    for (const combo of requiredCombos) {
      const normalized = normalizeStandardToken(combo, false)
      const matched = mainEntries.find(e => e.combo === normalized)
      if (!matched) {
        problems.push(`Missing shortcut in docs: ${id} (${combo}) expected in "${expectedSection}"`)
      } else if (matched.section !== expectedSection) {
        problems.push(
          `Wrong section for ${id} (${combo}): documented in "${matched.section}", expected "${expectedSection}"`,
        )
      }
    }
  }

  // 2. Every shortcut documented in the main-window sections must exist in SHORTCUTS (no stale docs).
  const validCombos = new Set<string>()
  for (const def of Object.values(SHORTCUTS) as ShortcutDef[]) {
    for (const combo of [...def.combos, ...(def.display ?? [])]) {
      validCombos.add(normalizeStandardToken(combo, false))
    }
  }
  for (const entry of mainEntries) {
    if (!validCombos.has(entry.combo)) {
      problems.push(`Stale or unknown shortcut in docs ("${entry.section}"): ${entry.raw} -> ${entry.combo}`)
    }
  }

  // 3. Default Quick Capture global shortcut must match DEFAULT_SETTINGS.quickCaptureShortcut.
  const expectedQuickCapture = normalizeStandardToken(DEFAULT_SETTINGS.quickCaptureShortcut, true)
  if (!quickCaptureEntries.some(e => e.combo === expectedQuickCapture)) {
    problems.push(`Missing default Quick Capture shortcut (${expectedQuickCapture}) in "Quick Capture" section`)
  }

  return problems
}

describe('keyboard shortcuts documentation', () => {
  it('matches every shortcut in src/lib/shortcuts.ts with no missing or stale entries', () => {
    const markdown = readFileSync(SHORTCUTS_DOC_PATH, 'utf8')
    expect(compareShortcutsDoc(markdown)).toEqual([])
  })

  it('fails when a shortcut is missing from the doc, stale, or mismatched across platforms', () => {
    const markdown = readFileSync(SHORTCUTS_DOC_PATH, 'utf8')

    // Missing shortcut (remove Escape row from Task Actions)
    const missingEscape = markdown.replace('| `Escape` | Close status menu or clear selection |\n', '')
    expect(compareShortcutsDoc(missingEscape)).toEqual(
      expect.arrayContaining([expect.stringContaining('Missing shortcut in docs: dismiss (escape)')]),
    )

    // Stale shortcut added to docs
    const withStale = markdown.replace(
      '| `⌘,` / `Ctrl+,` | Open settings |',
      '| `⌘,` / `Ctrl+,` | Open settings |\n| `⌘Q` / `Ctrl+Q` | Removed shortcut |',
    )
    expect(compareShortcutsDoc(withStale)).toEqual(
      expect.arrayContaining([expect.stringContaining('Stale or unknown shortcut in docs ("App")')]),
    )

    // Platform mismatch (⌘W paired with Ctrl+Q)
    const withMismatch = markdown.replace('| `⌘W` / `Ctrl+W` |', '| `⌘W` / `Ctrl+Q` |')
    expect(compareShortcutsDoc(withMismatch)).toEqual(
      expect.arrayContaining([expect.stringContaining('macOS/Windows mismatch')]),
    )
  })
})
