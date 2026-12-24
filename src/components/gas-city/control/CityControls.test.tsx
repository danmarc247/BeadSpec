// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SessionLook } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { useTextDrafts } from '../../../stores/textDrafts'
import { button, cleanupApps, click, findButton, press, settle, textarea, type } from '../../../test/renderApp'
import { chooseFrom, showCity } from '../../../test/showCity'
import { useToastStore } from '../../ui/useToast'
import catalogue from '../../../../src-tauri/src/cli/gc.json'
import running from '../fixtures/running.json'
import stopped from '../fixtures/stopped.json'

const CITY = '/work/demo-city'
const text = () => document.body.textContent ?? ''
const alert = () => document.querySelector('[role=alert]')?.textContent
const hash = () => JSON.parse(decodeURIComponent(window.location.hash.slice(1))) as Record<string, unknown>
beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
})
afterEach(async () => {
  useToastStore.setState({ toasts: [] })
  useTextDrafts.setState({ drafts: {} })
  await cleanupApps()
})

describe('pausing', () => {
  it('happens at once, and can be undone', async () => {
    const calls = await showCity('rigs')
    await click(button('Pause (alpha)'))
    expect(calls('change_city')).toEqual([{ cityPath: CITY, change: { kind: 'pause_rig', name: 'alpha' } }])
    expect(text()).toContain('alpha is paused.')
    await click(button('Undo'))
    expect(calls('change_city')[1]).toEqual({ cityPath: CITY, change: { kind: 'resume_rig', name: 'alpha' } })
  })

  it('says why it did not work', async () => {
    await showCity('rigs', { change_city: () => { throw 'Gas City took too long to answer' } })
    await click(button('Pause (alpha)'))
    expect(text()).toContain('Gas City took too long to answer')
    expect(findButton('Undo')).toBeUndefined()
  })

  it('asks before agents work again', async () => {
    const rigs = running.list_city_rigs.rigs.map(rig => rig.name === 'alpha' ? { ...rig, suspended: true } : rig)
    const calls = await showCity('rigs', { list_city_rigs: { ...running.list_city_rigs, rigs } })
    await click(button('Resume… (alpha)'))
    expect(calls('change_city')).toEqual([])
    expect(document.activeElement?.textContent).toBe('Cancel')
    await click(button('Resume'))
    expect(calls('change_city')).toEqual([{ cityPath: CITY, change: { kind: 'resume_rig', name: 'alpha' } }])
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })
})

describe('reloading the settings', () => {
  const answers = {
    list_cli_commands: catalogue,
    preview_cli_command: { command: 'gc reload', folder: CITY, host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't' },
  }
  it.each([
    ['Reload settings…', ['soft'], 'Open sessions go on with their old settings.'],
    ['Reload settings and restart sessions…', [], 'also in the middle of a step'],
  ])('%s asks first and says what happens to sessions', async (entry, flags, says) => {
    const calls = await showCity('overview', answers)
    await chooseFrom(/^Pause, stop/, entry)
    await settle()
    expect(text()).toContain(says)
    const [{ request }] = calls('preview_cli_command') as { request: { command: string[]; city_path: string; flags: { name: string }[] } }[]
    expect(request).toMatchObject({ command: ['reload'], city_path: CITY })
    expect(request.flags.map(flag => flag.name)).toEqual(flags)
    expect(calls('run_cli_command')).toEqual([])
  })
})

describe('starting and stopping', () => {
  it('stops a city only after a question that says what is lost', async () => {
    let finish = () => {}
    const calls = await showCity('overview', { power_city: () => new Promise(resolve => { finish = () => resolve(null) }) })
    await chooseFrom(/^Pause, stop/, 'Stop city…')
    expect(text()).toContain('also in the middle of a step')
    expect(calls('power_city')).toEqual([])
    await click(button('Stop city'))
    expect(calls('power_city')).toEqual([{ cityPath: CITY, on: false }])
    expect(text()).toContain('Stopping demo-city')
    expect(findButton(/^Pause, stop/)).toBeUndefined()
    await act(async () => finish())
    await settle()
    expect(text()).not.toContain('Stopping demo-city')
  })

  it('keeps the reason on screen when a start fails', async () => {
    await showCity('overview', { power_city: () => { throw 'port 3307 is in use' } }, stopped)
    await click(button('Start city…'))
    expect(text()).toContain('every other city registered on this computer')
    await click(button('Start city'))
    expect(text()).toContain('demo-city could not be started')
    expect(text()).toContain('port 3307 is in use')
    expect(button('Start city…')).toBeTruthy()
  })
})

