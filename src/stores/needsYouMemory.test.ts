import { beforeEach, describe, expect, it } from 'vitest'
import { fromMentioned, type NeedItem } from '../lib/needs-you/items'
import { isHidden, isNew, useNeedsYouMemory } from './needsYouMemory'

const item = (id: string, stamp = ''): NeedItem => ({ ...fromMentioned([{ issue_id: id, title: id, status: 'open' }])[0], stamp })
const memory = () => useNeedsYouMemory.getState().projects['/p']
const { markSeen, hide, unhide, prune } = useNeedsYouMemory.getState()

beforeEach(() => useNeedsYouMemory.setState({ projects: {} }))

describe('needs-you memory', () => {
  it('marks nothing as new on the first look, and afterwards only what came later', () => {
    expect(isNew(memory(), item('a'))).toBe(false)
    markSeen('/p', [item('a')])
    expect(isNew(memory(), item('a'))).toBe(false)
    expect(isNew(memory(), item('b'))).toBe(true)
    expect(isNew(memory(), item('a', 'second reply'))).toBe(true)
  })

  it('hides an item until it changes, and shows it again on undo', () => {
    hide('/p', item('a', '1'))
    expect(isHidden(memory(), item('a', '1'))).toBe(true)
    expect(isHidden(memory(), item('a', '2'))).toBe(false)
    unhide('/p', 'mentioned:a')
    expect(isHidden(memory(), item('a', '1'))).toBe(false)
  })

  it('forgets what is gone, so that it is new when it comes back', () => {
    markSeen('/p', [item('a'), item('b')])
    hide('/p', item('b'))
    prune('/p', [item('a')])
    expect(memory()).toEqual({ seen: { 'mentioned:a': '' }, hidden: {} })
    expect(isNew(memory(), item('b'))).toBe(true)
  })

  it('keeps projects apart', () => {
    markSeen('/other', [item('a')])
    expect(memory()).toBeUndefined()
  })
})
