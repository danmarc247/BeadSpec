// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HashStateProvider, useAppState } from '../../contexts/HashStateContext'
import { SettingsProvider } from '../../contexts/SettingsContext'
import { AppTooltipProvider } from '../ui/Tooltip'
import { useProjectStore } from '../../hooks/useProject'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { DEFAULT_SETTINGS } from '../../stores/settingsStore'
import { cleanUp, click, find, mockBackend, render } from '../../test/render'
import { ViewSwitcher } from './ViewSwitcher'

function ActiveViewProbe() {
  const { state } = useAppState()
  return <output data-testid="active-view">{state.view ?? 'all'}</output>
}

function renderSwitcher(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <AppTooltipProvider>
          <HashStateProvider>
            <ViewSwitcher />
            <ActiveViewProbe />
          </HashStateProvider>
        </AppTooltipProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  )
}

function navLabels(): string[] {
  const nav = document.querySelector('nav[aria-label="Main views"]')
  if (!nav) return []
  return [...nav.querySelectorAll('button')].map(b => b.textContent?.trim() ?? '')
}

describe('ViewSwitcher modular visibility', () => {
  let client: QueryClient

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    window.location.hash = ''
    mockBackend({ stored: { settings: { ...DEFAULT_SETTINGS, advancedMode: true } } })
    useModuleSettingsStore.getState().reset()
    useProjectStore.setState({
      activeProject: '/home/dev/code/harbor',
      activeProjectId: 'proj-1',
      workspaceContext: null,
      capabilities: {
        has_beads: true,
        has_openspec: true,
        has_gas_city: true,
        has_gitnexus: true,
        has_git: true,
        detected_trackers: ['beads'],
      },
      connecting: null,
      switcherOpen: false,
    })
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  })

  afterEach(async () => {
    client.clear()
    await cleanUp()
  })

  it('hides OpenSpec, Gas City, and Code flows when disabled in module settings', async () => {
    await renderSwitcher(client)
    expect(navLabels()).toContain('OpenSpec')
    expect(navLabels()).toContain('Gas City')
    expect(navLabels()).toContain('Code flows')

    await act(async () => {
      useModuleSettingsStore.getState().setEnableOpenSpec(false)
      useModuleSettingsStore.getState().setEnableGasCity(false)
      useModuleSettingsStore.getState().setEnableGitCodeViews(false)
    })

    expect(navLabels()).not.toContain('OpenSpec')
    expect(navLabels()).not.toContain('Gas City')
    expect(navLabels()).not.toContain('Code flows')
    expect(navLabels()).toContain('All')
    expect(navLabels()).toContain('Progress')
  })

  it('redirects from Code flows to Progress when PM Mode preset is applied', async () => {
    await renderSwitcher(client)
    await click(find<HTMLButtonElement>('button', /^Code flows$/))
    expect(document.querySelector('[data-testid="active-view"]')?.textContent).toBe('processes')

    await act(async () => {
      useModuleSettingsStore.getState().applyPreset('pm')
    })

    await vi.waitFor(() => {
      expect(navLabels()).not.toContain('Code flows')
      expect(document.querySelector('[data-testid="active-view"]')?.textContent).toBe('progress')
    })
  })

  it('redirects cleanly to OpenSpec in an openspec-only project without Beads', async () => {
    useProjectStore.setState({
      capabilities: {
        has_beads: false,
        has_openspec: true,
        has_gas_city: false,
        has_gitnexus: false,
        has_git: false,
        detected_trackers: [],
      },
    })

    await renderSwitcher(client)

    await vi.waitFor(() => {
      expect(navLabels()).toEqual(['Needs you', 'All', 'Progress', 'Costs', 'OpenSpec', 'Activity', 'Memory', 'Gas City', 'Code flows'])
      expect(document.querySelector('[data-testid="active-view"]')?.textContent).toBe('changes')
    })
  })

  it('redirects cleanly to Gas City in a gascity-only project without Beads', async () => {
    useProjectStore.setState({
      capabilities: {
        has_beads: false,
        has_openspec: false,
        has_gas_city: true,
        has_gitnexus: false,
        has_git: false,
        detected_trackers: [],
      },
    })

    await renderSwitcher(client)

    await vi.waitFor(() => {
      expect(navLabels()).toEqual(['Needs you', 'All', 'OpenSpec', 'Activity', 'Memory', 'Gas City', 'Code flows'])
      expect(document.querySelector('[data-testid="active-view"]')?.textContent).toBe('gascity')
    })
  })

  it('renders grouped sidebar headings, supports rail mode, and handles arrow-key navigation', async () => {
    const onToggle = vi.fn()
    await render(
      <QueryClientProvider client={client}>
        <SettingsProvider>
          <AppTooltipProvider>
            <HashStateProvider>
              <ViewSwitcher collapsed={false} onToggleCollapse={onToggle} />
            </HashStateProvider>
          </AppTooltipProvider>
        </SettingsProvider>
      </QueryClientProvider>,
    )

    const aside = document.querySelector('[data-sidebar="full"]')
    expect(aside).not.toBeNull()
    expect(aside?.textContent).toContain('Work')
    expect(aside?.textContent).toContain('Planning')
    expect(aside?.textContent).toContain('Automation')
    expect(aside?.textContent).toContain('Code')

    const buttons = [...document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Main views"] button')]
    buttons[0].focus()
    await act(async () => {
      buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(document.activeElement).toBe(buttons[1])

    await click(find<HTMLButtonElement>('button', /^Collapse sidebar$/))
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})
