import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestData, isolatedEnv, removeTestData } from './create.ts'
import { findProgram } from './tools.ts'

let folder: string
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'beadspec-create-test-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true }))

// These checks come before any change to the disk. scripts/test-data/integration.ts
// creates a real project.
describe.skipIf(!findProgram('bd'))('createTestData', () => {
  it.each([false, true])('refuses a folder with other files (force: %s)', force => {
    mkdirSync(join(folder, '.beads'))
    expect(() => createTestData({ folder, force })).toThrow(/did not create/)
    expect(readdirSync(folder)).toEqual(['.beads'])
  })

  it('refuses its own folder when something was added to it', () => {
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    writeFileSync(join(folder, 'my-notes.md'), 'keep')
    expect(() => createTestData({ folder, force: true })).toThrow(/did not create/)
    expect(readdirSync(folder)).toContain('my-notes.md')
  })

  it('replaces its own folder only with force', () => {
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    expect(() => createTestData({ folder })).toThrow(/--force/)
  })
})

describe('removeTestData', () => {
  it('refuses a folder without a marker', () => {
    writeFileSync(join(folder, 'file'), '')
    expect(() => removeTestData(folder)).toThrow(/not created by this script/)
    expect(readdirSync(folder)).toEqual(['file'])
  })
})

describe('isolatedEnv', () => {
  it('drops settings that point to other projects and keeps the rest', () => {
    const env = isolatedEnv('/test-home', {
      PATH: '/bin', BEADS_DIR: '/mine/.beads', BD_ACTOR: 'me', GIT_DIR: '/mine/.git', home: '/mine', LocalAppData: '/mine',
    })
    expect(env).toMatchObject({ PATH: '/bin', HOME: '/test-home', USERPROFILE: '/test-home' })
    expect(Object.values(env).filter(value => value?.startsWith('/mine') || value === 'me')).toEqual([])
  })
})
