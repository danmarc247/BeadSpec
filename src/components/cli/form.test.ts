import { describe, expect, it } from 'vitest'
import type { CliCommand, CliFlag } from '../../bindings'
import { missing, readable, riskOf, toRequest } from './form'

const flag = (name: string, kind: CliFlag['kind'], many = false): CliFlag => ({ name, kind, many, short: null, value_name: null, default: null, help: '', risk: null, mode: null, choices: [] })
const command: CliCommand = {
  path: ['mail', 'send'], group: 'Mail', title: 'Send', description: '', usage: '', examples: [], risk: 'change', mode: 'run', why: '', scope: 'project',
  json: false, passthrough: false, files_only: false, view: null, note: null, secret_flags: [], needs: [],
  args: [{ name: 'to', required: true, many: false }, { name: 'ids', required: false, many: true }],
  flags: [flag('all', 'switch'), flag('message', 'text'), flag('include', 'text', true)],
}
const place = { projectPath: '/p', cityPath: '/c', rig: '' }

describe('the form of a command', () => {
  it('sends one value per line only where several are allowed', () => {
    const draft = { args: { to: 'mayor', ids: 'a\n\n b ' }, flags: { all: 'true', message: 'one\ntwo', include: 'x\ny' } }
    expect(toRequest('gc', command, draft, place)).toEqual({
      program: 'gc', command: ['mail', 'send'], args: [['mayor'], ['a', 'b']],
      flags: [{ name: 'all', values: [] }, { name: 'message', values: ['one\ntwo'] }, { name: 'include', values: ['x', 'y'] }],
      project_path: '/p', city_path: '/c', context: null, rig: null, terminal: false,
    })
  })
  it('leaves out what is empty and can switch a flag off', () => {
    expect(toRequest('gc', command, { args: {}, flags: { all: 'false', message: '' } }, place).flags).toEqual([{ name: 'all', values: ['false'] }])
    expect(missing(command, { args: { ids: 'x' }, flags: {} })).toBe('Enter or choose “To” first.')
    expect(missing(command, { args: { to: 'x' }, flags: {} })).toBeNull()
  })
  it('asks for one of each group, unless a terminal can ask', () => {
    const needy = { ...command, needs: [['ids', '--all'], ['--message']] }
    const draft = (ids: string, flags: Record<string, string>) => ({ args: { to: 'x', ids }, flags })
    expect(missing(needy, draft('', { all: 'false' }))).toBe('Enter or choose “Ids” or “All” and “Message” first.')
    expect(missing(needy, draft('', {}), true)).toBeNull()
    expect(missing(needy, draft('', { all: 'true', message: 'm' }))).toBeNull()
    expect(missing(needy, draft('a', { message: 'm' }))).toBeNull()
  })
  it('counts the worst option in use as its risk, and a safer one only alone', () => {
    const risky: CliCommand = { ...command, flags: [{ ...flag('dry-run', 'switch'), risk: 'read' }, { ...flag('force', 'switch'), risk: 'destructive' }] }
    const risk = (flags: Record<string, string>, of = risky, args = {}) => riskOf(of, { args, flags })
    expect(risk({})).toBe('change')
    expect(risk({ 'dry-run': 'true' })).toBe('read')
    expect(risk({ 'dry-run': 'false' })).toBe('change')
    expect(risk({ 'dry-run': 'true', force: 'true' })).toBe('destructive')
    const script: CliCommand = { ...risky, scope: 'pack', risk: 'read' }
    expect(risk({}, script)).toBe('read')
    expect(risk({}, script, { to: 'x' })).toBe('destructive')
  })
  it('formats JSON and lines of JSON, and nothing else', () => {
    expect(readable('{"a":1}')).toBe('{\n  "a": 1\n}')
    expect(readable('{"a":1}\n{"b":2}')).toBe('{\n  "a": 1\n}\n{\n  "b": 2\n}')
    expect(readable('plain\ntext')).toBe('plain\ntext')
    expect(readable('{"a":1}\n{broken')).toBe('{"a":1}\n{broken')
  })
})
