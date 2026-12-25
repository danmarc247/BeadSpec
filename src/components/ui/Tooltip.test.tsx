// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { cleanUp, render } from '../../test/render'
import { Tooltip } from './Tooltip'
import { TooltipConfigContext } from './tooltipConfig'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(cleanUp)

function Wrapper({ delayMs = 0, children }: { delayMs?: number; children: React.ReactNode }) {
  return (
    <TooltipConfigContext.Provider value={{ enabled: true, delayMs }}>
      <TooltipPrimitive.Provider delayDuration={delayMs}>
        {children}
      </TooltipPrimitive.Provider>
    </TooltipConfigContext.Provider>
  )
}

describe('Lazy Tooltip', () => {
  it('mounts no Radix tooltip portal before interaction and preserves the trigger DOM node on focus', async () => {
    await render(
      <Wrapper>
        <Tooltip label="Refresh" shortcut="Ctrl+R" description="Reload issues">
          <button type="button">Reload</button>
        </Tooltip>
      </Wrapper>,
      { parts: false },
    )

    const button = document.querySelector('button')!
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    await act(async () => { button.focus() })

    // The exact same button node stays mounted and retains focus.
    expect(document.querySelector('button')).toBe(button)
    expect(document.activeElement).toBe(button)
    expect(document.body.textContent).toContain('Refresh')
    expect(document.body.textContent).toContain('Ctrl+R')
    expect(button.getAttribute('aria-describedby')).toBeTruthy()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(button.getAttribute('aria-describedby')).toBeNull()
  })
})
