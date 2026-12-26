// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupApps, renderApp } from '../../../test/renderApp'
import { Tooltip } from '../Tooltip'
import { TooltipConfigContext } from '../tooltipConfig'

afterEach(cleanupApps)

describe('Tooltip', () => {
  it('does not mount tooltip popup when tooltips are disabled', async () => {
    await renderApp(
      <TooltipConfigContext.Provider value={{ enabled: false, delayMs: 0 }}>
        <Tooltip label="Refresh issues" shortcut="R">
          <button type="button">Refresh</button>
        </Tooltip>
      </TooltipConfigContext.Provider>,
    )

    const trigger = document.querySelector<HTMLButtonElement>('button')!
    expect(trigger).not.toBeNull()
    await act(async () => {
      trigger.focus()
    })

    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    expect(trigger.getAttribute('aria-describedby')).toBeNull()
  })

  it('opens on keyboard focus with label, shortcut, and description when enabled', async () => {
    await renderApp(
      <TooltipConfigContext.Provider value={{ enabled: true, delayMs: 0 }}>
        <Tooltip label="Refresh issues" shortcut="R" description="Reload from Beads">
          <button type="button">Refresh</button>
        </Tooltip>
      </TooltipConfigContext.Provider>,
    )

    const trigger = document.querySelector<HTMLButtonElement>('button')!
    await act(async () => {
      trigger.focus()
    })

    const tooltip = document.querySelector('[role="tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip!.textContent).toContain('Refresh issues')
    expect(tooltip!.textContent).toContain('R')
    expect(tooltip!.textContent).toContain('Reload from Beads')
    expect(trigger.getAttribute('aria-describedby')).toBeTruthy()
  })
})
