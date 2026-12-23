// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { OutsideIssue, TrackerBead, TrackerError } from '../../bindings'
import { parseOptions } from '../../demo/options'
import { buildDemoProgressOverview } from '../../demo/progress'
import { DemoProject } from '../../demo/project'
import { buildLocalDayStarts } from '../../lib/progress/measures'
import { click, closeApp, find, HARBOR, press, PROJECT, renderApp, settle, text, type, type AppOptions } from '../../test/app'

afterEach(closeApp)

const demoOptions = parseOptions(new URLSearchParams())
const overview = buildDemoProgressOverview(demoOptions, new DemoProject(demoOptions), buildLocalDayStarts(new Date()))

const task = HARBOR.tasks.find(entry => entry.status !== 'closed')!
const TOKEN = 'made-up-secret-token'
const PLACES = {
  linear: { address: 'https://api.linear.app', project: 'HAR', account: '' },
  jira: { address: 'https://harbor.jira.example', project: 'HRB', account: 'maya@harbor.example' },
  github: { address: 'https://github.example', project: 'harbor/web', account: '' },
  gitlab: { address: 'https://gitlab.example', project: 'harbor/web', account: '' },
}
type Kind = keyof typeof PLACES
const NAMES: Record<Kind, string> = { linear: 'Linear', jira: 'Jira', github: 'GitHub', gitlab: 'GitLab' }

const bead: TrackerBead = {
  id: task.id, title: task.title, status: task.status, priority: task.priority, task_type: task.task_type,
  updated_at: task.updated_at, changes: [], external_ref: 'https://tracker.example/1', link: { kind: 'issue', key: 'HAR-1' },
}
const issue: OutsideIssue = {
  key: 'HAR-1', title: 'Another <b>title</b>\u202e', state: 'open', state_name: 'Todo', priority: null, assignee: 'Maya',
  labels: [], updated_at: '2026-01-05T10:00:00Z', url: 'https://tracker.example/1',
}
const TRACKER_COMMANDS = ['inspect_tracker_connection', 'save_tracker_token', 'forget_tracker_token', 'list_tracker_beads', 'read_tracker_issues', 'stop_tracker_reading']

interface Setup extends AppOptions {
  tracker?: Kind | 'none'
  place?: boolean
  failure?: Partial<TrackerError>
}

async function open({ tracker, place = true, failure, handlers, ...options }: Setup = {}) {
  let hasToken = true
  const info = (connection: unknown) => ({ connection, host: 'tracker.example', credential: hasToken ? 'session' : null, token_variable: 'X' })
  const settings = tracker && {
    [PROJECT]: { enabled: true, tracker, places: tracker !== 'none' && place ? { [tracker]: PLACES[tracker] } : {} },
  }
  const app = await renderApp({
    ...options,
    local: settings ? { 'beadspec:trackers': JSON.stringify(settings) } : {},
    handlers: {
      inspect_tracker_connection: ({ connection }) => info(connection),
      save_tracker_token: ({ connection }) => { hasToken = true; return info(connection) },
      forget_tracker_token: ({ connection }) => { hasToken = false; return info(connection) },
      list_tracker_beads: () => [bead],
      read_tracker_issues: () => {
        if (failure) throw { kind: 'unexpected', message: 'It failed.', detail: null, retry_after_seconds: null, ...failure }
        return { issues: [issue, { ...issue, key: 'HAR-2', title: 'Not here yet' }], read_at: '2026-01-05T10:00:00Z', capped: false, pull_requests: [], requests: 1 }
      },
      stop_tracker_reading: () => null,
      get_progress_overview: () => overview,
      ...handlers,
    },
  })
  const asked = (command: string) => app.calls.filter(call => call.command === command).length
  return { ...app, asked }
}

const nav = () => find('nav', 'Main views').textContent ?? ''

describe('without a tracker', () => {
  it('shows and asks nothing while the module is off', async () => {
    const { calls } = await open({ hash: { view: 'progress' } })
    expect(document.querySelector('[data-tour=progress-tracker]')).toBeNull()
    for (const name of Object.values(NAMES)) expect(nav()).not.toContain(name)
    expect(calls.filter(call => TRACKER_COMMANDS.includes(call.command))).toEqual([])
  })

  it('shows another view when a link names the hidden one', async () => {
    await open({ hash: { view: 'tracker' } })
    expect(document.querySelector('[data-tour=tracker-main]')).toBeNull()
  })

  it('treats None as a full choice', async () => {
    const { calls } = await open({ tracker: 'none', hash: { view: 'progress' } })
    expect(text()).toContain('Issue tracker: None')
    expect(calls.filter(call => TRACKER_COMMANDS.includes(call.command))).toEqual([])
  })
})

