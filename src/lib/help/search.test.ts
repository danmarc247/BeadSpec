import { describe, expect, it } from 'vitest'
import { topicForView } from './context'
import { searchHelp, type HelpHit } from './search'

const name = (hit: HelpHit) => hit.kind === 'topic' ? hit.topic.id : hit.kind === 'term' ? `term:${hit.term.id}` : `key:${hit.id}`
const find = (query: string, audience: 'manager' | 'developer' = 'developer') => searchHelp(query, audience).hits.map(name)

describe('help search', () => {
  it.each([
    ['blocked', 'beads.blocked'],
    ['what is a rig?', 'gas-city.rigs'],
    ['Send to Gas City', 'gas-city.sling'],
    ['Send reply', 'gas-city.mail'],
    ['--write-project', 'beadspec.web-companion'],
    ['How do I archive a change', 'openspec.archive'],
    ['commercial', 'gitnexus.licence'],
    ['EACCES', 'beadspec.install-denied'],
    ['--index-only', 'gitnexus.setup'],
    ['WSL', 'beadspec.projects'],
    ['bell', 'beadspec.notifications'],
    ['new version of BeadSpec+', 'beadspec.new-versions'],
    ['update all tools', 'beadspec.tools'],
    ['turn off notifications', 'beadspec.notifications'],
  ])('finds %s', (query, topic) => {
    expect(find(query).slice(0, 4)).toContain(topic)
  })

  it.each([
    ['cannot close blocked issue; blocked by open issues [harbor-9k2.2, harbor-9k2.3]', 'beads.close-refused'],
    ['bd CLI not found on PATH — install it to enable editing', 'beadspec.bd-missing'],
    ['GitNexus did not finish within 30 minutes.', 'gitnexus.failed'],
    ['Requirement must have at least one scenario', 'openspec.invalid'],
    ["npm error Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules/@fission-ai'", 'beadspec.install-denied'],
  ])('finds the fix for the pasted message “%s”', (message, topic) => {
    expect(find(message).slice(0, 3)).toContain(topic)
  })

  it('finds words and shortcuts too, and puts the exact name first', () => {
    expect(find('convoy').slice(0, 2)).toContain('term:convoy')
    expect(find('zoom')).toEqual(expect.arrayContaining(['key:zoomIn', 'key:zoomOut']))
    expect(find('epic')[0]).toBe('term:epic')
  })

  it('says when results are only close, and finds nothing for nonsense', () => {
    expect(searchHelp('ladybugdb unavailable at /some/unknown/place 0x44', 'developer').exact).toBe(false)
    expect(searchHelp('ladybugdb unavailable at /some/unknown/place 0x44', 'developer').hits.map(name)).toContain('gitnexus.unreadable')
    expect(searchHelp('blocked', 'developer').exact).toBe(true)
    expect(find('zxqv')).toEqual([])
    expect(find('   ')).toEqual([])
  })

  it('never shows code topics or commands to managers', () => {
    expect(find('gitnexus', 'manager')).toEqual([])
    expect(find('impact callers', 'manager')).toEqual([])
    expect(find('decision', 'manager')).toContain('beads.decision')
  })
})

describe('help for the current view', () => {
  it('follows tabs inside a view', () => {
    expect(topicForView('ready', {}, 'developer')).toBe('beads.ready')
    expect(topicForView('gascity', { gasCityTab: 'orders' }, 'manager')).toBe('gas-city.orders')
    expect(topicForView('gascity', { gasCityTab: 'gone' }, 'manager')).toBe('gas-city.what')
    expect(topicForView('changes', { openspec: { change: 'add-berth-reservations', section: 'requirements' } }, 'manager')).toBe('openspec.review')
    expect(topicForView('health', { healthTab: 'formulas' }, 'developer')).toBe('beads.formulas')
  })

  it('has something for a manager on a code view', () => {
    expect(topicForView('processes', {}, 'manager')).toBe('beadspec.what')
  })
})
