// @vitest-environment jsdom
import { emit } from '@tauri-apps/api/event'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { GitnexusError, GitnexusStatus } from '../../../bindings'
import { buildDemoToolsReport } from '../../../demo/tools'
import { GitnexusBadge } from '../GitnexusBadge'
import { GitnexusGate, GitnexusProblem, StaleIndexBanner } from '../GitnexusSetup'
import { PROJECT, button, cleanup, click, gitnexusError, gitnexusStatus, queryButton, renderApp, settle } from './harness'

afterEach(cleanup)

const gate = <GitnexusGate project={PROJECT}>{() => <p>flows are here</p>}</GitnexusGate>

function renderGate(status: Partial<GitnexusStatus>, tool: 'off' | 'outdated' | 'fresh' = status.state === 'not_installed' ? 'off' : 'fresh') {
  return renderApp(gate, {
    inspect_tools: () => ({ ...buildDemoToolsReport(PROJECT, 'known', tool), read_only: false }),
    run_tool_action: () => { throw 'not run in this test' },
    get_gitnexus_status: () => gitnexusStatus(status),
    run_gitnexus_analyze: () => ({ project_path: PROJECT, stage: 'started', error: null }),
  })
}

describe('GitnexusGate', () => {
  it('installs with the tool manager, after showing what it costs and the exact command', async () => {
    const { argsOf, host } = await renderGate({ state: 'not_installed', repo_root: null, indexed_at: null })

    expect(host.textContent).toContain('Free for noncommercial use only')
    expect(button('Index this project').disabled).toBe(true)
    expect(host.textContent).not.toContain('flows are here')
    // The other tools belong to Settings.
    expect(host.querySelector('[data-testid=tool-row-bd]')).toBeNull()

    await click(button('Install GitNexus'))
    expect(host.textContent).toContain('1.9 GB')
    expect(host.textContent).toContain('npm install -g gitnexus@latest')
    expect(argsOf('run_tool_action')).toEqual([])
    await click(button('Run this command'))
    expect(argsOf('run_tool_action')).toEqual([
      { targetPath: PROJECT, confirmed: { tool_id: 'gitnexus', action: 'install', command: 'npm install -g gitnexus@latest', accepts_interruption: false } },
    ])
  })

  it('looks again on request, for an installation in a terminal', async () => {
    const { argsOf } = await renderGate({ state: 'not_installed' })
    const before = [argsOf('get_gitnexus_status').length, argsOf('inspect_tools').length]
    await click(button('Look again'))
    expect([argsOf('get_gitnexus_status').length, argsOf('inspect_tools').length]).toEqual(before.map(count => count + 1))
    // Looking contacts nobody.
    expect(argsOf('inspect_tools').every(args => args.check === 'known')).toBe(true)
  })

  it('offers to index an installed but unindexed project, and does nothing by itself', async () => {
    const { argsOf, host } = await renderGate({ state: 'not_indexed', indexed_at: null, worktree: true, files: 1234 })

    expect(host.textContent).not.toContain('npm install')
    expect(host.textContent).toContain('This is a git worktree')
    expect(host.textContent).toContain('This project has 1,234 files.')
    expect(argsOf('run_gitnexus_analyze')).toEqual([])
    await click(button('Index this project'))
    expect(argsOf('run_gitnexus_analyze')).toEqual([{ projectPath: PROJECT, rebuild: false }])
  })

  it('asks for an update when GitNexus is too old', async () => {
    const { host } = await renderGate({ state: 'not_indexed' }, 'outdated')
    expect(host.textContent).toContain('BeadSpec+ needs GitNexus 1.6.5 or newer')
    expect(button('Update GitNexus').disabled).toBe(false)
    expect(button('Index this project').disabled).toBe(true)
  })

  it('shows how long the index job has been running', async () => {
    const { host } = await renderGate({ state: 'not_indexed', analyzing: true, analyzing_seconds: 65 })
    expect(button('Indexing…').disabled).toBe(true)
    expect(host.textContent).toMatch(/Running for 1:0[5-7]/)
  })

  it.each<[GitnexusError['kind'], RegExp]>([
    ['other', /Indexing failed: message from GitNexus/],
    ['out_of_memory', /Close other programs.*\.gitnexusignore/],
    ['timeout', /30 minutes.*\.gitnexusignore/],
  ])('says what to do after a failure of kind %s', async (kind, advice) => {
    const { host } = await renderGate({ state: 'not_indexed', analyze_error: gitnexusError(kind) })
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(advice)
    expect(button('What to do when indexing fails')).toBeTruthy()
    expect(button('Index this project').disabled).toBe(false)
  })

  it('repairs an unreadable index with a rebuild', async () => {
    const { argsOf } = await renderGate({ state: 'unreadable' })

    await click(button('Rebuild index'))
    expect(argsOf('run_gitnexus_analyze')).toEqual([{ projectPath: PROJECT, rebuild: true }])
  })

  it('has nothing to set up for an SSH project', async () => {
    const { host } = await renderGate({ state: 'remote', repo_root: null })

    expect(host.textContent).toContain('Not available for SSH projects')
    expect(queryButton(/index/i)).toBeUndefined()
  })

  it.each(['fresh', 'stale'] as const)('shows its content for a %s index', async state => {
    const { host } = await renderGate({ state })
    expect(host.textContent).toContain('flows are here')
  })
})

