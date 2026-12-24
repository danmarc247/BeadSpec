// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import '../test/renderApp' // makes localStorage work

beforeEach(() => { localStorage.clear() })

/** The store as after a restart. */
async function load() {
  vi.resetModules()
  return (await import('./specDrafts')).useSpecDrafts
}

it('keeps edits and comments over a restart, but not fields that were only opened', async () => {
  const drafts = await load()
  const { setDraft } = drafts.getState()
  setDraft('edit', { text: 'New text', base: 'Old text' })
  setDraft('comment', { text: 'Why two hours?' })
  setDraft('opened', { text: '' })
  setDraft('unchanged', { text: 'Old text', base: 'Old text\n' })

  expect((await load()).getState().drafts).toEqual({
    edit: { text: 'New text', base: 'Old text' },
    comment: { text: 'Why two hours?' },
  })
})

it('forgets a draft that was saved or discarded', async () => {
  const drafts = await load()
  drafts.getState().setDraft('comment', { text: 'Why two hours?' })
  drafts.getState().removeDraft('comment')
  expect((await load()).getState().drafts).toEqual({})
})
