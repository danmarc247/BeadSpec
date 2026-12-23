import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { createRoot, type Root } from 'react-dom/client'
import { Button, type ButtonSize, type ButtonVariant } from '../Button'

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
  globalThis.MouseEvent = dom.window.MouseEvent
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

describe('Button', () => {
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

  it('renders each variant with design tokens and no raw palette classes', () => {
    const variants: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger', 'link']

    const container = render(
      <>
        {variants.map((variant) => (
          <Button key={variant} variant={variant}>
            {variant}
          </Button>
        ))}
      </>,
    )

    const buttons = Array.from(container.querySelectorAll('button'))
    expect(buttons).toHaveLength(variants.length)
    expect(buttons[0].getAttribute('data-variant')).toBe('primary')
    expect(buttons[0].className).toContain('bg-(--color-accent)')
    expect(buttons[0].className).toContain('hover:bg-(--color-accent-hover)')
    // Dialogs and menus set these two, so that the button shows on every plane.
    expect(buttons[1].className).toContain('bg-(--fill)')
    expect(buttons[1].className).toContain('hover:bg-(--fill-hover)')
    expect(buttons[3].className).toContain('bg-(--color-danger-solid)')
    expect(buttons[3].className).toContain('text-(--color-danger-solid-fg)')
    expect(buttons[4].className).toContain('text-(--color-accent-text)')
    for (const btn of buttons) {
      expect(btn.className).not.toContain('hover:bg-blue-')
      expect(btn.className).not.toContain('hover:bg-red-')
      expect(btn.className).not.toContain('text-white')
      expect(btn.className).not.toContain('focus-visible:outline-none')
    }
  })

  it('supports xs, sm, md, and lg sizes', () => {
    const sizes: ButtonSize[] = ['xs', 'sm', 'md', 'lg']
    const container = render(
      <>
        {sizes.map((size) => (
          <Button key={size} size={size}>
            {size}
          </Button>
        ))}
      </>,
    )
    const buttons = Array.from(container.querySelectorAll('button'))
    expect(buttons).toHaveLength(4)
    expect(buttons[0].className).toContain('h-6')
    expect(buttons[1].className).toContain('h-6')
    expect(buttons[2].className).toContain('h-(--control-h)')
    expect(buttons[3].className).toContain('calc(var(--control-h)+0.25rem)')
  })

  it('renders loading state as disabled with a spinner', () => {
    const container = render(<Button loading>Save</Button>)
    const button = container.querySelector('button')

    expect(button?.disabled).toBe(true)
    expect(button?.getAttribute('aria-busy')).toBe('true')
    expect(button?.querySelector('svg')).not.toBeNull()
  })

  it('renders disabled state using fg-faint token instead of opacity', () => {
    const container = render(<Button disabled>Delete</Button>)
    const button = container.querySelector('button')

    expect(button?.disabled).toBe(true)
    expect(button?.className).toContain('disabled:text-(--color-fg-faint)')
    expect(button?.className).toContain('disabled:pointer-events-none')
    expect(button?.className).not.toContain('opacity-50')
  })

  it('supports toggle selection styling via aria-pressed', () => {
    const container = render(
      <Button variant="secondary" aria-pressed="true">
        Filter
      </Button>,
    )
    const button = container.querySelector('button')
    expect(button?.getAttribute('aria-pressed')).toBe('true')
    expect(button?.className).toContain('aria-pressed:bg-(--color-accent-subtle)')
  })
})
