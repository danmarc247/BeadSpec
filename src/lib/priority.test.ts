import { describe, expect, it } from 'vitest'
import { appSources } from '../test/sources'
import { PRIORITIES, priorityLabel, priorityName } from './priority'

describe('priority table', () => {
  it('follows the Beads scale, 0 most urgent', () => {
    expect(PRIORITIES.map(p => priorityLabel(p.value))).toEqual([
      'P0 Critical', 'P1 High', 'P2 Medium', 'P3 Low', 'P4 Backlog',
    ])
  })

  it('names values outside the scale instead of guessing', () => {
    expect(priorityName(9)).toBe('P9')
    expect(priorityLabel(9)).toBe('P9')
  })

  it('is the only place that names priorities', () => {
    const offenders = appSources()
      .filter(file => file.path !== 'lib/priority.ts')
      .filter(file => /P[0-4] (Critical|High|Medium|Low|Backlog)|[0-4]: ['"](Critical|High)/.test(file.text))
      .map(file => file.path)
    expect(offenders).toEqual([])
  })
})
