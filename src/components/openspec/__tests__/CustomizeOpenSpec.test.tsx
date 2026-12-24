// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, type as typeText } from '../../../test/renderApp'
import { CustomizeOpenSpec } from '../CustomizeOpenSpec'

afterEach(cleanupApps)
async function open() {
  const calls = mockCommands({
    customize_open_spec: ({ operation }) => {
      if (String(operation).startsWith('preview-')) return JSON.stringify({ token: 'checked', commands: ['openspec preset add'], detail: null })
      return 'Done'
    },
  })
  const { host } = await renderApp(<CustomizeOpenSpec project="/sample" onBusy={() => {}} />)
  return { host, requests: () => calls.filter(c => c.command === 'customize_open_spec').map(c => c.args) }
}

it('invalidates a review on edit and binds confirmation to the new preview', async () => {
  const { host, requests } = await open()
  const fields = host.querySelectorAll('input')
  await typeText(fields[0], 'https://example.org/presets')
  await typeText(fields[1], 'docs')
  await click(button('Review customization'))
  expect(button('Confirm customization')).toBeTruthy()
  await typeText(fields[1], 'plans')
  await click(button('Review customization'))
  await click(button('Confirm customization'))
  expect(requests().map(c => c?.operation)).toEqual(['preview-preset', 'preview-preset', 'preset'])
  expect(JSON.parse(String(requests()[2]?.value))).toMatchObject({ source: 'https://example.org/presets', name: 'plans', token: 'checked' })
})