describe('the session of an agent', () => {
  const row = running.list_city_agents.agents.find(agent => !agent.housekeeping && agent.session)!.session!
  const look = (more: Partial<SessionLook> = {}, session: Partial<SessionLook['session']> = {}): SessionLook => ({
    session: { ...row, ...session }, model: 'demo-model', effort: 'max', permission_mode: 'bypass', is_busy: false, screen: 'the screen',
    turns: [{ role: 'user', text: 'List the bugs', at: null }, { role: 'assistant', text: `<b>Done</b> ${'x'.repeat(2000)} end`, at: null }],
    truncated: false, problems: [], ...more,
  })
  const open = async (answers: Record<string, unknown>) => {
    const calls = await showCity('agents', answers)
    await click(button(`Look at the session of ${row.title}`))
    await settle()
    return calls
  }

  it('shows what was said as plain text, and with which settings', async () => {
    const calls = await open({ look_at_session: look() })
    expect(calls('look_at_session')[0]).toEqual({ cityPath: CITY, sessionId: row.id })
    expect(text()).toContain('permission mode bypass')
    expect(text()).toContain('Ready for a message')
    expect(text()).toContain('<b>Done</b>')
    expect(text()).not.toContain('x end')
    await click(button('Show all'))
    expect(text()).toContain('x end')
  })

  it('sends a message with Ctrl+Enter, and interrupts only when asked to', async () => {
    const calls = await open({ look_at_session: look({ is_busy: true }) })
    await type(textarea(), 'Stop after this')
    await press(textarea(), 'Enter', { ctrlKey: true })
    await settle()
    expect(calls('write_to_session')).toEqual([{ cityPath: CITY, sessionId: row.id, message: 'Stop after this', interrupt: false }])
    expect(textarea().value).toBe('')
    await type(textarea(), 'Now')
    await click(document.querySelector('input[type=checkbox]')!)
    await click(button('Send'))
    expect(calls('write_to_session')[1]).toMatchObject({ message: 'Now', interrupt: true })
  })

  it.each([
    ['has_question', 'waits for an answer to its question'],
    ['closed', 'has ended'],
  ])('keeps the text when nothing was sent: %s', async (outcome, reason) => {
    await open({ look_at_session: look(), write_to_session: outcome })
    await type(textarea(), 'Hello')
    await click(button('Send'))
    expect(alert()).toContain(reason)
    expect(textarea().value).toBe('Hello')
  })

  it('leads to the question of the agent instead of a line to write in', async () => {
    await open({ look_at_session: look({}, { waiting_for: 'approval' }) })
    expect(document.querySelector('textarea')).toBeNull()
    await click(button('Answer in Needs you'))
    expect(hash().view).toBe('needs-you')
  })

  it('ends a conversation only after a question, and stays when that fails', async () => {
    const calls = await open({ look_at_session: look(), change_city: () => { throw 'session is busy' } })
    await chooseFrom('More for this session', 'End conversation…')
    expect(text()).toContain('cannot be opened again')
    await click(button('End conversation'))
    expect(calls('change_city')).toEqual([{ cityPath: CITY, change: { kind: 'close_session', id: row.id } }])
    expect(alert()).toContain('session is busy')
    expect(button('End conversation')).toBeTruthy()
  })
})

describe('the commands of a session', () => {
  const row = running.list_city_agents.agents.find(agent => agent.session)!.session!
  const looks = { session: row, model: null, effort: null, permission_mode: null, is_busy: false, screen: '>', turns: [], truncated: false, problems: [] }
  const preview = (args: Record<string, unknown>) => {
    const { command, args: values } = args.request as { command: string[]; args: string[][] }
    return { command: ['gc', ...command, ...values.flat()].join(' '), folder: CITY, host: null, risk: 'destructive', mode: command[1] === 'attach' ? 'terminal' : 'run', asks: true, notes: [], token: '1' }
  }

  it('starts a conversation over only after a question that says what is forgotten', async () => {
    const calls = await showCity('agents', { look_at_session: looks, preview_cli_command: preview, run_cli_command: { end: 'finished', exit_code: 0, stdout: '', stderr: '', truncated: false } })
    await click(button(`Look at the session of ${row.title}`))
    await chooseFrom('More for this session', 'Start over…')
    expect(text()).toContain('no longer knows what was said before')
    expect(text()).toContain(`gc session reset ${row.id}`)
    expect(calls('run_cli_command')).toEqual([])
  })

  it('opens the terminal of the agent', async () => {
    const calls = await showCity('agents', { preview_cli_command: preview, open_cli_in_terminal: null })
    await click(button(`Open the terminal of ${row.title}`))
    expect(text()).toContain(`gc session attach ${row.id}`)
    await click(button('Open terminal'))
    expect(calls('open_cli_in_terminal')).toHaveLength(1)
    expect(text()).toContain('The command is open in your terminal.')
  })
})