describe('the mapping', () => {
  it.each(Object.keys(NAMES) as Kind[])('shows the links of beads at once, and asks %s only on request', async kind => {
    const { asked, calls } = await open({ tracker: kind, hash: { view: 'tracker' } })
    expect(text()).toContain(`Nothing was read from ${NAMES[kind]} yet`)
    expect(text()).toContain('Linked, not compared')
    expect(asked('read_tracker_issues')).toBe(0)

    await click(find('button', `Read from ${NAMES[kind]}`))
    expect(calls.filter(call => call.command === 'read_tracker_issues')).toEqual([
      { command: 'read_tracker_issues', args: { connection: { kind, ...PLACES[kind] } } },
    ])
    expect(text()).toContain('Read 2 issues of')
    expect(text()).toContain(`Only in ${NAMES[kind]}`)
  })

  it('shows outside text as text, with its hidden characters', async () => {
    await open({ tracker: 'linear', hash: { view: 'tracker', trackerRow: `bead:${task.id}` } })
    await click(find('button', 'Read from Linear'))
    const details = find('aside', 'Details')
    expect(details.textContent).toContain('<b>title</b>')
    expect(details.querySelector('b')).toBeNull()
    expect(document.body.textContent).not.toContain('\u202e')
  })

  it('has no link for an address that is not https', async () => {
    await open({
      tracker: 'linear', hash: { view: 'tracker', trackerRow: `bead:${task.id}` },
      handlers: { read_tracker_issues: () => ({ issues: [{ ...issue, url: 'javascript:alert(1)' }], read_at: '2026-01-05T10:00:00Z', capped: false, pull_requests: [], requests: 1 }) },
    })
    await click(find('button', 'Read from Linear'))
    expect(() => find('button', 'Open in Linear')).toThrow()
  })

  it('asks to finish the setup when the address is missing', async () => {
    const { asked } = await open({ tracker: 'linear', place: false, hash: { view: 'tracker' } })
    expect(text()).toContain('Linear is not set up yet')
    expect(asked('list_tracker_beads')).toBe(0)
    await click(find('button', 'Set up Linear'))
    expect(find('[role=dialog]', /./).textContent).toContain('Where the issues are')
  })

  it.each([
    ['no_token', 'BeadSpec needs a Linear token', true],
    ['wrong_token', 'Linear does not accept the token.', true],
    ['offline', 'api.linear.app cannot be reached.', false],
  ] as const)('explains the problem %s and keeps the links', async (kind, message, isSetup) => {
    await open({ tracker: 'linear', failure: { kind, message }, hash: { view: 'tracker' } })
    await click(find('button', 'Read from Linear'))
    expect(document.querySelector('[role=alert]')!.textContent).toContain(message)
    expect(text()).toContain('Linked, not compared')
    expect(text().includes('Check the setup')).toBe(isSetup)
  })

  it('says when a rate limited tracker can be asked again, and does not ask by itself', async () => {
    const { asked } = await open({
      tracker: 'linear', failure: { kind: 'rate_limited', message: 'No more requests.', retry_after_seconds: 1500 }, hash: { view: 'tracker' },
    })
    await click(find('button', 'Read from Linear'))
    expect(text()).toContain('Try again in 25 minutes.')
    await settle(50)
    expect(asked('read_tracker_issues')).toBe(1)
  })

  it('keeps what was read when a later reading fails', async () => {
    let isBroken = false
    await open({
      tracker: 'linear', hash: { view: 'tracker' },
      handlers: {
        read_tracker_issues: () => {
          if (isBroken) throw { kind: 'offline', message: 'Offline.', detail: null, retry_after_seconds: null }
          return { issues: [issue], read_at: '2026-01-05T10:00:00Z', capped: false, pull_requests: [], requests: 1 }
        },
      },
    })
    await click(find('button', 'Read from Linear'))
    isBroken = true
    await click(find('button', 'Read again'))
    expect(text()).toContain('You still see what was read before.')
    expect(text()).toContain('Read 1 issue of')
  })
})

