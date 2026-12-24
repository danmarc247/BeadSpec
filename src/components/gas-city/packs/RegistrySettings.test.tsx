// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, type } from '../../../test/renderApp'
import { RegistrySettings } from './RegistrySettings'

afterEach(cleanupApps)

async function show() {
  const calls = mockCommands({
    list_pack_registries: () => [{ name: 'team', source: 'https://example.org/registry.toml' }],
    change_pack_registry: () => null,
    submit_pack_publish: () => 'Submitted publish request 1',
    preview_pack_publish: () => 'Dry run: publish request was not submitted.',
  })
  const { host } = await renderApp(<RegistrySettings />)
  await click(host.querySelector('summary')!)
  const field = (label: string) => [...host.querySelectorAll('label')].find(el => el.textContent === label)!.control as HTMLInputElement
  const changes = () => calls.filter(call => call.command === 'change_pack_registry')
  return { calls, changes, host, field }
}

describe('local pack registries', () => {
  it('requires explicit load and a separate confirmation for each registry change', async () => {
    const { calls, changes, field, host } = await show()
    expect(calls).toEqual([])
    await click(button('Show local registries'))
    expect(host.textContent).toContain('https://example.org/registry.toml')
    await type(field('Registry name'), 'other')
    await type(field('Catalogue address'), 'https://other.example.org')
    await click(button('Add registry…'))
    expect(changes()).toEqual([])
    expect(host.textContent).toContain('without fetching')
    await click(button('Confirm registration'))
    expect(changes()[0].args).toEqual({ name: 'other', source: 'https://other.example.org' })
    await click(button('Remove registry team'))
    await click(button('Cancel'))
    expect(changes()).toHaveLength(1)
    await click(button('Remove registry team'))
    await click(button('Confirm removal'))
    expect(changes()[1].args).toEqual({ name: 'team', source: null })
  })

  it('submits only after review and a separate confirmation', async () => {
    const { calls, field, host } = await show()
    await type(field('Pack folder'), '/work/pack')
    await click(button('Preview request'))
    await click(button('Submit request…'))
    await click(button('Cancel'))
    expect(calls).toHaveLength(1)
    await click(button('Submit request…'))
    await click(button('Confirm submission'))
    expect(calls[1].args).toEqual({ path: '/work/pack', reviewed: 'Dry run: publish request was not submitted.' })
    expect(host.textContent).toContain('Submitted publish request 1')
  })

  it('previews without submitting and clears the result when the folder changes', async () => {
    const { calls, field, host } = await show()
    await type(field('Pack folder'), '/work/my pack')
    await click(button('Preview request'))
    expect(calls).toEqual([{ command: 'preview_pack_publish', args: { path: '/work/my pack' } }])
    expect(host.textContent).toContain('not submitted')
    await type(field('Pack folder'), '/work/other')
    expect(host.textContent).not.toContain('not submitted')
  })
})
