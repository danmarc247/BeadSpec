// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildDemoToolsReport } from '../../demo/tools'
import { useProjectStore } from '../../hooks/useProject'
import { useSettingsWindow } from '../../stores/settingsWindow'
import { useToolUpdatesStore } from '../../stores/toolUpdatesStore'
import { cleanUp, render } from '../../test/render'
import { OutdatedToolsIndicator } from './OutdatedToolsIndicator'

const HARBOR = '/projects/harbor'

describe('OutdatedToolsIndicator', () => {
  beforeEach(() => {
    useProjectStore.setState({ activeProject: HARBOR })
    useSettingsWindow.setState({ page: null, setting: null })
    useToolUpdatesStore.setState({ places: {}, outdated: {}, checkedAt: {}, app: null, announced: [], announcedFarBehind: [] })
  })
  afterEach(() => cleanUp())

  it('stays hidden when no required tools are outdated or only optional tools have updates', async () => {
    const report = buildDemoToolsReport(HARBOR, 'now', 'fresh')
    const onlyOptionalOutdated = {
      ...report,
      tools: report.tools.map(tool =>
        tool.id === 'openspec' ? { ...tool, installed_version: '2.4.2', status: 'up_to_date' as const } : tool,
      ),
    }
    useToolUpdatesStore.getState().recordTools(HARBOR, onlyOptionalOutdated)
    await render(<OutdatedToolsIndicator />)
    expect(document.querySelector('[data-testid="outdated-tools-indicator"]')).toBeNull()
  })

  it('shows a quiet yellow indicator for a slightly outdated required tool and opens Tools & Updates', async () => {
    useToolUpdatesStore.getState().recordTools(HARBOR, buildDemoToolsReport(HARBOR, 'now', 'fresh'))
    await render(<OutdatedToolsIndicator />)
    const pill = document.querySelector<HTMLButtonElement>('[data-testid="outdated-tools-indicator"]')
    expect(pill).not.toBeNull()
    expect(pill?.dataset.severity).toBe('slightly')
    expect(pill?.textContent).toContain('OpenSpec update')
    expect(pill?.getAttribute('aria-label')).toContain('OpenSpec 2.4.1 → 2.4.2')

    await act(async () => pill!.click())
    expect(useSettingsWindow.getState().page).toBe('Tools & Updates')
  })

  it('marks major-version-behind or unsupported required tools as far behind', async () => {
    useToolUpdatesStore.getState().recordTools(HARBOR, buildDemoToolsReport(HARBOR, 'now', 'outdated'))
    await render(<OutdatedToolsIndicator />)
    const pill = document.querySelector<HTMLButtonElement>('[data-testid="outdated-tools-indicator"]')
    expect(pill).not.toBeNull()
    expect(pill?.dataset.severity).toBe('far_behind')
    expect(pill?.textContent).toContain('GitNexus outdated')
  })
})
