// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { CassError, CassStatus, LinkedCommit, SessionHit } from '../../bindings'
import { click, closeApp, find, HARBOR, press, PROJECT, renderApp, settle, text, type, type AppOptions } from '../../test/app'

afterEach(closeApp)

const task = HARBOR.tasks.find(entry => entry.status !== 'closed')!
const CASS_COMMANDS = ['get_cass_status', 'search_sessions', 'read_session_messages', 'build_session_index', 'find_commits']
const HASH = '957a331c'.padEnd(40, '0')

const status: CassStatus = { version: '0.12.0', index: 'ready', indexed_at: 1_766_000_000_000, agents: ['claude_code', 'codex'], advice: null, building_for: null }
const hit: SessionHit = {
  source_path: '/sessions/a.jsonl', source_id: 'local', conversation_id: null, message_index: 3, agent: 'claude_code',
  title: 'Fix the lock\u202e', snippet: 'the **lock** of <b>hb</b>', text: `the lock of <b>hb</b>, see ${task.id}`,
  workspace: PROJECT, created_at: 1_766_000_000_000, is_remote: false,
}
const commit: LinkedCommit = { hash: HASH, subject: 'Release the lock', body: '', author: 'Maya', date: '2025-12-20T10:00:00Z', is_merge: false, reasons: [] }
const found = (hits: SessionHit[], more = {}) => ({ hits, total: hits.length, total_is_minimum: false, next_cursor: null, timed_out: false, is_loose: false, ...more })
const problem = (kind: CassError['kind'], hint: string | null = null): CassError => ({ kind, message: 'It did not work.', hint })
const ON = { 'beadspec:session-search': JSON.stringify({ enabled: true, licenceSeen: true }) }

async function open({ on = true, handlers, ...options }: AppOptions & { on?: boolean } = {}) {
  const app = await renderApp({
    ...options,
    local: on ? ON : {},
    handlers: {
      get_cass_status: () => status,
      search_sessions: () => found([hit]),
      read_session_messages: () => [
        { index: 2, role: 'user', text: 'Why is it locked?', is_hit: false },
        { index: 3, role: 'assistant', text: `Fixed in ${HASH.slice(0, 8)}, for ${task.id}`, is_hit: true },
      ],
      find_commits: () => [commit],
      get_commit_files: () => ({ files: [], total: 0, incomplete: false }),
      build_session_index: () => null,
      ...handlers,
    },
  })
  const asked = () => app.calls.filter(call => CASS_COMMANDS.includes(call.command)).map(call => call.command)
  const queries = () => app.calls.filter(call => call.command === 'search_sessions').map(call => call.args.query)
  return { ...app, asked, queries }
}

const nav = () => find('nav', 'Main views').textContent ?? ''
const dialog = () => find('[role=dialog]', /./)
/** The guide opens above the settings. Its code is loaded on demand. */
async function openGuide() {
  await click(find('[role=switch]', 'Search past sessions'))
  await settle(50)
}
const guide = () => document.querySelector<HTMLElement>('[data-tour=sessions-wizard]')!
const field = () => document.querySelector<HTMLInputElement>('[aria-label="Search past sessions"]')!
async function openSettings() {
  await click(find('button', 'Settings'))
  await click(find('button', 'Coding agents'))
}
const view = (sessions?: object) => ({ view: 'past-sessions', sessions })

describe('while it is off', () => {
  it('has no tab, no section and no call', async () => {
    const { asked } = await open({ on: false })
    expect(nav()).not.toContain('Past sessions')
    await click(document.querySelector(`[data-issue-row="${task.id}"]`)!)
    expect(document.querySelector('[data-tour=related-sessions]')).toBeNull()
    await openSettings()
    expect(asked()).toEqual([])
  })

  it('does not open from a link', async () => {
    const { asked } = await open({ on: false, hash: view({ text: 'lock' }) })
    expect(document.querySelector('[data-tour=sessions-main]')).toBeNull()
    expect(asked()).toEqual([])
  })
})

