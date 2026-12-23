// @vitest-environment jsdom
import { emit } from '@tauri-apps/api/event'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GitnexusError, GitnexusStatus } from '../../../bindings'
import { GitnexusBadge } from '../GitnexusBadge'
import { GitnexusGate, GitnexusProblem, StaleIndexBanner } from '../GitnexusSetup'
import { PROJECT, button, cleanup, click, gitnexusError, gitnexusStatus, queryButton, renderApp, settle } from './harness'

afterEach(cleanup)

const gate = <GitnexusGate project={PROJECT}>{() => <p>flows are here</p>}</GitnexusGate>

function renderGate(status: Partial<GitnexusStatus>) {
  return renderApp(gate, {
    get_gitnexus_status: () => gitnexusStatus(status),
    run_gitnexus_analyze: () => ({ project_path: PROJECT, stage: 'started', error: null }),
  })
}

describe('GitnexusGate', () => {
  it('explains what to install, what it costs and which license applies', async () => {
    const { host } = await renderGate({ state: 'not_installed', repo_root: null, indexed_at: null })

    expect(host.textContent).toContain('1.9 GB')
    expect(host.textContent).toContain('Free for noncommercial use only (PolyForm Noncommercial license)')
    expect(host.textContent).toContain('npm install -g gitnexus')
    expect(button('Index this project').disabled).toBe(true)
    expect(host.textContent).not.toContain('flows are here')
  })

  it('copies the install command and checks again on request', async () => {
    const { argsOf } = await renderGate({ state: 'not_installed' })
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await click(button('Copy'))
    expect(writeText).toHaveBeenCalledWith('npm install -g gitnexus')

    const before = argsOf('get_gitnexus_status').length
    await click(button('Check again'))
    expect(argsOf('get_gitnexus_status').length).toBe(before + 1)
  })

  it('offers to index an installed but unindexed project', async () => {
    const { argsOf, host } = await renderGate({ state: 'not_indexed', indexed_at: null, worktree: true })

    expect(host.textContent).not.toContain('npm install')
    expect(host.textContent).toContain('This is a git worktree')
    await click(button('Index this project'))
    expect(argsOf('run_gitnexus_analyze')).toEqual([{ projectPath: PROJECT, rebuild: false }])
  })

  it('shows a running index job and the reason the last one failed', async () => {
    const { host } = await renderGate({
      state: 'not_indexed',
      analyzing: true,
      analyze_error: gitnexusError('other', 'out of disk space'),
    })

    expect(button('Indexing…').disabled).toBe(true)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('out of disk space')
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
