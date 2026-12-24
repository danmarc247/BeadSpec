import type { ReactNode } from 'react'
import { JSDOM } from 'jsdom'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Panel } from '../Panel'
import { Section } from '../Section'
import { Stack } from '../Stack'
import { Toolbar } from '../Toolbar'
import { ViewHeader } from '../ViewHeader'

const render = (ui: ReactNode) => new JSDOM(renderToStaticMarkup(ui)).window.document.body

describe('layout parts', () => {
  it('starts the header and the toolbar of a view at the same edge', () => {
    const body = render(<><ViewHeader title="Progress" /><Toolbar label="Filters">x</Toolbar></>)
    for (const slot of ['view-header', 'toolbar']) {
      expect(body.querySelector(`[data-slot=${slot}]`)?.classList.contains('px-(--space-page-x)'), slot).toBe(true)
    }
  })

  it('shows the title of a view as a heading, with its description and actions', () => {
    const header = render(<ViewHeader title="Progress" description="Plans and issues" actions={<button>Print</button>} />)
    expect(header.querySelector('h2')?.textContent).toBe('Progress')
    expect(header.textContent).toContain('Plans and issues')
    expect(header.querySelector('button')?.textContent).toBe('Print')
  })

  it('names a toolbar and keeps what belongs to its end apart', () => {
    const toolbar = render(<Toolbar label="Filters" end={<button>Sort</button>}><button>Status</button></Toolbar>).querySelector('[role=group]')
    expect(toolbar?.getAttribute('aria-label')).toBe('Filters')
    expect(toolbar?.querySelector('[data-slot=toolbar-end]')?.textContent).toBe('Sort')
  })

  it('names a section and a panel by their titles', () => {
    const body = render(<><Section title="Plans">a</Section><Section title="Issues">b</Section><Panel title="Agents">c</Panel></>)
    const names = [...body.querySelectorAll('section')].map(part => body.querySelector(`[id="${part.getAttribute('aria-labelledby')}"]`)?.textContent)
    expect(names).toEqual(['Plans', 'Issues', 'Agents'])
    expect([...body.querySelectorAll('h3')]).toHaveLength(3)
  })

  it('lets rows in a panel reach its edges, and keeps the title at the inner edge', () => {
    const panel = render(<Panel title="Agents" flush><ul /></Panel>).querySelector('section')!
    expect(panel.querySelector('ul')?.parentElement?.className).not.toContain('--space-panel')
    expect(panel.firstElementChild?.className).toContain('px-(--space-panel)')
  })

  it('has one distance for each role', () => {
    const gap = (ui: ReactNode) => /gap-\((--[\w-]+)\)/.exec(render(ui).firstElementChild!.className)?.[1]
    expect(gap(<Stack />)).toBe('--space-stack')
    expect(gap(<Stack gap="tight" />)).toBe('--space-stack-tight')
    expect(gap(<Stack gap="section" />)).toBe('--space-section')
    expect(gap(<Stack row />)).toBe('--space-inline')
  })

  it('can be a list', () => {
    expect(render(<Stack as="ul"><li>a</li></Stack>).firstElementChild?.tagName).toBe('UL')
  })
})
