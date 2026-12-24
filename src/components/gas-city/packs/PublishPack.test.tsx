// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { PublishRequest } from '../../../bindings'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { PublishPack } from './PublishPack'

afterEach(cleanupApps)

const REQUEST: PublishRequest = {
  id: 'r1', name: 'harbor/tool', version: '1.0.0', status: 'pending', next_step: 'respond_to_feedback', repository: 'harbor/tools', commit: 'abc', reason: null, validation_error: null, unread: true, updated_at: null, comments: [],
}

async function show(account: () => unknown = () => ({ handle: 'harbor', requests: [REQUEST], unread: 1, problem: null })) {
  const calls = mockCommands({
    submit_pack_publish: () => 'Submitted publish request 1',
    preview_pack_publish: () => 'Dry run: publish request was not submitted.',
    get_registry_account: account,
    get_publish_request: () => ({ ...REQUEST, validation_error: 'no license', comments: [{ author: 'registry', text: 'Add a license', at: null }] }),
  })
  const { host } = await renderApp(<PublishPack />)
  const field = (label: string) => [...host.querySelectorAll('label')].find(el => el.firstChild?.textContent === label || el.querySelector('span')?.firstChild?.textContent === label)!.control as HTMLInputElement
  return { calls, host, field }
}
const plain = { path: '/work/pack', name: null, version: null, revision: null, description: null, registry_url: null, allow_unscoped_name: false, validate: true }

describe('publishing a pack', () => {
  it('submits only after review and a separate confirmation', async () => {
    const { calls, field, host } = await show()
    await type(field('Pack folder'), '/work/pack')
    await click(button('Preview request'))
    await click(button('Submit request…'))
    await click(button('Cancel'))
    expect(calls).toEqual([{ command: 'preview_pack_publish', args: { options: plain } }])
    await click(button('Submit request…'))
    await click(button('Confirm submission'))
    expect(calls[1]).toEqual({ command: 'submit_pack_publish', args: { options: plain, reviewed: 'Dry run: publish request was not submitted.' } })
    expect(host.textContent).toContain('Submitted publish request 1')
  })

  it('sends every option, and asks for a new preview after a change', async () => {
    const { calls, field, host } = await show()
    await type(field('Pack folder'), '/work/pack')
    await type(field('Pack name'), 'harbor/tool')
    await type(field('Version'), '1.0.0')
    await type(field('Label of the release'), 'v1')
    await type(field('Description of the release'), 'First')
    await type(field('Address of the registry'), 'https://registry.example.org')
    await click(field('Let the registry check the request at once'))
    await click(field('Allow a name without the GitHub owner'))
    await click(button('Preview request'))
    expect(calls[0].args).toEqual({ options: {
      path: '/work/pack', name: 'harbor/tool', version: '1.0.0', revision: 'v1', description: 'First', registry_url: 'https://registry.example.org', allow_unscoped_name: true, validate: false,
    } })
    expect(host.textContent).toContain('not submitted')
    await type(field('Version'), '1.0.1')
    expect(host.textContent).not.toContain('was not submitted')
  })
})

describe('the account at the registry', () => {
  it('is only asked for after a click, and shows what a request needs', async () => {
    const { calls, host } = await show()
    expect(calls).toHaveLength(0)
    await click(button('Show account and requests'))
    await settle()
    expect(host.textContent).toContain('Signed in as @harbor.')
    expect(host.textContent).toContain('One request has news.')
    const request = host.querySelector<HTMLDetailsElement>('[aria-label="Publish requests"] details')!
    expect(request.textContent).toContain('harbor/tool 1.0.0Your answer is needed')
    await act(async () => { request.open = true; request.dispatchEvent(new Event('toggle')) })
    await settle()
    expect(calls[1]).toEqual({ command: 'get_publish_request', args: { id: 'r1', registry: null } })
    expect(request.textContent).toContain('Result of the check: no license')
    expect(request.textContent).toContain('Add a license')
  })

  it('says why there is no account', async () => {
    const { host } = await show(() => ({ handle: null, requests: [], unread: 0, problem: 'not logged in' }))
    await click(button('Show account and requests'))
    await settle()
    expect(host.textContent).toContain('Not signed in.')
    expect(host.textContent).toContain('Answer of Gas City: not logged in')
    expect(button('Sign in…')).toBeTruthy()
  })
})
