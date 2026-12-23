import { expect, it } from 'vitest'
import { isolateStorage, memoryStorage } from './storage'

const KEY = 'beadspec:module-settings'
const pageOf = (localStorage: Storage, locked = false) =>
  Object.defineProperties({}, {
    localStorage: { value: localStorage, configurable: !locked },
    sessionStorage: { value: memoryStorage(), configurable: !locked },
  }) as Window

it('leaves the storage of the app alone', () => {
  const real = memoryStorage({ [KEY]: 'mine' })
  const page = pageOf(real)
  isolateStorage(page, { [KEY]: 'sample' })

  expect(page.localStorage.getItem(KEY)).toBe('sample')
  page.localStorage.setItem('other', '1')
  expect([page.localStorage.length, page.localStorage.key(1)]).toEqual([2, 'other'])
  page.localStorage.clear()

  expect([real.length, real.getItem(KEY)]).toEqual([1, 'mine'])
})

it('refuses to start on the real storage', () => {
  expect(() => isolateStorage(pageOf(memoryStorage(), true), {})).toThrow()
})
