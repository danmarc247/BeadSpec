import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findFiles } from './release-files.mjs'

const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
/** The text of each job, by its id. */
const jobs = Object.fromEntries(workflow.slice(workflow.indexOf('\njobs:\n') + 7).split(/^ {2}(?=[\w-]+:$)/m).slice(1)
  .map(job => [job.slice(0, job.indexOf(':')), job]))
const actionsOf = text => [...text.matchAll(/uses:\s*(.+)/g)].map(match => match[1])

// A tag or branch of an action can be moved to other code. A commit cannot.
it('uses only actions that are pinned to a commit', () => {
  const actions = actionsOf(workflow)
  expect(actions.length).toBeGreaterThan(0)
  expect(actions.filter(action => !/^[\w./-]+@[0-9a-f]{40} # \S+$/.test(action))).toEqual([])
})

// The build runs code of every package. Whoever controls one could sign updates with the key.
it('gives the signing key only to a job that installs nothing', () => {
  const [outside] = workflow.split('\njobs:\n')
  expect(outside).not.toContain('secrets.')
  expect(Object.keys(jobs)).toEqual(['draft', 'build', 'sign', 'upload'])
  expect(Object.keys(jobs).filter(name => jobs[name].includes('TAURI_SIGNING_PRIVATE_KEY'))).toEqual(['sign'])
  expect(actionsOf(jobs.sign).filter(action => !action.startsWith('actions/'))).toEqual([])
  expect(jobs.sign).not.toMatch(/\b(bun|npm|npx|bunx|cargo|pip|apt-get|curl|wget)\b/)
})

it('lets only the jobs without foreign code change the release', () => {
  const rights = Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, /permissions:\n((?: {6}.+\n)+)/.exec(job)?.[1].trim()]))
  expect(rights).toEqual({ draft: 'contents: write', build: 'contents: read', sign: 'contents: read', upload: 'contents: write' })
  expect(workflow).toMatch(/^permissions: \{\}$/m)
  expect(jobs.build).not.toContain('secrets.')
  const checkouts = workflow.match(/actions\/checkout@/g).length
  expect(workflow.match(/persist-credentials: false/g)).toHaveLength(checkouts)
})

// Other workflows can write to a shared cache.
it('builds without a shared cache', () => {
  expect(workflow).not.toMatch(/rust-cache|actions\/cache/)
})

describe('the files of a system', () => {
  it('are found by version, and a missing one stops the release', () => {
    const bundles = mkdtempSync(join(tmpdir(), 'beadspec-bundles-'))
    try {
      for (const [folder, name] of [
        ['nsis', 'BeadSpec_1.2.3_x64-setup.exe'], ['nsis', 'BeadSpec_1.2.2_x64-setup.exe'], ['msi', 'BeadSpec_1.2.3_x64_en-US.msi'],
      ]) {
        mkdirSync(join(bundles, folder), { recursive: true })
        writeFileSync(join(bundles, folder, name), '')
      }
      expect(findFiles(bundles, 'windows', '1.2.3')).toEqual([join('msi', 'BeadSpec_1.2.3_x64_en-US.msi'), join('nsis', 'BeadSpec_1.2.3_x64-setup.exe')])
      expect(() => findFiles(bundles, 'windows', '1.2.4')).toThrow('1.2.4')
      expect(() => findFiles(bundles, 'other', '1.2.3')).toThrow('Unknown system')
    } finally {
      rmSync(bundles, { recursive: true, force: true })
    }
  })
})
