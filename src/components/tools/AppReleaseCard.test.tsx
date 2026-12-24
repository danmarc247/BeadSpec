// @vitest-environment jsdom
import { act } from 'react'
import { emit } from '@tauri-apps/api/event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppRelease, UpdateProblem } from '../../bindings'
import { buildDemoAppRelease } from '../../demo/tools'
import { commands } from '../../ipc'
import { resetAppUpdate } from '../../stores/appUpdate'
import { useNewIssue } from '../../stores/newIssue'
import { useTextDrafts } from '../../stores/textDrafts'
import { button, cleanup, click, queryButton, renderApp, settle } from '../gitnexus/__tests__/harness'
import { AppReleaseCard } from './AppReleaseCard'

const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
const release = (patch: Partial<AppRelease> = {}) => ({ ...buildDemoAppRelease('now'), ...patch })
const show = (handlers: Parameters<typeof renderApp>[1] = {}, patch: Partial<AppRelease> = {}) =>
  renderApp(<AppReleaseCard />, { check_app_release: () => release(patch), list_running_work: () => [], ...handlers })
const isBlocked = () => button('Install and restart').disabled

describe('the version of BeadSpec+', () => {
  beforeEach(() => {
    localStorage.clear()
    resetAppUpdate()
    useTextDrafts.setState({ drafts: {} })
    useNewIssue.setState({ drafts: {} })
  })
  afterEach(cleanup)

  it('is downloaded on a click, with progress, and installed on a second one', async () => {
    let finish: (ready: boolean) => void = () => {}
    const { host, argsOf } = await show({
      download_app_update: () => new Promise(resolve => { finish = resolve }),
      install_app_update: () => new Promise(() => {}),
    })
    expect(argsOf('download_app_update')).toEqual([])
    await click(button('Download 0.6.0'))
    expect(argsOf('download_app_update')).toEqual([{ version: '0.6.0' }])
    await act(async () => { await emit('app_update_progress', { received: 25_000_000, total: 100_000_000 }) })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25')
    expect(host.textContent).toContain('25.0 of 100.0 MB')

    finish(true)
    await settle()
    expect(host.textContent).toContain('signature is correct')
    expect(argsOf('install_app_update')).toEqual([])
    await click(button('Install and restart'))
    expect(argsOf('install_app_update')).toEqual([{ version: '0.6.0' }])
  })

  it('can be cancelled', async () => {
    let finish: (ready: boolean) => void = () => {}
    const { argsOf } = await show({
      download_app_update: () => new Promise(resolve => { finish = resolve }),
      cancel_app_update: () => { finish(false); return true },
    })
    await click(button('Download 0.6.0'))
    await click(button('Cancel'))
    await settle()
    expect(argsOf('cancel_app_update')).toHaveLength(1)
    expect(button('Download 0.6.0')).toBeTruthy()
  })

  it('names the problem and offers the download page', async () => {
    const problem: UpdateProblem = { kind: 'wrong_signature', message: 'The signature does not match.', detail: 'raw error' }
    const { host } = await show({ download_app_update: () => { throw problem } })
    expect(queryButton('Open the download page')).toBeUndefined()
    await click(button('Download 0.6.0'))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('The signature does not match.')
    expect(button('Open the download page')).toBeTruthy()
    expect(button('Try again')).toBeTruthy()
    expect(queryButton('Install and restart')).toBeUndefined()
  })

  it('is not installed while a text is unsaved. Discarding it can be undone', async () => {
    useTextDrafts.setState({ drafts: { 'comment\n/work/harbor\nharbor-12': 'Half a thought', 'choice\n/work/harbor\nharbor-12': '2' } })
    const { host } = await show({ download_app_update: () => true })
    await click(button('Download 0.6.0'))
    await settle()
    expect(isBlocked()).toBe(true)
    expect(host.querySelector('[aria-label="Unsaved texts"]')?.textContent).toContain('Comment on harbor-12 · harborHalf a thought')
    expect(host.querySelectorAll('[aria-label="Unsaved texts"] li')).toHaveLength(1)
    await click(button('Discard: Comment on harbor-12'))
    expect(isBlocked()).toBe(false)
  })

  it('sees a text that is typed later, also in the Quick Capture window', async () => {
    const { host } = await show({ download_app_update: () => true })
    await click(button('Download 0.6.0'))
    await settle()
    expect(isBlocked()).toBe(false)
    localStorage.setItem('beadspec-quick-capture', JSON.stringify({ state: { title: 'Buy rope' }, version: 0 }))
    await wait(1_100)
    expect(isBlocked()).toBe(true)
    expect(host.textContent).toContain('Quick Capture window')
  })

  it('is not installed while something runs, here or in the backend', async () => {
    let answer: (value: unknown) => void = () => {}
    let work = ['GitNexus is indexing a project.']
    const { host } = await show({
      download_app_update: () => true,
      list_running_work: () => work,
      add_comment: () => new Promise(resolve => { answer = resolve }),
    })
    await click(button('Download 0.6.0'))
    await settle()
    expect(isBlocked()).toBe(true)
    expect(host.textContent).toContain('GitNexus is indexing a project.')

    work = []
    let sent: Promise<unknown> = Promise.resolve()
    await act(async () => { sent = commands.addComment('/work/harbor', 'harbor-12', 'text') })
    await wait(1_100)
    expect(isBlocked()).toBe(true)
    expect(host.textContent).toContain('An issue is being changed.')
    await act(async () => { answer(null); await sent })
    expect(isBlocked()).toBe(false)
  })

  it('stays ready when the installation did not work', async () => {
    const problem: UpdateProblem = { kind: 'disk_full', message: 'The disk is full.', detail: null }
    const { host } = await show({ download_app_update: () => true, install_app_update: () => { throw problem } })
    await click(button('Download 0.6.0'))
    await settle()
    await click(button('Install and restart'))
    expect(host.textContent).toContain('The disk is full.')
    expect(isBlocked()).toBe(false)
  })

  it('shows the command of the program that installed this copy, or only the page', async () => {
    const { host } = await show({}, { file_name: 'BeadSpec_0.6.0_amd64.deb', way: { kind: 'command', command: 'sudo apt install ./BeadSpec_0.6.0_amd64.deb', needs_file: true } })
    expect(host.querySelector('code')?.textContent).toBe('sudo apt install ./BeadSpec_0.6.0_amd64.deb')
    expect(button('Open the download page')).toBeTruthy()
    expect(queryButton('Download 0.6.0')).toBeUndefined()
    await cleanup()
    const page = await show({}, { way: { kind: 'page', reason: null } })
    expect(page.host.textContent).toContain('The file for this computer is')
    expect(queryButton('Download 0.6.0')).toBeUndefined()
  })
})
