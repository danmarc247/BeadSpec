import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = resolve(import.meta.dirname, '../..')

/**
 * Third-party UI and interaction libraries MUST stay behind a single internal
 * adapter so routine dependency updates or major migrations only touch one file.
 */
const ISOLATED_PACKAGES: ReadonlyArray<{
  pattern: RegExp
  label: string
  allowed: ReadonlyArray<string>
}> = [
  {
    pattern: /from\s+['"]@radix-ui\/react-dialog['"]/,
    label: '@radix-ui/react-dialog',
    allowed: ['components/ui/Dialog.tsx'],
  },
  {
    pattern: /from\s+['"]@radix-ui\/react-popover['"]/,
    label: '@radix-ui/react-popover',
    allowed: ['components/ui/Popover.tsx', 'components/ui/Menu.tsx'],
  },
  {
    pattern: /from\s+['"]@radix-ui\/react-tabs['"]/,
    label: '@radix-ui/react-tabs',
    allowed: ['components/ui/Tabs.tsx'],
  },
  {
    pattern: /from\s+['"]@radix-ui\/react-tooltip['"]/,
    label: '@radix-ui/react-tooltip',
    allowed: ['components/ui/Tooltip.tsx'],
  },
  {
    pattern: /from\s+['"]lucide-react['"]/,
    label: 'lucide-react',
    allowed: ['components/ui/icons.ts', 'components/ui/Icon.tsx'],
  },
  {
    pattern: /from\s+['"]@dnd-kit\/(?:core|sortable|utilities)['"]/,
    label: '@dnd-kit/*',
    allowed: ['lib/dnd/index.ts'],
  },
  {
    pattern: /from\s+['"]react-resizable-panels['"]/,
    label: 'react-resizable-panels',
    allowed: ['components/workspace/SplitContainer.tsx'],
  },
  {
    pattern: /from\s+['"](?:react-markdown|remark-gfm)['"]/,
    label: 'react-markdown / remark-gfm',
    allowed: ['components/markdown/MarkdownView.tsx'],
  },
  {
    pattern: /from\s+['"]@xyflow\/react['"]/,
    label: '@xyflow/react',
    allowed: ['components/task-detail/DependencyCanvas.tsx'],
  },
  {
    pattern: /import\s+['"]@fontsource-variable\/inter['"]/,
    label: '@fontsource-variable/inter',
    allowed: ['lib/fonts.ts'],
  },
  {
    pattern: /from\s+['"]@tauri-apps\/api\/core['"]/,
    label: '@tauri-apps/api/core',
    allowed: ['bindings.ts'],
  },
]

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walkTsFiles(full, out)
    } else if (/\.(?:ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

describe('third-party component adapter boundary', () => {
  it('isolates third-party UI and interaction packages behind internal adapters', () => {
    const files = walkTsFiles(SRC_ROOT)
    const violations: string[] = []

    for (const file of files) {
      const rel = relative(SRC_ROOT, file).replace(/\\/g, '/')
      if (rel === 'lib/__tests__/thirdPartyBoundary.test.ts') continue
      const text = readFileSync(file, 'utf8')
      for (const rule of ISOLATED_PACKAGES) {
        if (rule.pattern.test(text) && !rule.allowed.includes(rel)) {
          violations.push(`${rel} imports ${rule.label} directly (allowed only in ${rule.allowed.join(', ')})`)
        }
      }
    }

    expect(violations).toEqual([])
  })
})
