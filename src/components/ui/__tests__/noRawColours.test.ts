import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

interface Rule {
  name: string
  pattern: RegExp
}

const RULES: Rule[] = [
  {
    name: 'raw-tailwind-color',
    pattern:
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|accent|shadow|placeholder|outline|caret|decoration)-(?:neutral|gray|zinc|slate|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b/g,
  },
  {
    name: 'text-white-or-bg-black',
    pattern: /\b(?:text-white|bg-black)\b/g,
  },
  {
    name: 'inline-color-literal',
    pattern: /#[0-9a-fA-F]{3,8}\b|\brgb\(|\brgba\(|\boklch\(/g,
  },
  {
    name: 'arbitrary-px-text',
    pattern: /\btext-\[\d+px\]/g,
  },
  {
    name: 'font-bold',
    pattern: /\bfont-bold\b/g,
  },
  {
    name: 'raw-shadow',
    pattern: /(?<!--)\bshadow-(?!\(--shadow-(?:panel|popover|dialog)\))/g,
  },
  {
    name: 'backdrop-or-gradient',
    pattern: /\b(?:backdrop-blur|bg-gradient|bg-linear)/g,
  },
  {
    name: 'window-breakpoint',
    pattern: /(?:^|[\s'"`])(?:sm|md|lg|xl|2xl):[a-zA-Z0-9\-[\]!]/g,
  },
]

const SHADOW_ALLOWED_FILES = new Set([
  'src/components/ui/Dialog.tsx',
  'src/components/ui/Popover.tsx',
  'src/components/ui/Toast.tsx',
  'src/components/ui/Tooltip.tsx',
  'src/components/ui/Menu.tsx',
])

/**
 * Ratchet baseline of pre-existing violations outside `src/components/ui/*` and
 * `src/lib/palettes.ts`. Counts may only go DOWN as views migrate to design tokens.
 * New files and every file under `src/components/ui/*` must have 0 violations.
 */
const LEGACY_ALLOW_LIST: Record<string, number> = {
  'src/components/ConnectingOverlay.tsx': 2,
  'src/components/activity-feed/ActivityFeed.tsx': 1,
  'src/components/layout/ProjectSwitcher.tsx': 1,
  'src/components/layout/index.tsx': 4,
  'src/components/markdown/SymbolMentionPopover.tsx': 1,
  'src/components/tray/TrayPopover.tsx': 1,
  'src/components/workspace/TabContextMenu.tsx': 1,
}

/** An edge that is too faint for a control, with or without opacity. */
const WEAK_EDGE = /(?<![:\w-])border-\(--color-border(?:-strong)?\)/

const repoRoot = process.cwd()

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue
      results.push(...collectSourceFiles(full))
    } else if (/\.(?:ts|tsx)$/.test(entry.name) && !/\.test\.(?:ts|tsx)$/.test(entry.name)) {
      results.push(relative(repoRoot, full).replace(/\\/g, '/'))
    }
  }
  return results
}

function scanFile(relPath: string): Array<{ rule: string; count: number }> {
  const contents = readFileSync(join(repoRoot, relPath), 'utf8')
  const findings: Array<{ rule: string; count: number }> = []
  for (const rule of RULES) {
    if (rule.name === 'raw-shadow' && SHADOW_ALLOWED_FILES.has(relPath)) continue
    rule.pattern.lastIndex = 0
    const matches = contents.match(rule.pattern)
    if (matches && matches.length > 0) {
      findings.push({ rule: rule.name, count: matches.length })
    }
  }
  return findings
}

describe('design system token ratchet (FOUNDATIONS 11.2)', () => {
  const files = [...collectSourceFiles(join(repoRoot, 'src/components')), 'src/App.tsx', 'src/QuickCaptureApp.tsx', 'src/lib/palettes.ts'].sort()

  it('enforces zero raw colours, arbitrary px sizes, bold, shadows, gradients, or window variants in ui/* and palettes.ts', () => {
    const strictFiles = files.filter(
      (file) => file.startsWith('src/components/ui/') || file === 'src/lib/palettes.ts',
    )
    const violations: string[] = []
    for (const file of strictFiles) {
      const findings = scanFile(file)
      if (findings.length > 0) {
        violations.push(`${file}: ${findings.map((f) => `${f.rule}=${f.count}`).join(', ')}`)
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })

  it('never lets any component file exceed its ratchet ceiling or introduce new offending files', () => {
    const regressions: string[] = []
    for (const file of files) {
      const findings = scanFile(file)
      const total = findings.reduce((sum, f) => sum + f.count, 0)
      const allowed = LEGACY_ALLOW_LIST[file] ?? 0
      if (total > allowed) {
        const detail = findings.map((f) => `${f.rule}=${f.count}`).join(', ')
        regressions.push(`${file}: found ${total} (ceiling ${allowed}) [${detail}]`)
      }
    }
    expect(regressions, regressions.join('\n')).toEqual([])
  })

  it('gives every text field and select an edge that is visible enough (WCAG 1.4.11)', () => {
    const weak: string[] = []
    for (const file of files) {
      const contents = readFileSync(join(repoRoot, file), 'utf8')
      for (const [element] of contents.matchAll(/<(?:input|textarea|select)\b[\s\S]*?(?=<[A-Za-z/])/g)) {
        if (WEAK_EDGE.test(element)) weak.push(`${file}: ${element.split('\n')[0].trim()}`)
      }
      // The class can also be in a constant, or on a box around a field without an edge.
      for (const [line] of contents.matchAll(/^const (?:INPUT|FIELD)\w* = .*$|^.*\bfocus-within:border-.*$/gm)) {
        if (WEAK_EDGE.test(line)) weak.push(`${file}: ${line.trim()}`)
      }
    }
    expect(weak, weak.join('\n')).toEqual([])
  })
})
