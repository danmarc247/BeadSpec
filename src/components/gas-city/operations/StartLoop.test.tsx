// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type as typeText } from '../../../test/renderApp'
import { StartLoop } from './StartLoop'

afterEach(cleanupApps)

it('loads formulas on demand, checks required inputs and sends only after confirmation', async () => {
  const calls = mockCommands({
    list_city_formulas: () => ({ formulas: [{ name: 'review', variables: [
      { name: 'task', default_value: null, required: true, choices: [] },
    ] }] }),
    start_city_loop: () => null,
  })
  const { host } = await renderApp(<StartLoop path="/city" agent="alpha/dev" rig="alpha" />)
  expect(calls.some(c => c.command === 'list_city_formulas')).toBe(false)
  await click(button('Start a loop…'))
  await settle()
  expect(calls.find(c => c.command === 'list_city_formulas')?.args).toEqual({ cityPath: '/city', rig: 'alpha' })
  await click(button('Cancel'))
  expect(calls.some(c => c.command === 'start_city_loop')).toBe(false)
  await click(button('Start a loop…'))
  const select = host.querySelector('select')!
  await act(async () => {
    select.value = 'review'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(button('Confirm start loop').hasAttribute('disabled')).toBe(true)
  await typeText(host.querySelector('input')!, 'Check the archive')
  await click(button('Confirm start loop'))
  expect(calls.filter(c => c.command === 'start_city_loop').map(c => c.args)).toEqual([{
    cityPath: '/city', options: null, agent: 'alpha/dev', rig: 'alpha', formula: { name: 'review', vars: { task: 'Check the archive' } },
  }])
})