describe('a reading that takes long', () => {
  const forever = { read_tracker_issues: () => new Promise(() => {}) }

  it('can be stopped, and read again', async () => {
    const { asked } = await open({ tracker: 'linear', hash: { view: 'tracker' }, handlers: forever })
    await click(find('button', 'Read from Linear'))
    await click(find('button', 'Stop reading'))
    expect(asked('stop_tracker_reading')).toBe(1)
    expect(text()).toContain('Nothing was read from Linear yet')
    await click(find('button', 'Read from Linear'))
    expect(asked('read_tracker_issues')).toBe(2)
  })

  it('ends when the module is switched off', async () => {
    const { asked } = await open({ tracker: 'linear', hash: { view: 'tracker' }, handlers: forever })
    await click(find('button', 'Read from Linear'))
    await click(find('button', 'Settings'))
    await click(find('button', 'Task source'))
    await click(find('[role=switch]', 'Issue tracker'))
    expect(asked('stop_tracker_reading')).toBe(1)
  })

  it('does not bring its issues back after the tracker was disconnected', async () => {
    let answer = (_: unknown) => {}
    await open({ tracker: 'linear', hash: { view: 'tracker' }, handlers: { read_tracker_issues: () => new Promise(done => { answer = done }) } })
    await click(find('button', 'Read from Linear'))
    await click(find('button', 'Settings'))
    await click(find('button', 'Task source'))
    await click(find('button', 'Disconnect'))
    answer({ issues: [issue], read_at: '2026-01-05T10:00:00Z', capped: false, pull_requests: [], requests: 1 })
    await settle(20)
    const { useTrackerReadings } = await import('../../stores/trackerReadings')
    expect(Object.values(useTrackerReadings.getState().readings).some(({ reading }) => reading)).toBe(false)
  })
})

it('shows hidden characters in names that can be filtered', async () => {
  const names = [{ ...issue, assignee: 'Ma\u202eya' }, { ...issue, key: 'HAR-2', assignee: null }]
  await open({
    tracker: 'linear', hash: { view: 'tracker' },
    handlers: { read_tracker_issues: () => ({ issues: names, read_at: '2026-01-05T10:00:00Z', capped: false, pull_requests: [], requests: 1 }) },
  })
  await click(find('button', 'Read from Linear'))
  await click(find('button', /^Assignee in Linear/))
  expect(document.body.textContent).toContain('Ma⟨U+202E⟩ya')
  expect(document.body.innerHTML).not.toContain('\u202e')
})

describe('next to a bead', () => {
  it('shows the outside issue in the details of the bead', async () => {
    await open({ tracker: 'linear' })
    await click(document.querySelector(`[data-issue-row="${task.id}"]`)!)
    const card = find('section', 'Linear issue')
    expect(card.textContent).toContain('HAR-1')
    expect(card.textContent).toContain('not read yet')
    await click(find('button', 'Read from Linear', card))
    expect(find('section', 'Linear issue').textContent).toContain('Todo')
  })

  it('shows nothing for a bead without an outside issue', async () => {
    await open({ tracker: 'linear', handlers: { list_tracker_beads: () => [{ ...bead, link: { kind: 'none' }, external_ref: null }] } })
    await click(document.querySelector(`[data-issue-row="${task.id}"]`)!)
    expect(document.querySelector('[data-tour=tracker-issue]')).toBeNull()
  })
})

describe('the setup', () => {
  it('leads from nothing to the first reading, and saves everything but the token', async () => {
    const { calls, stored } = await open({ tracker: 'none', hash: { view: 'progress' } })
    await click(find('button', 'Choose a tracker'))
    await click(find('[role=radio]', 'Linear'))
    await click(find('button', 'Continue'))
    const dialog = () => find('[role=dialog]', /./)
    await type(dialog().querySelector<HTMLInputElement>('input[placeholder=HAR]')!, 'HAR')
    await type(dialog().querySelector<HTMLInputElement>('input[type=password]')!, TOKEN)
    await click(find('button', 'Continue', dialog()))
    expect(calls.filter(call => call.command === 'save_tracker_token')).toHaveLength(1)
    expect(calls.some(call => call.command === 'read_tracker_issues')).toBe(false)
    expect(dialog().textContent).toContain('The token is sent only to tracker.example.')
    await click(find('button', 'Read from Linear', dialog()))
    await click(find('button', 'Show the mapping', dialog()))
    expect(document.querySelector('[data-tour=tracker-main]')).not.toBeNull()

    expect(window.localStorage.getItem('beadspec:trackers')).toContain('HAR')
    expect(window.localStorage.getItem('beadspec:trackers')).not.toContain(TOKEN)
    expect(JSON.stringify(stored)).not.toContain(TOKEN)
    expect(window.location.href).not.toContain(TOKEN)
    expect(document.body.innerHTML).not.toContain(TOKEN)
  })

  it('works in the settings with the arrow keys, and can be undone', async () => {
    const { asked } = await open()
    await click(find('button', 'Settings'))
    await click(find('button', 'Task source'))
    await click(find('[role=switch]', 'Issue tracker'))
    const none = find('[role=radio]', 'None')
    expect(none.getAttribute('aria-checked')).toBe('true')
    none.focus()
    await press({ key: 'ArrowRight' })
    expect(document.activeElement).toBe(find('[role=radio]', 'Linear'))
    await type(document.querySelector<HTMLInputElement>('input[placeholder=HAR]')!, 'HAR')
    await click(find('button', 'Save'))
    await click(find('button', 'Disconnect'))
    expect(asked('forget_tracker_token')).toBe(1)
    expect(find('[role=radio]', 'None').getAttribute('aria-checked')).toBe('true')
    expect(asked('read_tracker_issues')).toBe(0)
  })
})

