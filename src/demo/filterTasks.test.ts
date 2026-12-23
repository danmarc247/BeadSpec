import { describe, expect, it } from 'vitest'
import fixture from '../../test-data/list-tasks-cases.json'
import type { TaskFilters } from '../bindings'
import { filterTasks } from './filterTasks'

interface Case {
  name: string
  filters?: TaskFilters
  statusFilter?: string[]
  labelFilter?: string[]
  sortCol?: string
  sortDir?: string
  expected: string[]
}

// read_cases_test.rs runs the same cases against the real backend code.
describe('filterTasks follows the cases shared with the Rust backend', () => {
  const cases: Case[] = fixture.cases
  it.each(cases)('$name', ({ filters, statusFilter, labelFilter, sortCol, sortDir, expected }) => {
    const tasks = filterTasks(fixture.issues, filters, statusFilter, labelFilter, sortCol, sortDir)
    expect(tasks.map(task => task.id)).toEqual(expected)
  })
})
