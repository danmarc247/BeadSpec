// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { PackCatalogue, PackRegistry } from '../../../bindings'
import { button, cleanupApps, click, mockCommands, renderApp, type } from '../../../test/renderApp'
import { RegistrySettings } from './RegistrySettings'

afterEach(cleanupApps)

const registry = (entry: Partial<PackRegistry>): PackRegistry =>
  ({ name: 'team', source: 'https://example.org/registry.toml', preset: false, count: 2, read_at: new Date().toISOString(), problem: null, ...entry })
const catalogue = (registries: PackRegistry[]): PackCatalogue => ({ packs: [], read_at: null, problem: null, registries, registries_problem: null })

async function show(registries = [registry({})], change: () => unknown = () => null) {
  const calls = mockCommands({ change_pack_registry: change })
  const { host } = await renderApp(<RegistrySettings catalogue={catalogue(registries)} />)
  const field = (label: string) => [...host.querySelectorAll('label')].find(el => el.textContent === label)!.control as HTMLInputElement
  return { calls: () => calls.filter(call => call.command === 'change_pack_registry').map(call => call.args), host, field }
}

describe('the registries of this computer', () => {
  it('lists each one with its state and never a secret address', async () => {
    const { host } = await show([
      registry({}),
      registry({ name: 'main', preset: true, count: 0, read_at: null }),
      registry({ name: 'hidden', source: null, count: 0, read_at: null, problem: 'There is no connection to the registry' }),
    ])
    const entries = [...host.querySelectorAll('[aria-label="Registries"] li')].map(entry => entry.textContent)
    expect(entries).toHaveLength(4)
    expect(entries[1]).toContain('2 packs, read')
    expect(entries[2]).toContain('The preset of Gas City')
    expect(entries[3]).toContain('it contains access data')
    expect(entries[3]).toContain('There is no connection to the registry')
  })

  it('checks a new registry before it is saved, and can skip the check only after a failure', async () => {
    let fails = true
    const { calls, field, host } = await show(undefined, () => { if (fails) throw new Error('The list cannot be used: HTTP 404'); return null })
    await type(field('Registry name'), 'other')
    await type(field('Address'), 'https://other.example.org')
    expect(host.textContent).not.toContain('Save without a check')
    await click(button('Check and add'))
    expect(calls()).toEqual([{ name: 'other', source: 'https://other.example.org', check: true }])
    expect(host.textContent).toContain('HTTP 404 Nothing was saved.')
    fails = false
    await click(button('Save without a check'))
    expect(calls()[1]).toEqual({ name: 'other', source: 'https://other.example.org', check: false })
    expect(field('Registry name').value).toBe('')
  })

  it('removes a registry only after a question, and refuses a name twice', async () => {
    const { calls, field, host } = await show()
    await click(button('Remove registry team'))
    await click(button('Cancel'))
    expect(calls()).toEqual([])
    await click(button('Remove registry team'))
    await click(button('Remove'))
    expect(calls()).toEqual([{ name: 'team', source: null, check: false }])
    await type(field('Registry name'), 'team')
    expect(host.textContent).toContain('This name is in use.')
  })
})
