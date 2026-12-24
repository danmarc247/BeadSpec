// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CityDoctor, CityTrace, DoctorCheck, SectionInfo } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, field, findButton, pick, settle } from '../../../test/renderApp'
import { showCity } from '../../../test/showCity'
import running from '../fixtures/running.json'
import stopped from '../fixtures/stopped.json'

const CITY = '/work/demo-city'
const text = () => document.body.textContent ?? ''
const info = running.list_city_mail.info as SectionInfo
const preview = { command: 'gc …', folder: null, host: null, risk: 'destructive', mode: 'run', asks: true, notes: [], token: 't' }
const cli = { preview_cli_command: preview, run_cli_command: { end: 'finished', exit_code: 0, output: 'Done', truncated: false } }
const last = (calls: Record<string, unknown>[]) => calls[calls.length - 1]
const list = (label: string) => document.querySelector(`ul[aria-label="${label}"]`)?.textContent ?? ''

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
})
afterEach(async () => { await cleanupApps(); vi.useRealTimers() })

describe('the doctor', () => {
  const check = (name: string, status: DoctorCheck['status'], message: string): DoctorCheck => ({ name, status, message, hint: status === 'ok' ? null : 'Run git init', details: [] })
  const all = [check('rig:beta:git', 'error', 'No repository'), check('leftovers', 'warning', 'Two old sessions'), check('city-config', 'ok', 'Valid')]
  const doctor = (checks: DoctorCheck[]): CityDoctor => ({ info, passed: checks.filter(({ status }) => status === 'ok').length, checks })

  it('runs in a city that is off, only after a click, and repeats one check', async () => {
    let fixed = false
    const answer = ({ checks }: Record<string, unknown>) => doctor((checks as string[]).length === 0 ? all : [check('leftovers', fixed ? 'ok' : 'warning', fixed ? 'None left' : 'Two old sessions')])
    const calls = await showCity('health', { check_city: answer, ...cli }, stopped)
    expect(text()).toContain('those are scripts that run on this computer with your rights')
    expect(calls('check_city')).toEqual([])
    await click(button('Run all checks'))
    expect(calls('check_city')).toEqual([{ cityPath: CITY, checks: [] }])
    expect(list('Problems')).toContain('rig:beta:git')
    expect(list('Problems')).toContain('Advice of Gas City: Run git init')
    expect(list('Problems')).not.toContain('city-config')
    expect(text()).toContain('Checks without a problem (1)')
    fixed = true
    await click(button('Check again (leftovers)'))
    expect(last(calls('check_city'))).toEqual({ cityPath: CITY, checks: ['leftovers'] })
    expect(list('Problems')).not.toContain('leftovers')
    expect(list('Problems')).toContain('rig:beta:git')
  })

  it('repairs one check after a question, then checks it again', async () => {
    const calls = await showCity('health', { check_city: doctor(all), ...cli }, stopped)
    await click(button('Run all checks'))
    await click(button('Repair… (leftovers)'))
    await settle()
    expect(text()).toContain('overwrite settings and delete files')
    expect(last(calls('preview_cli_command')).request).toMatchObject({ command: ['doctor'], city_path: CITY, flags: expect.arrayContaining([{ name: 'fix', values: [] }, { name: 'check', values: ['leftovers'] }]) })
    expect(calls('run_cli_command')).toEqual([])
    await click(button('Run command'))
    await settle()
    expect(last(calls('check_city'))).toEqual({ cityPath: CITY, checks: ['leftovers'] })
  })

  it('says what went wrong', async () => {
    await showCity('health', { check_city: () => { throw new Error('gc did not answer') } }, stopped)
    await click(button('Run all checks'))
    expect(document.querySelector('[role=alert]')?.textContent).toContain('gc did not answer')
  })

  it('shows where data is kept', async () => {
    const calls = await showCity('health', { ...cli }, stopped)
    await click(button('Show where data is kept'))
    await settle()
    expect(last(calls('preview_cli_command')).request).toMatchObject({ command: ['storage', 'status'] })
  })
})

describe('the trace', () => {
  const trace: CityTrace = {
    info, total: 2, kinds: [{ name: 'decision', count: 2 }], reasons: [{ name: 'no_demand', count: 1 }, { name: 'wake', count: 1 }],
    traced: [{ agent: 'alpha/worker', is_automatic: false, level: 'detail', ends_at: '2026-12-24T10:15:00Z' }],
    records: [{ at: '2026-12-24T10:00:00Z', kind: 'decision', agent: 'alpha/worker', session: null, reason: 'no_demand', outcome: 'no_change' }],
  }
  const open = async () => {
    const calls = await showCity('health', { read_city_trace: trace, ...cli }, stopped)
    await click(button('Trace'))
    return calls
  }

  it('filters by time and reason', async () => {
    const calls = await open()
    expect(calls('read_city_trace')).toEqual([{ cityPath: CITY, filter: { since: '15m', agent: null, kind: 'decision', reason: null } }])
    expect(list('Trace')).toContain('no demand, no change')
    expect(text()).toContain('The newest 1 of 2 are shown.')
    await pick(field<HTMLSelectElement>('Time'), '1h')
    await settle()
    await pick(field<HTMLSelectElement>('Reason'), 'wake')
    await settle()
    expect(last(calls('read_city_trace'))).toEqual({ cityPath: CITY, filter: { since: '1h', agent: null, kind: 'decision', reason: 'wake' } })
  })

  it('starts with an end and stops', async () => {
    const calls = await open()
    await pick(field<HTMLSelectElement>('For'), '1h')
    await click(button('Start tracing…'))
    await settle()
    expect(last(calls('preview_cli_command')).request).toMatchObject({ command: ['trace', 'start'], flags: expect.arrayContaining([{ name: 'template', values: ['alpha/worker'] }, { name: 'for', values: ['1h'] }]) })
    await click(button('Cancel'))
    await click(button('Stop tracing… (alpha/worker)'))
    await settle()
    expect(last(calls('preview_cli_command')).request).toMatchObject({ command: ['trace', 'stop'], flags: [{ name: 'template', values: ['alpha/worker'] }] })
  })
})

describe('the services', () => {
  const services = (cells: string[][]) => ({ read_city_report: { info, truncated: false, rows: [{ cells }] }, ...cli })

  it('opens the address and checks a service', async () => {
    const opened = vi.fn(() => null)
    const calls = await showCity('health', { ...services([['service_name', 'mailbox'], ['state', 'ready'], ['address', 'http://127.0.0.1:8372/v0/city/demo-city/svc/mailbox']]), 'plugin:opener|open_url': opened })
    await click(button('Services'))
    await click(button('Open the address (mailbox)'))
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ url: 'http://127.0.0.1:8372/v0/city/demo-city/svc/mailbox' }))
    await click(button('Check service (mailbox)'))
    await settle()
    expect(last(calls('preview_cli_command')).request).toMatchObject({ command: ['service', 'doctor'], args: [['mailbox']] })
  })

  it('has no button for a service without an address', async () => {
    await showCity('health', services([['service_name', 'mailbox'], ['state', 'ready']]))
    await click(button('Services'))
    expect(text()).toContain('mailbox')
    expect(findButton('Open the address (mailbox)')).toBeUndefined()
  })
})
