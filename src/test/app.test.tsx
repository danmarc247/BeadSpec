// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { closeApp, press, renderApp, settle } from './app'

afterEach(closeApp)

it('keeps the delayed save of one app out of the next one', async () => {
  const first = await renderApp()
  await press({ key: 'j', code: 'KeyJ' })
  await press({ key: 'ArrowDown', code: 'ArrowDown' })
  expect(first.activeTab()).not.toBeNull()
  expect(first.stored.workspace).toBeUndefined()
  await closeApp()

  const second = await renderApp()
  await settle(50)
  expect(second.stored.workspace).toBeUndefined()
})
