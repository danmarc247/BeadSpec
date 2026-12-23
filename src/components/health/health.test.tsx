// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, renderApp, settle, text, type Handlers } from '../../test/app'

afterEach(closeApp)

const answers: Handlers = {
  bd_doctor: () => '{"checks":[{"name":"Schema","status":"ok"}],"overall_ok":true}',
  bd_lint: () => '{"total":1,"issues":1,"results":[{"id":"harbor-1","title":"Tide tables","missing":["## Acceptance Criteria"]}]}',
  bd_stale: () => 'null',
  bd_orphans: () => '[]',
  bd_preflight: () => '[ ] Tests pass: run them',
}
const open = async (handlers: Handlers = {}, healthTab?: string) => {
  const app = await renderApp({ hash: { view: 'health', healthTab }, handlers: { ...answers, ...handlers } })
  await settle(5)
  return app
}
const check = (title: string) => [...document.querySelectorAll<HTMLElement>('[data-check]')].find(row => row.querySelector('h3')!.textContent === title)!

describe('the checks', () => {
  it('say in words what they found, and keep the raw answer on demand', async () => {
    await open()
    expect(text()).toContain('1 check found something to look at.')
    const lint = check('Complete descriptions')
    expect(lint.textContent).toContain('1 issue misses a section that Beads recommends.')
    expect(lint.textContent).toContain('Missing: Acceptance Criteria')
    const raw = lint.querySelector('details')!
    expect(raw.open).toBe(false)
    expect(raw.textContent).toContain('"results"')
    const page = document.querySelector('[data-tour=health-checks]')!.cloneNode(true) as HTMLElement
    page.querySelectorAll('details').forEach(details => details.remove())
    expect(page.textContent).not.toMatch(/exit|\{"/)
  })

  it('lead to the issue', async () => {
    const app = await open()
    await click(find('button', /Tide tables/, check('Complete descriptions')))
    expect(app.activeTab()).toBe('harbor-1')
  })

  it('show five findings first, and all of them on request', async () => {
    const results = Array.from({ length: 8 }, (_, i) => ({ id: `harbor-${i}`, title: `Issue ${i}`, missing: [] }))
    await open({ bd_lint: () => JSON.stringify({ results }) })
    const rows = () => check('Complete descriptions').querySelectorAll('li').length
    expect(rows()).toBe(5)
    await click(find('button', 'Show all 8'))
    expect(rows()).toBe(8)
  })

  it('go on when one of them fails, and run again', async () => {
    let fails = true
    const app = await open({ bd_doctor: () => { if (fails) throw 'boom'; return answers.bd_doctor({}) } })
    expect(check('Installation and database').textContent).toContain('This check could not run.')
    expect(check('Finished, but still open').textContent).toContain('No open issue is mentioned')
    fails = false
    await click(find('button', 'Check again'))
    await settle(5)
    expect(check('Installation and database').textContent).toContain('Beads and its database are in order.')
    expect(app.calls.filter(call => call.command === 'bd_doctor').length).toBeGreaterThan(1)
  })

  it('leave out commits and pull requests without the Git views', async () => {
    const app = await renderApp({
      hash: { view: 'health' }, handlers: answers,
      modules: { preset: 'pm', enableOpenSpec: true, enableGasCity: true, enableGitCodeViews: false },
    })
    await settle(5)
    expect(document.querySelectorAll('[data-check]').length).toBe(3)
    expect(app.calls.some(call => call.command === 'bd_preflight')).toBe(false)
  })

  it('say calmly that a check is not available, with the answer on demand', async () => {
    await open({ bd_doctor: () => { throw 'WSL command failed: \n{"code":"proxy.doctor.unsupported","reason":"unimplemented"}' } })
    const row = document.querySelector('[data-check=doctor]')!
    expect(row.textContent).toContain('Not available for this kind of database')
    expect(row.querySelector('[aria-label="Not available"]')).not.toBeNull()
    expect(row.querySelector('[aria-label="Problem"]')).toBeNull()
    expect(row.querySelector('details')!.open).toBe(false)
  })

  it('stop at once when bd is missing, and say what to do', async () => {
    const app = await open({ bd_doctor: () => { throw 'bd CLI not found — install Beads 1.3 or newer' } })
    expect(text()).toContain('The program bd is missing')
    expect(app.calls.some(call => call.command === 'bd_lint')).toBe(false)
    await click(find('button', 'Open tools'))
    expect(document.querySelector<HTMLElement>('[data-settings-section]')!.dataset.settingsSection).toBe('Tools & Updates')
  })
})

describe('a session', () => {
  it('shows what is known by name, and the raw data on demand', async () => {
    await open({
      list_session_snapshots: () => [{ id: 's1', name: 'auto-night', created_at: '2026-12-22T08:00:00Z', is_auto: true, metadata: '{"tasks":4,"agents":null}' }],
    }, 'sessions')
    await click(find('button', /^auto-night/))
    const panel = document.querySelector('[role=dialog]')!
    expect(panel.querySelector('dl')!.textContent).toContain('Tasks4')
    expect(panel.querySelector('dl')!.textContent).toContain('Automatically')
    const raw = panel.querySelector('details')!
    expect(raw.open).toBe(false)
    expect(raw.textContent).toContain('"tasks": 4')
  })
})
