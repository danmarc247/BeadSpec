import { readFileSync } from 'node:fs'
import { ESLint } from 'eslint'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function read(relativePath: string) {
  return readFileSync(join(process.cwd(), relativePath), 'utf8')
}

describe('accessibility pass contract', () => {
  it('uses the global accent-text focus-visible outline without per-component suppression', () => {
    const indexCss = read('src/index.css')
    const button = read('src/components/ui/Button.tsx')
    const iconButton = read('src/components/ui/IconButton.tsx')
    const tabs = read('src/components/ui/Tabs.tsx')

    expect(indexCss).toContain('*:focus-visible')
    expect(indexCss).toContain('outline: 2px solid var(--color-accent-text)')
    expect(indexCss).toContain('outline-offset: 2px')
    for (const source of [button, iconButton, tabs]) {
      expect(source).not.toContain('focus-visible:outline-none')
    }
  })

  it('provides names for icon-only controls and labels for form fields', () => {
    const taskList = read('src/components/task-list/TaskList.tsx')
    const changesBrowser = read('src/components/changes-browser/ChangesBrowser.tsx')
    const filterBar = read('src/components/filters/ViewFilterBar.tsx')
    const memoryBrowser = read('src/components/memory-browser/MemoryBrowser.tsx')

    expect(taskList).toContain('return `Sort ${labels[field]} ${direction}`')
    for (const label of ['Title', 'Status', 'Priority']) {
      expect(taskList).toContain(`'${label}'`)
    }
    expect(taskList).toContain("aria-label={sortLabel('title')}")
    expect(taskList).toContain("aria-label={sortLabel('status')}")
    expect(taskList).toContain("aria-label={sortLabel('priority')}")
    expect(changesBrowser).toContain('role="tablist" aria-label="Change state"')
    expect(filterBar).toContain('aria-label={`Search ${noun[1]}`}')
    for (const view of ['changes-browser/ChangesBrowser', 'process-browser/ProcessBrowser', 'health/ReviewsHealthTab', 'health/SessionsTab', 'health/WorkerFindingsPanel', 'progress/ProgressFilters']) {
      expect(read(`src/components/${view}.tsx`), view).toContain('<ViewFilterBar view={view}')
    }
    expect(memoryBrowser).toContain('htmlFor="memory-key"')
    expect(memoryBrowser).toContain('htmlFor="memory-value"')
  })

  it('adds redundant non-color cues to state indicators', () => {
    const statusDropdown = read('src/components/task-detail/StatusDropdown.tsx')
    const openSpecPanel = read('src/components/task-detail/OpenSpecPanel.tsx')
    const impactPanel = read('src/components/task-detail/ImpactPanel.tsx')
    const viewSwitcher = read('src/components/layout/ViewSwitcher.tsx')

    expect(statusDropdown).toContain('STATUS_ICONS')
    expect(statusDropdown).toContain("name={STATUS_ICONS[s]}")
    expect(openSpecPanel).toContain('aria-label={result.valid ? \'passed\' : \'failed\'}')
    expect(impactPanel).toContain('aria-label={`risk: ${report.risk}`}')
    // The dot next to "Needs you" always comes with the number, also for screen readers.
    expect(viewSwitcher).toContain("`${v.label}, ${waiting} ${waiting === 1 ? 'item' : 'items'}`")
  })

  it('makes every accessibility rule an error', async () => {
    const { rules } = await new ESLint().calculateConfigForFile('src/App.tsx') as { rules: Record<string, unknown[]> }
    const severities = Object.entries(rules).filter(([rule]) => rule.startsWith('jsx-a11y/'))
    expect(severities.length).toBeGreaterThan(30)
    expect(severities.filter(([, [severity]]) => severity !== 2)).toEqual([])
  })
})
