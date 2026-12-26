import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findFiles } from './release-files.mjs'

const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const auditWorkflow = readFileSync(new URL('../.github/workflows/security-audit.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
/** The text of each job, by its id. */
const jobsOf = text => Object.fromEntries(text.slice(text.indexOf('\njobs:\n') + 7).split(/^ {2}(?=[\w-]+:$)/m).slice(1)
  .map(job => [job.slice(0, job.indexOf(':')), job]))
const jobs = jobsOf(workflow)
const auditJobs = jobsOf(auditWorkflow)
const actionsOf = text => [...text.matchAll(/uses:\s*(.+)/g)].map(match => match[1])
const permissionsOf = job => /permissions:\n((?: {6}.+\n)+)/.exec(job)?.[1].trim().split('\n').map(line => line.trim()).join(', ')

// A tag or branch of an action can be moved to other code. A commit cannot.
it('uses only actions that are pinned to a commit', () => {
  for (const text of [workflow, auditWorkflow]) {
    const actions = actionsOf(text)
    expect(actions.length).toBeGreaterThan(0)
    // A local reusable workflow always runs from the caller's commit.
    expect(actions.filter(action => action !== './.github/workflows/security-audit.yml' && !/^[\w./-]+@[0-9a-f]{40} # \S+$/.test(action))).toEqual([])
  }
})

// The build runs code of every package. Whoever controls one could sign updates with the key.
it('gives the signing key only to a job that installs nothing', () => {
  const [outside] = workflow.split('\njobs:\n')
  expect(outside).not.toContain('secrets.')
  expect(Object.keys(jobs)).toEqual(['verify-checks', 'audit', 'draft', 'build', 'sign', 'upload'])
  expect(Object.keys(jobs).filter(name => jobs[name].includes('TAURI_SIGNING_PRIVATE_KEY'))).toEqual(['sign'])
  expect(actionsOf(jobs.sign).filter(action => !action.startsWith('actions/'))).toEqual([])
  expect(jobs.sign).not.toMatch(/\b(bun|npm|npx|bunx|cargo|pip|apt-get|curl|wget)\b/)
})

it('requires CI, Integration and fresh audits on the release revision before creating a draft', () => {
  expect(jobs['verify-checks']).toContain('ci.yml:CI')
  expect(jobs['verify-checks']).toContain('integration.yml:Integration')
  expect(jobs['verify-checks']).not.toContain('secrets.')
  expect(auditWorkflow).toMatch(/^  workflow_call:$/m)
  expect(actionsOf(jobs.audit)).toEqual(['./.github/workflows/security-audit.yml'])
  expect(jobs.audit + jobs.draft + auditWorkflow).not.toMatch(/^\s*(?:if|continue-on-error|secrets|ref):/m)
  expect(auditJobs['js-audit']).toContain('$(bun audit 2>&1)')
  expect(auditJobs['js-audit']).toContain('$(bun audit --cwd docs-site 2>&1)')
  expect(auditJobs['rust-audit']).toContain('$(cargo audit --file src-tauri/Cargo.lock 2>&1)')
  expect(auditWorkflow.match(/exit "\$status"/g)).toHaveLength(3)
  expect(jobs.draft).toMatch(/^\s+needs: \[verify-checks, audit\]$/m)
  expect(jobs.build).toMatch(/^\s+needs: draft$/m)
})

it('lets only the jobs without foreign code change the release', () => {
  const rights = Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, permissionsOf(job)]))
  expect(rights).toEqual({
    'verify-checks': 'actions: read, checks: read',
    audit: 'contents: read',
    draft: 'contents: write',
    build: 'contents: read',
    sign: 'contents: read',
    upload: 'contents: write',
  })
  expect(workflow).toMatch(/^permissions: \{\}$/m)
  expect(jobs.build).not.toContain('secrets.')
  const checkouts = workflow.match(/actions\/checkout@/g).length
  expect(workflow.match(/persist-credentials: false/g)).toHaveLength(checkouts)
})

it('runs security-audit with read-only permissions on schedule and lockfile PRs', () => {
  expect(auditWorkflow).toMatch(/^permissions: \{\}$/m)
  expect(auditWorkflow).toContain('schedule:')
  expect(auditWorkflow).toContain('bun.lock')
  expect(auditWorkflow).toContain('src-tauri/Cargo.lock')
  const rights = Object.fromEntries(Object.entries(auditJobs).map(([name, job]) => [name, permissionsOf(job)]))
  expect(rights).toEqual({ 'js-audit': 'contents: read', 'rust-audit': 'contents: read' })
  const checkouts = auditWorkflow.match(/actions\/checkout@/g).length
  expect(auditWorkflow.match(/persist-credentials: false/g)).toHaveLength(checkouts)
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