describe('the guide', () => {
  it('names the licence before anything about CASS is asked or shown to install', async () => {
    const { asked } = await open({ on: false, handlers: { get_cass_status: () => { throw problem('not_installed') } } })
    await openSettings()
    await openGuide()
    expect(guide().textContent).toContain('CASS is a separate program')
    await click(find('button', 'Continue'))
    await click(find('button', 'Continue'))
    expect(guide().textContent).toContain('passwords and keys')
    await click(find('button', 'Continue'))
    expect(guide().textContent).toContain('OpenAI, Anthropic')
    expect(guide().textContent).toContain('tested only with a simulated CASS')
    expect(find('button', 'Read the licence')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/brew install|install\.sh|scoop/)
    expect(find('button', 'Switch on the search')).toHaveProperty('disabled', true)
    expect(asked()).toEqual([])

    await click(guide().querySelector('input[type=checkbox]')!)
    await click(find('button', 'Switch on the search'))
    expect(asked()).toEqual(['get_cass_status'])
    expect(guide().textContent).toContain('CASS was not found on this computer')
    expect(guide().textContent).toMatch(/brew install dicklesworthstone\/tap\/cass|scoop install dicklesworthstone\/cass/)
    expect(find('button', 'Continue')).toHaveProperty('disabled', true)
  })

  it('leaves everything off when it is closed before the licence', async () => {
    const { asked } = await open({ on: false })
    await openSettings()
    await openGuide()
    await click(find('button', 'Do not use it'))
    expect(find('[role=switch]', 'Search past sessions').getAttribute('aria-checked')).toBe('false')
    expect(nav()).not.toContain('Past sessions')
    expect(asked()).toEqual([])
  })

  it('builds the index only after a click, and leads to the first search', async () => {
    let index: CassStatus['index'] = 'missing'
    const { asked, queries } = await open({
      hash: view(),
      handlers: { get_cass_status: () => ({ ...status, index }), build_session_index: () => { index = 'ready'; return null } },
    })
    await click(find('button', 'Guide'))
    for (let i = 0; i < 4; i++) await click(find('button', 'Continue', guide()))
    expect(guide().textContent).toContain('CASS 0.12.0 was found')
    await click(find('button', 'Continue', guide()))
    expect(guide().textContent).toContain('from every project')
    expect(asked()).not.toContain('build_session_index')
    await click(find('button', 'Read all sessions', guide()))
    expect(asked().filter(command => command === 'build_session_index')).toHaveLength(1)
    await click(find('button', 'Continue', guide()))
    await type(guide().querySelector<HTMLInputElement>('#try-sessions-text')!, 'lock')
    await click(find('button', 'Open Past sessions'))
    await settle()
    expect(queries()).toEqual([{ text: 'lock', agent: null, days: null, this_project: true, limit: 20, cursor: null }])
  })
})

describe('the search', () => {
  it('waits for words, and looks in this project first', async () => {
    const { queries } = await open({ hash: view() })
    expect(text()).toContain('Search for words from a session')
    expect(queries()).toEqual([])
    await type(field(), ' lock ')
    expect(queries()).toEqual([])
    await click(find('button', 'Search'))
    expect(queries()).toEqual([{ text: 'lock', agent: null, days: null, this_project: true, limit: 20, cursor: null }])
    expect(text()).toContain('1 result.')
  })

  it('limits by agent, time and project', async () => {
    const { queries } = await open({ hash: view({ text: 'lock' }) })
    await click(find('button', 'All agents'))
    await click(find('[role=radio]', 'Codex'))
    await click(find('button', 'Any time'))
    await click(find('[role=radio]', 'Last 7 days'))
    await click(find('button', 'This project'))
    await click(find('[role=radio]', 'All projects'))
    expect(queries().pop()).toEqual({ text: 'lock', agent: 'codex', days: 7, this_project: false, limit: 20, cursor: null })
  })

  it('shows the text of a session as text, with its hidden characters', async () => {
    await open({ hash: view({ text: 'lock' }) })
    const list = find('ul', 'Results')
    expect(list.textContent).toContain('the lock of <b>hb</b>')
    expect(list.querySelector('b')).toBeNull()
    expect(list.querySelector('mark')!.textContent).toBe('lock')
    expect(document.body.textContent).not.toContain('\u202e')
  })

  it('reads the next page', async () => {
    const { queries } = await open({
      hash: view({ text: 'lock' }),
      handlers: { search_sessions: ({ query }) => ((query as { cursor: string | null }).cursor ? found([hit], { total: 2 }) : found([hit], { total: 2, total_is_minimum: true, next_cursor: 'n1' })) },
    })
    expect(text()).toContain('At least 2 results.')
    await click(find('button', 'Show more'))
    expect(queries().map(query => (query as { cursor: string | null }).cursor)).toEqual([null, 'n1'])
    expect(find('ul', 'Results').querySelectorAll('li')).toHaveLength(2)
    expect(() => find('button', 'Show more')).toThrow()
  })

  it('does not take an unfinished search for an empty one', async () => {
    await open({ hash: view({ text: 'lock' }), handlers: { search_sessions: () => found([], { total: null, timed_out: true }) } })
    expect(text()).toContain('The search was not finished')
    expect(text()).not.toContain('No session contains these words')
  })

  it('offers all projects when this one has no result', async () => {
    const { queries } = await open({ hash: view({ text: 'lock' }), handlers: { search_sessions: () => found([]) } })
    expect(text()).toContain('No session contains these words')
    await click(find('button', 'Search in all projects and agents'))
    expect(queries()).toHaveLength(2)
    expect(queries()[1]).toMatchObject({ this_project: false })
  })

  it.each([
    ['busy', 'CASS is busy'], ['timeout', 'CASS took too long'], ['unsupported', 'This version of CASS does not fit'],
    ['maintenance', 'The index of CASS has to be repaired'], ['no_index', 'CASS has not read any session yet'], ['other', 'CASS could not be used'],
  ] as const)('explains the problem %s', async (kind, title) => {
    await open({ hash: view({ text: 'lock' }), handlers: { search_sessions: () => { throw problem(kind, 'Run cass doctor') } } })
    expect(text()).toContain(title)
    if (kind !== 'no_index') expect(text()).toContain('Run cass doctor')
  })
})