describe('GitnexusProblem', () => {
  it.each<[GitnexusError['kind'], string]>([
    ['not_installed', 'Install GitNexus'],
    ['not_a_repository', 'GitNexus needs a git repository'],
    ['not_indexed', 'Index this project'],
    ['unreadable', 'The code index cannot be read'],
    ['remote', 'Not available for SSH projects'],
    ['not_found', 'Not in the index'],
    ['timeout', 'GitNexus took too long'],
    ['unsupported', 'Install GitNexus'],
    ['other', 'GitNexus reported an error'],
  ])('has its own message for %s', async (kind, title) => {
    const { host } = await renderApp(
      <GitnexusProblem project={PROJECT} error={gitnexusError(kind)} />,
      { get_gitnexus_status: () => gitnexusStatus() },
    )
    expect(host.textContent).toContain(title)
  })
})

describe('StaleIndexBanner', () => {
  it('says how far behind the index is', async () => {
    const { host } = await renderApp(
      <StaleIndexBanner project={PROJECT} status={gitnexusStatus({ state: 'stale', commits_behind: 1 })} />,
      {},
    )
    expect(host.textContent).toContain('The index is 1 commit behind.')
    expect(button('Update index').disabled).toBe(false)
  })
})

describe('GitnexusBadge', () => {
  it.each(['not_installed', 'remote', 'not_a_repository'] as const)('is hidden for %s', async state => {
    const { host } = await renderApp(<GitnexusBadge />, { get_gitnexus_status: () => gitnexusStatus({ state }) })
    expect(host.textContent).toBe('')
  })

  it('offers an update when the index is behind', async () => {
    const { argsOf } = await renderApp(<GitnexusBadge />, {
      get_gitnexus_status: () => gitnexusStatus({ state: 'stale', commits_behind: 4 }),
      run_gitnexus_analyze: () => ({ project_path: PROJECT, stage: 'started', error: null }),
    })
    await click(button('GitNexus 4 behind'))
    await click(button('Update index'))
    expect(argsOf('run_gitnexus_analyze')).toEqual([{ projectPath: PROJECT, rebuild: false }])
  })

  it('reads the status again when indexing of this project ends', async () => {
    let state: GitnexusStatus['state'] = 'not_indexed'
    const { argsOf } = await renderApp(<GitnexusBadge />, { get_gitnexus_status: () => gitnexusStatus({ state }) })
    const before = argsOf('get_gitnexus_status').length
    state = 'fresh'

    await act(() => emit('gitnexus_analyze_progress', { project_path: '/work/other', stage: 'finished', error: null }))
    await settle()
    expect(argsOf('get_gitnexus_status').length).toBe(before)

    await act(() => emit('gitnexus_analyze_progress', { project_path: PROJECT, stage: 'finished', error: null }))
    await settle()
    expect(button('GitNexus up to date')).toBeDefined()
  })
})