describe('own servers', () => {
  const field = (label: string) => {
    const element = [...document.querySelectorAll('label')].find(entry => entry.textContent === label)
    return element ? document.getElementById(element.htmlFor) as HTMLInputElement : null
  }
  const choose = (name: string) => click(find('label', new RegExp(`^${name}`)).querySelector('input')!)

  it('asks only for what the chosen server needs', async () => {
    const { calls } = await open({ tracker: 'jira', place: false })
    await click(find('button', 'Settings'))
    await click(find('button', 'Task source'))
    expect(field('Email address of your account')).not.toBeNull()
    await type(field('Email address of your account')!, 'maya@harbor.example')
    await choose('Jira Data Center')
    expect(field('Email address of your account')).toBeNull()
    expect((find('button', 'Open your Jira profile') as HTMLButtonElement).disabled).toBe(true)
    await type(field('Address')!, 'https://company.example/jira')
    await type(field('Project key')!, 'HRB')
    expect(find('button', 'Open your Jira profile').title).toBe('https://company.example/jira/secure/ViewProfile.jspa')
    await click(find('button', 'Save'))
    expect(calls.filter(call => call.command === 'inspect_tracker_connection').slice(-1)[0].args).toEqual({
      connection: { kind: 'jira', address: 'https://company.example/jira', project: 'HRB', account: '' },
    })
  })

  it('needs no address for the cloud, and brings a saved server back', async () => {
    await open({ tracker: 'github' })
    await click(find('button', 'Settings'))
    await click(find('button', 'Task source'))
    expect(field('Address')!.value).toBe('https://github.example')
    await choose('GitHub.com')
    expect(field('Address')).toBeNull()
    await choose('GitHub Enterprise Server')
    expect(field('Address')!.value).toBe('https://github.example')
  })
})

describe('the guide', () => {
  const guide = () => find('[role=dialog]', /Connect an issue tracker/)

  it('opens from the setup, with what is entered there, and leaves the setup as it was', async () => {
    const { calls } = await open({ tracker: 'gitlab', hash: { view: 'tracker' } })
    await click(find('button', 'Setup'))
    await type(document.querySelector<HTMLInputElement>('input[type=password]')!, TOKEN)
    await click(find('button', 'Open the guide'))
    expect(guide().textContent).toContain('Address of your GitLab')
    expect(guide().textContent).toContain('bd config set gitlab.url "https://gitlab.example"')
    expect(guide().innerHTML).not.toContain(TOKEN)
    await click(find('button', 'Close', guide()))
    expect(document.querySelector<HTMLInputElement>('input[type=password]')!.value).toBe(TOKEN)
    expect(calls.some(call => call.command === 'read_tracker_issues')).toBe(false)
  })

  it('shows the causes of an error for the kind of server that is connected', async () => {
    await open({ tracker: 'github', failure: { kind: 'not_found', message: 'GitHub does not find this project.' }, hash: { view: 'tracker' } })
    await click(find('button', 'Read from GitHub'))
    await click(find('button', 'Causes and fixes'))
    const problems = [...guide().querySelectorAll('details')].find(entry => entry.textContent!.startsWith('Errors'))!
    expect(problems.open).toBe(true)
    expect(guide().querySelector<HTMLInputElement>('input[value=server]')!.checked).toBe(true)
  })
})

it('works in manager mode', async () => {
  await open({
    tracker: 'linear', hash: { view: 'progress' },
    modules: { preset: 'pm', enableOpenSpec: true, enableGasCity: false, enableGitCodeViews: false },
  })
  expect(document.querySelector('[data-tour=progress-tracker]')!.textContent).toContain('Linked')
  await click(find('button', 'Show mapping'))
  expect(document.querySelector('[data-tour=tracker-main]')).not.toBeNull()
})
