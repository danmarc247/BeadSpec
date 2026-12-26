// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useToastStore } from '../../../stores/toasts'
import { cleanUp, click, find, mockBackend, render, wait } from '../../../test/render'
import { DiagnosticsSection } from './DiagnosticsSection'

let clipboardText = ''
let clipboardShouldFail = false

beforeEach(() => {
  clipboardText = ''
  clipboardShouldFail = false
  useToastStore.setState({ toasts: [] })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: vi.fn(async (text: string) => {
        if (clipboardShouldFail) throw new Error('clipboard denied')
        clipboardText = text
      }),
    },
  })
})

afterEach(cleanUp)

it('copies a formatted sanitized diagnostics report to the clipboard', async () => {
  mockBackend({
    handlers: {
      get_diagnostics_report: () => ({
        app_version: '0.5.0',
        os: 'linux',
        arch: 'x86_64',
        log_lines: ['2026-12-25T05:00:00Z [WARN] OpenSpec task sync (~/repo): changed while syncing'],
      }),
    },
  })
  await render(<DiagnosticsSection />)
  await click(find('button', 'Copy report'))
  await wait()

  expect(clipboardText).toContain('BeadSpec+ 0.5.0 (linux/x86_64)')
  expect(clipboardText).toContain('2026-12-25T05:00:00Z [WARN] OpenSpec task sync (~/repo): changed while syncing')
  expect(useToastStore.getState().toasts.map(t => t.message)).toContain('Diagnostics report copied')
})

it('shows the report text inline if clipboard access fails', async () => {
  clipboardShouldFail = true
  mockBackend({
    handlers: {
      get_diagnostics_report: () => ({
        app_version: '0.5.0',
        os: 'macos',
        arch: 'aarch64',
        log_lines: [],
      }),
    },
  })
  await render(<DiagnosticsSection />)
  await click(find('button', 'Copy report'))
  await wait()

  const pre = document.querySelector('pre')
  expect(pre?.textContent).toContain('BeadSpec+ 0.5.0 (macos/aarch64)')
  expect(pre?.textContent).toContain('No recent log entries.')
})

it('calls open_log_folder and reports errors cleanly', async () => {
  let opened = 0
  mockBackend({
    handlers: {
      open_log_folder: () => {
        opened += 1
        if (opened === 2) throw 'Cannot open log folder'
        return null
      },
    },
  })
  await render(<DiagnosticsSection />)
  await click(find('button', 'Open log folder'))
  await wait()
  expect(opened).toBe(1)

  await click(find('button', 'Open log folder'))
  await wait()
  expect(opened).toBe(2)
  expect(useToastStore.getState().toasts.map(t => t.message)).toContain('Cannot open log folder')
})
