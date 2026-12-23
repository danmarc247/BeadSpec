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
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via)-(?:neutral|gray|zinc|slate|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b/g,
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
    pattern: /\bshadow-(?!\(--shadow-(?:popover|dialog)\))/g,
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
  'src/components/ui/BdAutocomplete.tsx',
  'src/components/ui/Menu.tsx',
])

/**
 * Ratchet baseline of pre-existing violations outside `src/components/ui/*` and
 * `src/lib/palettes.ts`. Counts may only go DOWN as views migrate to design tokens.
 * New files and every file under `src/components/ui/*` must have 0 violations.
 */
const LEGACY_ALLOW_LIST: Record<string, number> = {
  'src/components/CommandPalette.tsx': 2,
  'src/components/ConnectingOverlay.tsx': 2,
  'src/components/ErrorBoundary.tsx': 1,
  'src/components/activity-feed/ActivityFeed.tsx': 1,
  'src/components/activity-feed/ActivityFilters.tsx': 3,
  'src/components/activity-feed/ActivityRow.tsx': 2,
  'src/components/bd-formulas/FormulasBrowser.tsx': 21,
  'src/components/bd-formulas/PourConfirmDialog.tsx': 8,
  'src/components/changes-browser/ChangeCard.tsx': 28,
  'src/components/changes-browser/ChangesBrowser.tsx': 17,
  'src/components/changes-browser/ImportModal.tsx': 7,
  'src/components/common/TaskLinkChip.tsx': 2,
  'src/components/epic-dashboard/EpicDashboard.tsx': 15,
  'src/components/health/BdHealthPanel.tsx': 16,
  'src/components/health/ProjectBackendPanel.tsx': 1,
  'src/components/health/ReviewsHealthTab.tsx': 3,
  'src/components/health/WorkerFindingsPanel.tsx': 6,
  'src/components/layout/ProjectSwitcher.tsx': 6,
  'src/components/layout/RefreshButton.tsx': 1,
  'src/components/layout/index.tsx': 6,
  'src/components/markdown/SymbolMentionPopover.tsx': 1,
  'src/components/memory-browser/MemoryBrowser.tsx': 9,
  'src/components/notifications/NotificationPrefs.tsx': 1,
  'src/components/recovery/RecoveryDialog.tsx': 6,
  'src/components/reviews/ReviewRow.tsx': 11,
  'src/components/settings/SettingsDialog.tsx': 15,
  'src/components/shared/ViewHelpHeader.tsx': 1,
  'src/components/shortcuts/ShortcutModal.tsx': 3,
  'src/components/task-detail/ActivityTimeline.tsx': 8,
  'src/components/task-detail/AssigneePicker.tsx': 1,
  'src/components/task-detail/BreadcrumbBar.tsx': 1,
  'src/components/task-detail/CommentsSection.tsx': 3,
  'src/components/task-detail/DependencyGraphTab.tsx': 46,
  'src/components/task-detail/DescriptionEditor.tsx': 1,
  'src/components/task-detail/DoltRevisionEntry.tsx': 8,
  'src/components/task-detail/GitHistoryPanel.tsx': 4,
  'src/components/task-detail/HumanQueueToggle.tsx': 8,
  'src/components/task-detail/InlineTitle.tsx': 1,
  'src/components/task-detail/LabelManager.tsx': 1,
  'src/components/task-detail/MemoryTrajectoryTab.tsx': 2,
  'src/components/task-detail/MismatchChips.tsx': 5,
  'src/components/task-detail/OpenSpecPanel.tsx': 27,
  'src/components/task-detail/OutsideFilterIndicator.tsx': 3,
  'src/components/task-detail/RufloMemoryPanel.tsx': 6,
  'src/components/task-detail/StatusDropdown.tsx': 8,
  'src/components/task-detail/TaskDetailPanel.tsx': 7,
  'src/components/task-list/BulkActionToolbar.tsx': 4,
  'src/components/task-list/TaskList.tsx': 8,
  'src/components/tray/TrayPopover.tsx': 5,
  'src/components/workspace/LeafPane.tsx': 6,
  'src/components/workspace/SplitContainer.tsx': 1,
  'src/components/workspace/TabBar.tsx': 3,
  'src/components/workspace/TabContextMenu.tsx': 1,
}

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
  const files = [...collectSourceFiles(join(repoRoot, 'src/components')), 'src/lib/palettes.ts'].sort()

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
})
