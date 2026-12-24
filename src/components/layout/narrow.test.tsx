// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, focus, press, renderApp, row, rowIds, settle, text } from '../../test/app'

// Every app of a test has its own stores.
const load = async () => ({
  ...await import('../../stores/workspace'), ...await import('../../stores/selection'), ...await import('../actions/uiState'),
})
let stores: Awaited<ReturnType<typeof load>>
const workspace = () => stores.useWorkspaceStore.getState()
const isAlone = () => stores.areTabsAlone(workspace())
const openId = () => stores.activeTabId(workspace())
const narrow = (isNarrow: boolean) => act(async () => workspace().setNarrow(isNarrow))
const open = (id: string) => act(async () => workspace().openPreview(id))
const isHidden = (element: Element) => element.closest('[inert]') !== null
const back = () => click(find('button', 'Back to the list'))

beforeEach(async () => {
  await renderApp()
  stores = await load()
  await narrow(true)
})
afterEach(async () => {
  await narrow(false)
  await closeApp()
})

describe('keys while a narrow window shows only the issue', () => {
  it('are about the open issue, not about the row that was highlighted before', async () => {
    const [first, second] = rowIds()
    await click(row(first))
    await open(second)
    expect(isAlone()).toBe(true)

    await press({ key: '.' })
    expect(document.querySelector('[role=menu]')?.getAttribute('aria-label')).toBe(`Actions for ${second}`)
    await press({ key: 'Escape' })
    await press({ key: 'x' })
    expect(stores.useSelection.getState()).toMatchObject({ ids: new Set() })
    await press({ key: 'Enter' })
    expect(openId()).toBe(second)
  })

  it('are about an open step of a workflow run whose row is closed', async () => {
    const step = 'harbor-mol-9rw'
    await open(step)
    expect(rowIds()).not.toContain(step)
    await press({ key: '.' })
    expect(document.querySelector('[role=menu]')?.getAttribute('aria-label')).toBe(`Actions for ${step}`)
    await press({ key: 'Escape' })
    await press({ key: 'Enter' })
    expect(openId()).toBe(step)
    // The keys go on from the run that holds the step.
    await press({ key: 'k' })
    expect(openId()).not.toBe(step)
    expect(rowIds()).toContain(openId())
  })

  it('are about it as well after a look at the list', async () => {
    const [first, second] = rowIds()
    await click(row(first))
    await act(async () => workspace().showList())
    expect(document.activeElement).toBe(row(first))
    await press({ key: 'ArrowDown' })
    // A pending focus restoration must not undo the first key after Back.
    await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
    expect(stores.useCurrentIssue.getState().id).toBe(second)
    expect(isAlone()).toBe(false)

    await press({ key: '1', ctrlKey: true })
    expect(isAlone()).toBe(true)
    expect(stores.useCurrentIssue.getState().id).toBe(first)
  })

  it('walk from the open issue to its neighbour', async () => {
    const [first, second, third] = rowIds()
    await click(row(first))
    await open(second)
    await press({ key: 'ArrowDown' })
    expect(openId()).toBe(third)
  })
})

it('does not close or split tabs that are out of sight', async () => {
  await click(row(rowIds()[0]))
  await back()
  const before = workspace().root
  await press({ key: 'w', ctrlKey: true })
  await press({ key: '\\', ctrlKey: true })
  expect(workspace().root).toEqual(before)
})

it('keeps the issue in sight in which the user works when the window gets narrow', async () => {
  await narrow(false)
  await click(row(rowIds()[0]))
  await click(find('nav button', 'Ready'))
  await settle(10)
  const comment = document.querySelector<HTMLTextAreaElement>('textarea')!
  await focus(comment)
  await narrow(true)
  expect(isHidden(comment)).toBe(false)
  expect(text()).toContain('Back to the list')
})
