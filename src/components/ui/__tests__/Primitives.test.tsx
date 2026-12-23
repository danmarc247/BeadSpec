import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'
import { createRoot, type Root } from 'react-dom/client'
import { Kbd } from '../Kbd'
import { Chip } from '../Chip'
import { Field, TextInput } from '../Field'
import { Skeleton, TaskRowSkeleton } from '../Skeleton'
import { EmptyState } from '../EmptyState'
import { ErrorState } from '../ErrorState'
import { Icon } from '../Icon'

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
  globalThis.KeyboardEvent = dom.window.KeyboardEvent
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

describe('design system UI primitives', () => {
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

  it('renders Kbd with 2xs type, strong border, and 4px radius', () => {
    const container = render(<Kbd>K</Kbd>)
    const kbd = container.querySelector('kbd')
    expect(kbd?.textContent).toBe('K')
    expect(kbd?.className).toContain('text-2xs')
    expect(kbd?.className).toContain('rounded-sm')
    expect(kbd?.className).toContain('border-(--color-border-strong)')
  })

  it('renders neutral label Chip splitting on the first colon while keeping the colon', () => {
    const container = render(<Chip label="area:api:v2" />)
    expect(container.textContent).toBe('area:api:v2')
    const spans = container.querySelectorAll('span > span')
    expect(spans[0]?.textContent).toBe('area:')
    expect(spans[0]?.className).toContain('text-(--color-fg-subtle)')
    expect(spans[1]?.textContent).toBe('api:v2')
    expect(spans[1]?.className).toContain('text-(--color-fg-muted)')
  })

  it('renders removable filter Chip and invokes onRemove on click and Delete/Backspace', () => {
    const onRemove = vi.fn()
    const container = render(<Chip name="Status" label="In progress" onRemove={onRemove} />)
    expect(container.textContent).toContain('Status')
    expect(container.textContent).toContain('In progress')

    const removeBtn = container.querySelector('button[aria-label]') as HTMLButtonElement
    expect(removeBtn).not.toBeNull()
    act(() => {
      removeBtn.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    })
    expect(onRemove).toHaveBeenCalledTimes(1)

    act(() => {
      removeBtn.click()
    })
    expect(onRemove).toHaveBeenCalledTimes(2)
  })

  it('renders Field and TextInput with accessible error state and helper text', () => {
    const container = render(
      <Field id="issue-title" label="Title" helper="Short summary" error="Title is required">
        <TextInput id="issue-title" invalid aria-describedby="issue-title-error" placeholder="Enter title" />
      </Field>,
    )
    const label = container.querySelector('label')
    expect(label?.getAttribute('for')).toBe('issue-title')
    expect(label?.textContent).toBe('Title')

    const input = container.querySelector('input')
    expect(input?.getAttribute('aria-invalid')).toBe('true')
    expect(input?.className).toContain('border-(--color-danger)')
    expect(input?.className).toContain('placeholder:text-(--color-fg-subtle)')

    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain('Title is required')
    expect(alert?.className).toContain('text-(--color-danger-fg)')
  })

  it('renders Skeleton as static blocks without animate-pulse', () => {
    const container = render(
      <>
        <Skeleton className="h-4 w-24" />
        <TaskRowSkeleton />
      </>,
    )
    expect(container.innerHTML).not.toContain('animate-pulse')
    expect(container.innerHTML).toContain('bg-(--color-surface-hi)')
  })

  it('renders EmptyState left-aligned without a decorative bordered icon circle', () => {
    const container = render(
      <EmptyState
        icon={<Icon name="Inbox" size="lg" />}
        title="No issues yet."
        description="Create an issue to start tracking work."
      />,
    )
    const rootEl = container.firstElementChild as HTMLElement
    expect(rootEl.className).not.toContain('text-center')
    expect(container.innerHTML).not.toContain('rounded-full border')
    expect(container.textContent).toContain('No issues yet.')
  })

  it('renders ErrorState left-aligned with role=alert, danger glyph, retry, and optional technical details', () => {
    const retry = vi.fn()
    const container = render(
      <ErrorState
        title="Could not load issues"
        description="Check that the Beads server is running."
        details="ECONNREFUSED 127.0.0.1:4390"
        retry={retry}
      />,
    )
    const alert = container.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(container.innerHTML).not.toContain('bg-red-')
    expect(container.innerHTML).not.toContain('text-red-')
    expect(container.textContent).toContain('Could not load issues')
    expect(container.textContent).toContain('Technical details')
    expect(container.textContent).toContain('ECONNREFUSED 127.0.0.1:4390')

    const retryBtn = container.querySelector('button') as HTMLButtonElement
    act(() => {
      retryBtn.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
