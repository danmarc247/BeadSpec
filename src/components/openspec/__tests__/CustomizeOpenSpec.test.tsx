// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, type as typeText } from '../../../test/renderApp'
import { CustomizeOpenSpec } from '../CustomizeOpenSpec'

afterEach(cleanupApps)
async function open() {
  const calls = mockCommands({
    customize_open_spec: ({ operation }) => {
      if (String(operation).startsWith('read-')) return JSON.stringify({ text: 'Original', original: 'fingerprint' })
      if (String(operation).startsWith('preview-')) return JSON.stringify({ token: 'checked', commands: ['openspec config set workflows'], detail: null })
      return 'Done'
    },
  })
  const { host } = await renderApp(<CustomizeOpenSpec project="/sample" onBusy={() => {}} />)
  return { host, requests: () => calls.filter(c => c.command === 'customize_open_spec').map(c => c.args) }
}

it('invalidates reviewed global workflows on edit and binds confirmation to the new preview', async () => {
  const { host, requests } = await open()
  const checkboxes = host.querySelectorAll('input[type=checkbox]')
  expect(checkboxes).toHaveLength(12)
  await click(checkboxes[0] as HTMLElement)
  await click(button('Review customization'))
  expect(button('Confirm customization')).toBeTruthy()
  await click(checkboxes[1] as HTMLElement)
  await click(button('Review customization'))
  await click(button('Confirm customization'))
  expect(requests().map(c => c?.operation)).toEqual(['preview-profile', 'preview-profile', 'profile'])
  expect(JSON.parse(String(requests()[2]?.value))).toMatchObject({ workflows: ['propose', 'explore'], token: 'checked' })
})

it('preserves the original template fingerprint through edits and confirmation', async () => {
  const { host, requests } = await open()
  const select = host.querySelector('select')!
  await act(async () => {
    select.value = 'template'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const fields = host.querySelectorAll('input')
  await typeText(fields[0], 'alpha')
  await typeText(fields[1], 'proposal')
  await click(button('Load file'))
  await typeText(host.querySelector('textarea')!, 'New Markdown')
  await click(button('Review customization'))
  await click(button('Confirm customization'))
  expect(requests().map(c => c?.operation)).toEqual(['read-template', 'preview-template', 'template'])
  expect(JSON.parse(String(requests()[2]?.value))).toMatchObject({ original: 'fingerprint', text: 'New Markdown', token: 'checked' })
})

it.each(['configuration', 'document'])('loads the selected %s file before editing', async action => {
  const { host, requests } = await open()
  const select = host.querySelector('select')!
  await act(async () => {
    select.value = action
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  if (action === 'document') {
    const fields = host.querySelectorAll('input')
    await typeText(fields[0], 'alpha')
    await typeText(fields[1], 'tasks.md')
  }
  await click(button('Load file'))
  expect(requests()[0]?.operation).toBe('read-' + action)
  expect(host.querySelector('textarea')?.value).toBe('Original')
})