describe('mail', () => {
  const [message] = running.list_city_mail.messages

  it('is answered in the message', async () => {
    const calls = await showCity('mail')
    await type(textarea(), 'Yes, go on')
    await click(button('Send reply'))
    expect(calls('reply_to_city_mail')).toEqual([{ cityPath: CITY, mailId: message.bead.id, rig: message.rig, subject: message.subject, body: 'Yes, go on' }])
    expect(text()).toContain('Reply sent to mayor.')
    expect(textarea().value).toBe('')
  })

  it('keeps a reply that did not arrive', async () => {
    await showCity('mail', { reply_to_city_mail: () => { throw 'no answer' } })
    await type(textarea(), 'Yes')
    await click(button('Send reply'))
    expect(alert()).toContain('no answer')
    expect(textarea().value).toBe('Yes')
  })

  it('is marked as read and back', async () => {
    const calls = await showCity('mail')
    await click(button('Mark as read'))
    await click(button('Undo'))
    expect(calls('mark_city_mail').map(({ read }) => read)).toEqual([true, false])
  })

  it('goes only to agents that have a session', async () => {
    const calls = await showCity('mail')
    await click(button('Write a message'))
    const select = document.querySelector<HTMLSelectElement>('[role=dialog] select')!
    const names = [...select.options].slice(1).map(option => option.value)
    expect(names).toEqual(running.list_city_agents.agents.filter(agent => agent.session && !agent.housekeeping).map(agent => agent.name))
    await act(async () => { select.value = names[0]; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await type(document.querySelector<HTMLInputElement>('[role=dialog] input')!, 'Plan')
    await type(textarea(document.querySelector('[role=dialog]')!), 'What is next?')
    await click(button('Send message'))
    expect(calls('send_city_mail')).toEqual([{ cityPath: CITY, to: names[0], subject: 'Plan', body: 'What is next?' }])
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })
})

describe('orders', () => {
  const [hello] = running.list_city_orders.orders.filter(order => order.name === 'hello')
  const withHello = (more: object) => ({ list_order_arguments: () => [], list_city_orders: { ...running.list_city_orders, orders: [{ ...hello, ...more }] } })

  it('run by hand after a question, and show what the script wrote', async () => {
    const calls = await showCity('orders', { ...withHello({ formula: null }), run_city_order: { output: 'tidied 3 days', run: null, agent: null } })
    await click(button('Run now… hello'))
    expect(calls('run_city_order')).toEqual([])
    await click(button('Run now'))
    expect(calls('run_city_order')).toEqual([{ cityPath: CITY, name: 'hello', rig: null, isFormula: false, vars: {} }])
    expect(text()).toContain('hello has finished')
    expect(text()).toContain('tidied 3 days')
  })

  it('ask for their arguments and pass them on', async () => {
    const calls = await showCity('orders', {
      ...withHello({ formula: null }), run_city_order: { output: null, run: null, agent: null },
      list_order_arguments: () => [{ name: 'who', description: 'Who is greeted', required: true }],
    })
    await click(button('Run now… hello'))
    const dialog = document.querySelector('[role=dialog]')!
    expect(dialog.textContent).toContain('Who is greeted')
    expect(button('Run now')).toHaveProperty('disabled', true)
    await type(dialog.querySelector('input')!, 'Ada')
    await type(textarea(dialog), 'place')
    expect(alert()).toContain('name=value')
    expect(button('Run now')).toHaveProperty('disabled', true)
    await type(textarea(dialog), 'place=the port')
    expect(dialog.textContent).toContain('--var who=Ada')
    await click(button('Run now'))
    expect(calls('run_city_order')).toMatchObject([{ vars: { who: 'Ada', place: 'the port' } }])
  })

  it('show why a script failed', async () => {
    await showCity('orders', { ...withHello({ formula: null }), run_city_order: () => { throw 'cannot reach the depot' } })
    await click(button('Run now… hello'))
    await click(button('Run now'))
    expect(alert()).toContain('cannot reach the depot')
  })

  it('can be turned on again when they are off', async () => {
    const calls = await showCity('orders', withHello({ enabled: false }))
    expect(findButton('Run now… hello')).toBeUndefined()
    await chooseFrom('Actions for hello', 'Turn on…')
    await click(button('Turn on'))
    expect(calls('change_city')).toEqual([{ cityPath: CITY, change: { kind: 'enable_order', name: 'hello' } }])
  })
})

describe('a workflow run', () => {
  const bead = (id: string, title: string) => ({ id, title, status: null, issue_type: null, rig: null, project_path: null })
  const run = { bead: bead('al-9', 'Night tides'), formula: 'ship', status: 'active', target: 'alpha/worker', started_at: null, updated_at: null, error: null }
  const steps = [['Build', 'pending'], ['Design', 'completed']].map(([title, status]) => ({ bead: bead(title, title), status, assignee: null }))

  it('shows its steps when it is opened, and can be cancelled after a question', async () => {
    const calls = await showCity('overview', { list_city_runs: { ...running.list_city_runs, available: true, runs: [run], total: 1 }, look_at_run: { run, steps } })
    expect(calls('look_at_run')).toEqual([])
    await click(button('Steps of Night tides'))
    expect(document.querySelector('[aria-label="1 of 2 steps done"]')).not.toBeNull()
    await click(button('Cancel run… (Night tides)'))
    expect(text()).toContain('cancelled for good')
    await click(button('Cancel run'))
    expect(calls('change_city')).toEqual([{ cityPath: CITY, change: { kind: 'cancel_run', id: 'al-9' } }])
  })
})
