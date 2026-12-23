import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { createRoot, type Root } from 'react-dom/client'
import { Status } from '../Status'
import { StatusPill } from '../StatusPill'
import { StatusDot } from '../StatusDot'
import { PriorityChip } from '../PriorityChip'
import { Badge, type BadgeVariant } from '../Badge'

let dom: JSDOM
let root: Root | undefined
let host: HTMLDivElement

function installDom() {
  dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/',
  })
  globalThis.window = dom.window as unknown as Window & typeof globalThis
  globalThis.document = dom.window.document
  globalThis.HTMLElement = dom.window.HTMLElement
  globalThis.SVGElement = dom.window.SVGElement
  globalThis.Node = dom.window.Node
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = dom.window.document.getElementById('root') as HTMLDivElement
}

function render(ui: React.ReactNode) {
  act(() => {
    root = createRoot(host)
    root.render(ui)
  })
  return host
}

describe('Status, PriorityChip, StatusDot, and Badge', () => {
  beforeEach(() => {
    installDom()
  })

  afterEach(() => {
    if (root) {
      act(() => root?.unmount())
    }
    root = undefined
    dom.window.close()
  })

  it('renders Status with a tone-coloured glyph and sentence-case word', () => {
    const container = render(<Status status="in_progress" />)
    expect(container.textContent).toBe('In progress')
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('class')).toContain('text-(--color-info)')
  })

  it('renders Status in glyphOnly mode with role="img" and aria-label', () => {
    const container = render(<Status status="blocked" glyphOnly />)
    expect(container.textContent).toBe('')
    const img = container.querySelector('[role="img"]')
    expect(img?.getAttribute('aria-label')).toBe('Blocked')
  })

  it('renders StatusPill with glyph + sentence-case label and token classes', () => {
    const container = render(<StatusPill status="in_progress" />)
    const pill = container.firstElementChild as HTMLElement
    expect(pill.textContent).toContain('In progress')
    expect(pill.querySelector('svg')).not.toBeNull()
    expect(pill.className).toContain('rounded-sm')
    expect(pill.className).not.toContain('text-[10px]')
    expect(pill.className).not.toContain('bg-blue-')
  })

  it('renders StatusDot without glow shadows', () => {
    const container = render(<StatusDot status="in_progress" glow />)
    const dot = container.firstElementChild as HTMLElement
    expect(dot.className).toContain('bg-(--color-info)')
    expect(dot.className).not.toContain('shadow-')
  })

  it('renders PriorityChip as P0-P4 tabular text with accessible label', () => {
    const container = render(
      <>
        {[0, 1, 2, 3, 4].map((p) => (
          <PriorityChip key={p} value={p} />
        ))}
      </>,
    )
    const chips = Array.from(container.querySelectorAll('span'))
    expect(chips.map((el) => el.textContent)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4'])
    expect(chips[0].getAttribute('aria-label')).toBe('Priority 0, critical')
    expect(chips[0].className).toContain('text-(--color-danger-fg)')
    expect(chips[0].className).toContain('tabular-nums')
    expect(chips[1].getAttribute('aria-label')).toBe('Priority 1, high')
  })

  it('renders Badge variants with semantic token classes and 4px radius', () => {
    const variants: BadgeVariant[] = ['default', 'success', 'warning', 'danger', 'info', 'muted']
    const container = render(
      <>
        {variants.map((variant) => (
          <Badge key={variant} variant={variant}>
            {variant}
          </Badge>
        ))}
      </>,
    )
    const badges = Array.from(container.querySelectorAll('span'))
    expect(badges).toHaveLength(variants.length)
    for (const badge of badges) {
      expect(badge.className).toContain('rounded-sm')
      expect(badge.className).not.toMatch(/(?:bg|text|border)-(?:green|amber|red|blue|neutral)-\d+/)
    }
  })
})
