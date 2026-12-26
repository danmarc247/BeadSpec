// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest'
import { browserStore } from './browserStore'

beforeEach(() => localStorage.clear())

it('keeps values for the next visit, each file by itself', async () => {
  const store = browserStore('app.json')
  await store.set('project', '/work/harbor')
  await store.set('zoom', 1)
  expect(await browserStore('app.json').get('project')).toBe('/work/harbor')
  expect(await browserStore('layout.json').get('project')).toBeUndefined()
  expect(await store.delete('project')).toBe(true)
  expect(await store.delete('project')).toBe(false)
  expect(await store.get('zoom')).toBe(1)
})

it('starts anew when the saved text is damaged', async () => {
  localStorage.setItem('beadspec:store:app.json', '{"half')
  const store = browserStore('app.json')
  expect(await store.get('project')).toBeUndefined()
  await store.set('project', 'a')
  expect(await store.get('project')).toBe('a')
})
