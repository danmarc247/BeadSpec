// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useViewFilters } from '../../hooks/useViewFilters'
import type { ViewFilters } from '../../lib/view-filters'
import {
  deleteNamedFilterView,
  saveNamedFilterView,
  useViewFilterStore,
} from '../../stores/viewFilterStore'
import { ViewFilterBar } from './ViewFilterBar'

vi.mock('../../hooks/useProject', () => ({
  useActiveProject: () => '/demo/harbor',
}))

interface Row {
  id: string
  name: string
  status: string
}

const ROWS: Row[] = [
  { id: '1', name: 'coder-1', status: 'working' },
  { id: '2', name: 'coder-2', status: 'stuck' },
  { id: '3', name: 'reviewer', status: 'idle' },
]

const DEF: ViewFilters<Row> = {
  noun: ['agent', 'agents'],
  text: row => [row.name, row.status],
  filters: [
    { id: 'status', label: 'Status', kind: 'choice', value: row => row.status },
  ],
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeEach(() => {
  useViewFilterStore.setState({ projects: {}, savedViews: {} })
})

afterEach(() => {
  if (root) {
    act(() => root!.unmount())
    root = null
  }
  host?.remove()
  host = null
})

function Harness() {
  const view = useViewFilters('agents-test', DEF, ROWS)
  return (
    <div>
      <ViewFilterBar view={view} />
      <ul data-testid="rows">
        {view.rows.map(row => <li key={row.id}>{row.name}</li>)}
      </ul>
    </div>
  )
}

describe('saved filter views', () => {
  it('saves, applies, and deletes named filter views per project and view', () => {
    const saved = saveNamedFilterView('/demo/harbor', 'agents-test', 'Stuck only', {
      choices: { status: ['stuck'] },
    })
    expect(saved).not.toBeNull()
    expect(useViewFilterStore.getState().savedViews['/demo/harbor']['agents-test']).toHaveLength(1)

    // Another project stays isolated.
    saveNamedFilterView('/demo/other', 'agents-test', 'Idle only', {
      choices: { status: ['idle'] },
    })
    expect(useViewFilterStore.getState().savedViews['/demo/harbor']['agents-test']).toHaveLength(1)
    expect(useViewFilterStore.getState().savedViews['/demo/other']['agents-test']).toHaveLength(1)

    deleteNamedFilterView('/demo/harbor', 'agents-test', saved!.id)
    expect(useViewFilterStore.getState().savedViews['/demo/harbor']['agents-test']).toEqual([])
    expect(useViewFilterStore.getState().savedViews['/demo/other']['agents-test']).toHaveLength(1)
  })

  it('applies a saved view from ViewFilterBar and restores rows after clearing', () => {
    saveNamedFilterView('/demo/harbor', 'agents-test', 'Stuck workers', {
      choices: { status: ['stuck'] },
    })

    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => { root!.render(<Harness />) })

    const rowNames = () => [...host!.querySelectorAll('[data-testid="rows"] li')].map(el => el.textContent)
    expect(rowNames()).toEqual(['coder-1', 'coder-2', 'reviewer'])

    const savedButton = [...host.querySelectorAll('button')].find(btn => btn.textContent?.includes('Saved views'))!
    act(() => { savedButton.click() })

    const applyBtn = [...document.querySelectorAll('button')].find(btn => btn.textContent?.trim() === 'Stuck workers')!
    act(() => { applyBtn.click() })
    expect(rowNames()).toEqual(['coder-2'])

    const clearBtn = [...host.querySelectorAll('button')].find(btn => btn.textContent?.trim() === 'Clear all')!
    act(() => { clearBtn.click() })
    expect(rowNames()).toEqual(['coder-1', 'coder-2', 'reviewer'])
  })
})