describe('the state of CASS', () => {
  it('finds CASS after it was installed', async () => {
    let isThere = false
    const { asked } = await open({ hash: view(), handlers: { get_cass_status: () => { if (!isThere) throw problem('not_installed'); return status } } })
    await settle(20)
    expect(text()).toContain('CASS was not found on this computer')
    expect(asked()).toEqual(['get_cass_status'])
    isThere = true
    await click(find('button', 'Look again'))
    expect(text()).toContain('Search for words from a session')
  })

  it('says that the index is old, and updates it only on request', async () => {
    let index: CassStatus['index'] = 'old'
    const { asked } = await open({ hash: view(), handlers: { get_cass_status: () => ({ ...status, index }), build_session_index: () => { index = 'ready'; return null } } })
    expect(text()).toContain('Newer ones may be missing.')
    expect(asked()).toEqual(['get_cass_status'])
    await click(find('button', 'Read all sessions again'))
    await settle(50)
    expect(text()).not.toContain('Newer ones may be missing.')
  })

  it('shows a reading that was started elsewhere', async () => {
    await open({ hash: view(), handlers: { get_cass_status: () => ({ ...status, index: 'missing', building_for: 130 }) } })
    expect(text()).toContain('CASS is reading the sessions, for 2 minutes now')
    expect(() => find('button', 'Read all sessions')).toThrow()
  })
})

describe('a result', () => {
  it('shows the messages around it and leads to the issue', async () => {
    const { activeTab } = await open({ hash: view({ text: 'lock' }) })
    await click(find('ul', 'Results').querySelector('button')!)
    const details = find('aside', 'Session')
    expect(details.textContent).toContain('Why is it locked?')
    await click(find('button', new RegExp(task.id), find('section', 'Named in this part')))
    expect(activeTab()).toBe(task.id)
  })

  it('leads to the commit and back', async () => {
    const { calls } = await open({ hash: view({ text: 'lock', hit: 0 }) })
    expect(calls.find(call => call.command === 'find_commits')!.args.hashes).toEqual([HASH.slice(0, 8)])
    await click(find('button', /Release the lock/))
    expect(document.querySelector('[data-tour=sessions-commit]')!.textContent).toContain('Release the lock')
    await click(find('button', 'Past sessions', document.querySelector('[data-tour=sessions-commit]')!))
    expect(find('aside', 'Session').textContent).toContain('Why is it locked?')
  })

  it('leaves commits out while the Git views are off', async () => {
    const { asked } = await open({ hash: view({ text: 'lock', hit: 0 }), modules: { enableGitCodeViews: false } })
    expect(asked()).not.toContain('find_commits')
    expect(text()).not.toContain('Release the lock')
  })

  it('still shows the match when CASS does not return the messages', async () => {
    await open({ hash: view({ text: 'lock', hit: 0 }), handlers: { read_session_messages: () => { throw problem('unsupported') } } })
    const details = find('aside', 'Session')
    expect(details.textContent).toContain(`the lock of <b>hb</b>, see ${task.id}`)
    expect(details.textContent).toContain('Only the message with the match is shown')
  })

  it('is chosen with the arrow keys', async () => {
    await open({ hash: view({ text: 'lock' }), handlers: { search_sessions: () => found([hit, { ...hit, title: 'Second', message_index: 9 }]) } })
    const row = (index: number) => document.querySelector<HTMLElement>(`[data-row="${index}"]`)!
    row(0).focus()
    await press({ key: 'ArrowDown' })
    expect(row(1).getAttribute('aria-current')).toBe('true')
    expect(document.activeElement).toBe(row(1))
  })
})

describe('next to an issue', () => {
  it('asks when the section is opened, and shows a result in the view', async () => {
    const { asked, queries } = await open()
    await click(document.querySelector(`[data-issue-row="${task.id}"]`)!)
    const section = () => document.querySelector<HTMLElement>('[data-tour=related-sessions]')!
    expect(asked()).toEqual([])
    await click(find('button', 'Past sessions', section()))
    expect(queries()).toEqual([{ text: `"${task.id}"`, agent: null, days: null, this_project: true, limit: 20, cursor: null }])
    await click(find('button', /the lock of/, section()))
    expect(find('aside', 'Session').textContent).toContain('Why is it locked?')
    // The same search is not asked twice.
    expect(queries()).toHaveLength(1)
  })
})

it('is switched off in the settings, and keeps nothing of a session', async () => {
  const { stored } = await open({ hash: view({ text: 'lock', hit: 0 }) })
  await openSettings()
  expect(dialog().textContent).toContain('Version 0.12.0 was found on this computer')
  await click(find('[role=switch]', 'Search past sessions'))
  expect(nav()).not.toContain('Past sessions')
  expect(document.querySelector('[data-tour=sessions-main]')).toBeNull()
  const kept = JSON.stringify([stored, window.localStorage.getItem('beadspec:session-search'), decodeURIComponent(window.location.hash)])
  expect(kept).not.toContain('Why is it locked')
  expect(kept).not.toContain('a.jsonl')
})
