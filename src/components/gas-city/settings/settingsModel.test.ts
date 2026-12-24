import { describe, expect, it } from 'vitest'
import type { CitySetting, SettingOrigin } from '../../../bindings'
import { changedValues, findOrigins, presetOf, setFirst, wordsFor } from './settingsModel'

const setting = (part: Partial<CitySetting>): CitySetting => ({ key: 'a', label: 'A', help: '', kind: 'text', choices: [], preset: null, value: null, file: null, ...part })

describe('changedValues', () => {
  it('sends only what differs, and null for an emptied field', () => {
    const settings = [setting({ key: 'a', value: '60s' }), setting({ key: 'b', value: 'x' }), setting({ key: 'c' }), setting({ key: 'd', value: 'same' })]
    expect(changedValues(settings, { a: ' 90s ', b: '', c: '', d: ' same ' })).toEqual([{ key: 'a', value: '90s' }, { key: 'b', value: null }])
  })

  it('compares lists by their lines', () => {
    const list = setting({ key: 'args', kind: 'list', value: 'one\ntwo' })
    expect(changedValues([list], { args: 'one\n\n two \n' })).toEqual([])
    expect(changedValues([list], { args: 'two' })).toEqual([{ key: 'args', value: 'two' }])
  })

  it('takes out single environment variables by name', () => {
    const env = setting({ key: 'env', kind: 'names', value: 'TOKEN\nMODE' })
    expect(changedValues([env], { env: 'MODE' })).toEqual([{ key: 'env.TOKEN', value: null }])
  })
})

it('shows values and presets in words', () => {
  const runtime = setting({ kind: 'program', choices: [{ value: '', label: 'tmux on this computer' }, { value: 'k8s', label: 'Kubernetes' }] })
  expect([wordsFor(runtime, 'k8s'), wordsFor(runtime, 'exec:/x'), presetOf(runtime)]).toEqual(['Kubernetes', 'exec:/x', 'tmux on this computer'])
  expect([presetOf(setting({ kind: 'switch', preset: 'true' })), presetOf(setting({}))]).toEqual(['On', null])
})

it('puts settings with a value first', () => {
  expect(setFirst([setting({ key: 'a' }), setting({ key: 'b', value: '1' })]).map(({ key }) => key)).toEqual(['b', 'a'])
})

it('finds origins by name, setting, value and file', () => {
  const origin: SettingOrigin = {
    kind: 'agent', name: 'tide.reviewer', from: 'tide',
    values: [{ key: 'provider', value: 'claude', from: 'tide', patched: false }, { key: 'idle_timeout', value: '1h', from: 'city.toml', patched: true }],
  }
  expect(findOrigins([origin], 'reviewer idle')[0].values.map(({ key }) => key)).toEqual(['idle_timeout'])
  expect(findOrigins([origin], 'city.toml')[0].values).toHaveLength(1)
  expect(findOrigins([origin], 'mayor')).toEqual([])
  expect(findOrigins([origin], '')).toEqual([origin])
})
