import { describe, expect, it } from 'vitest'
import { ISSUE_TABS, HEALTH_TABS, VIEW_IDS, afterHiding, isTabKey, isLastOf, readHidden, shownTabs, tabKey } from './tabs'

describe('names of tabs', () => {
  it('knows the tabs of all three places', () => {
    for (const id of VIEW_IDS) expect(isTabKey(tabKey('view', id))).toBe(true)
    for (const { id } of HEALTH_TABS) expect(isTabKey(tabKey('health', id))).toBe(true)
    for (const { id } of ISSUE_TABS) expect(isTabKey(tabKey('issue', id)), id).toBe(id !== 'details')
  })

  it('drops what it does not know from saved settings, and everything that would hide the main content', () => {
    expect(readHidden(['view.focus', 'view.focus', 'issue.impact', 'issue.details', 'view.harbour', 7, null])).toEqual(['view.focus', 'issue.impact'])
    expect(readHidden(undefined)).toEqual([])
    expect(readHidden('view.focus')).toEqual([])
    // At least one tab of Health stays, whatever was saved.
    expect(readHidden(HEALTH_TABS.map(({ id }) => tabKey('health', id)))).toEqual(HEALTH_TABS.slice(1).map(({ id }) => tabKey('health', id)))
  })
})

describe('the rules', () => {
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

  it('opens the next tab in place of a hidden one, and the one before at the end', () => {
    expect(afterHiding(tabs, 'a')).toBe('b')
    expect(afterHiding(tabs, 'b')).toBe('c')
    expect(afterHiding(tabs, 'c')).toBe('b')
    expect(afterHiding([{ id: 'a' }], 'a')).toBeNull()
  })

  it('keeps the last tab', () => {
    expect(isLastOf(tabs, ['a'])).toBe(false)
    expect(isLastOf(tabs, ['a', 'b', 'c'])).toBe(true)
    expect(isLastOf([{ id: 'a' }], ['a'])).toBe(true)
    expect(isLastOf([{ id: 'a' }], ['b'])).toBe(false)
  })

  it('lists a hidden tab only while it is open', () => {
    const hidden = readHidden(['issue.activity'])
    expect(shownTabs('issue', ISSUE_TABS, hidden, 'details').map(tab => tab.id)).toEqual(['details', 'dependencies', 'code', 'impact'])
    expect(shownTabs('issue', ISSUE_TABS, hidden, 'activity').map(tab => tab.id)).toEqual(['details', 'dependencies', 'activity', 'code', 'impact'])
  })
})
