// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type as typeText } from '../../../test/renderApp'
import { StoreControls } from '../StoreControls'

afterEach(cleanupApps)
const project = '/home/boats'
async function choose(label: string, value: string) {
  const field = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
  await act(async () => {
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
}

it('reads the selected store and drops its detail on switching stores', async () => {
  const calls = mockCommands({
    inspect_open_spec: ({ report }) => JSON.stringify(report === 'store list'
      ? { stores: [{ id: 'alpha', root: '/alpha' }, { id: 'beta', root: '/beta' }] }
      : report === 'store:alpha:spec' ? { specs: [{ id: 'zip' }] }
        : report === 'store:alpha:spec:zip' ? { purpose: 'Archive a folder' } : { changes: [] }),
  })
  await renderApp(<StoreControls project={project} onBusy={() => {}} />)
  await settle()
  await choose('Registration', 'alpha')
  await choose('Store content', 'spec')
  await click(button('zip'))
  await settle()
  expect(document.body.textContent).toContain('Archive a folder')
  await choose('Registration', 'beta')
  expect(document.body.textContent).not.toContain('Archive a folder')
  expect(calls.some(call => call.command === 'manage_open_spec')).toBe(false)
})

it('requires a new review after removing a folder from a workset', async () => {
  const calls = mockCommands({
    inspect_open_spec: () => '{}',
    pick_folder: () => '/home/extra',
    manage_open_spec: () => JSON.stringify({ token: 't', command: 'openspec workset create' }),
  })
  await renderApp(<StoreControls project={project} onBusy={() => {}} />)
  await choose('Store action', 'workset')
  await typeText(document.querySelector('input')!, 'fleet')
  await click(button('Choose folder…'))
  await click(button('Review action'))
  expect(button('Confirm · Group local folders')).toBeTruthy()
  await click(button('Remove /home/extra'))
  expect(button('Review action').hasAttribute('disabled')).toBe(true)
  expect(calls.filter(call => call.command === 'manage_open_spec').map(call => call.args?.operation)).toEqual(['preview-external-workset'])
})

it('confirms the saved group and the editor before opening', async () => {
  const calls = mockCommands({
    inspect_open_spec: () => '{"worksets":[{"name":"fleet"}]}',
    manage_open_spec: () => JSON.stringify({ token: 't', command: 'openspec workset open' }),
  })
  await renderApp(<StoreControls project={project} onBusy={() => {}} />)
  await choose('Store action', 'open')
  await choose('Registration', 'fleet')
  await choose('Editor', 'cursor')
  await click(button('Review action'))
  await click(button('Confirm · Open a workset'))
  expect(calls.filter(call => call.command === 'manage_open_spec').map(call => call.args)).toEqual([
    { projectPath: project, operation: 'preview-external-open', value: '{"name":"fleet","folders":[],"editor":"cursor"}' },
    { projectPath: project, operation: 'external-open', value: '{"name":"fleet","folders":[],"editor":"cursor"}#t' },
  ])
})
