// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import gc from '../../../../src-tauri/src/cli/gc.json'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { RemoteCities } from './RemoteCities'

const context = { key: 'saved-key', city: 'east', name: 'production', origin: 'https://remote.example', blocked: null, default: false, insecure: false, helper: null, read_only: false }
const status = { agents: 2, running: 1, rigs: 3, paused: false, partial: false }

afterEach(cleanupApps)

describe('remote Gas City contexts', () => {
  it('only contacts the selected city on request and asks before a mutation', async () => {
    let paused = false
    const calls = mockCommands({
      list_remote_cities: () => [context],
      read_remote_city: () => ({ ...status, paused }),
      pause_remote_city: () => { paused = true; return null },
    })
    await renderApp(<RemoteCities />)
    expect(calls).toEqual([])
    await click(button('Saved contexts'))
    expect(calls.map(call => call.command)).toEqual(['list_remote_cities'])
    await click(button('Check status'))
    expect(calls[1].args).toEqual({ key: context.key })
    expect(document.body.textContent).toContain('1 of 2 agents running')
    await click(button('Pause remote city…'))
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('production · https://remote.example')
    await click(button('Cancel'))
    expect(paused).toBe(false)
    await click(button('Pause remote city…'))
    await click(button('Pause'))
    await settle()
    expect(calls.find(call => call.command === 'pause_remote_city')?.args).toEqual({ key: context.key, paused: true })
    expect(button('Resume remote city…')).toBeTruthy()
  })

  it('never offers writes to grant contexts or reads to blocked contexts', async () => {
    const calls = mockCommands({
      list_remote_cities: () => [{ ...context, read_only: true }, { ...context, key: 'b', name: 'unavailable', blocked: 'proxy_url: BeadSpec+ does not support this setting.' }],
      read_remote_city: () => status,
    })
    await renderApp(<RemoteCities />)
    await click(button('Saved contexts'))
    const blocked = document.querySelector('[aria-label="unavailable"]')!
    expect(blocked.textContent).toContain('proxy_url')
    expect(blocked.textContent).not.toContain('Check status')
    await click(button('Check status'))
    expect(document.body.textContent).toContain('Read only')
    expect(findButton('Pause remote city…')).toBeUndefined()
    expect(calls.some(call => call.command === 'pause_remote_city')).toBe(false)
  })
})

it('requires explicit approval for each credential operation and avoids automatic helper refresh', async () => {
  const calls = mockCommands({
    list_remote_cities: () => [{ ...context, helper: '/opt/credential' }],
    access_remote_city: ({ paused }) => paused === null ? status : null,
  })
  await renderApp(<RemoteCities />)
  await click(button('Saved contexts'))
  await click(button('Check status'))
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('/opt/credential')
  await click(button('Cancel'))
  expect(calls.map(call => call.command)).toEqual(['list_remote_cities'])
  await click(button('Check status'))
  await click(button('Run helper and check'))
  await click(button('Pause remote city…'))
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('/opt/credential')
  await click(button('Pause'))
  await settle()
  expect(calls.filter(c => c.command === 'access_remote_city').map(c => c.args)).toEqual([
    { key: context.key, paused: null }, { key: context.key, paused: true },
  ])
  expect(findButton('Pause remote city…')).toBeUndefined()
})

it('requests a grant only for the confirmed write', async () => {
  const calls = mockCommands({
    list_remote_cities: () => [{ ...context, helper: '/opt/signer', read_only: true }],
    read_remote_city: () => status,
    access_remote_city: () => null,
  })
  await renderApp(<RemoteCities />)
  await click(button('Saved contexts'))
  await click(button('Check status'))
  await click(button('Pause remote city…'))
  expect(calls.some(c => c.command === 'access_remote_city')).toBe(false)
  await click(button('Pause'))
  expect(calls.filter(c => c.command === 'access_remote_city').map(c => c.args)).toEqual([{ key: context.key, paused: true }])
})

describe('the list of contexts', () => {
  const dialog = () => document.querySelector('[role=dialog]')
  const preview = { command: 'gc context', folder: '/home', host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't' }
  const handlers = { list_cli_commands: () => gc, preview_cli_command: () => preview }

  it('adds a context with only the fields for its sign-in', async () => {
    const calls = mockCommands({ ...handlers, list_remote_cities: () => [] })
    await renderApp(<RemoteCities />)
    await click(button('Saved contexts'))
    await click(button('Add a remote city…'))
    await settle()
    expect([...dialog()!.querySelectorAll('label')].map(label => label.textContent)).toEqual(['Name', 'City', 'Url (needed)'])
    await click(button('Cancel'))

    const select = document.querySelector('select')!
    select.value = 'credential'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await click(document.querySelector('input[type=checkbox]')!)
    await click(button('Add a remote city…'))
    await settle()
    expect(dialog()!.textContent).toContain('do not write a token')
    expect(dialog()!.textContent).toContain('pretend to be the city')
    for (const name of ['credential-command', 'ca-file', 'tls-server-name', 'timeout', 'insecure-skip-verify']) expect(dialog()!.textContent).toContain(`--${name}`)
    expect(dialog()!.textContent).not.toContain('--grant-command')
    const field = (end: string) => dialog()!.querySelector<HTMLInputElement>(`input[id$="-${end}"]`)!
    await type(field('arg-name'), 'east')
    await type(field('url'), 'https://east.example')
    await click(button('Review…'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args.request).toMatchObject({
      program: 'gc', command: ['context', 'add'], args: [['east']], flags: [{ name: 'url', values: ['https://east.example'] }], project_path: null, city_path: null,
    })
  })

  it('changes the default and removes a context, after a question', async () => {
    const calls = mockCommands({ ...handlers, list_remote_cities: () => [context, { ...context, key: 'b', name: 'spare', default: true, insecure: true }] })
    await renderApp(<RemoteCities />)
    await click(button('Saved contexts'))
    const spare = document.querySelector('[aria-label="spare"]')!
    expect(spare.textContent).toContain('Default')
    expect(spare.textContent).toContain('Certificate not checked')
    expect(spare.textContent).not.toContain('Make default')
    await click(button('Make default…'))
    await settle()
    expect(dialog()!.textContent).toContain('coding agents')
    await click(button('Cancel'))
    await click([...spare.querySelectorAll('button')].find(other => other.textContent === 'Remove…')!)
    await settle()
    expect(dialog()!.textContent).toContain('Afterwards there is no default')
    expect(calls.filter(call => call.command === 'preview_cli_command').map(call => call.args.request)).toMatchObject([
      { command: ['context', 'use'], args: [['production']] }, { command: ['context', 'remove'], args: [['spare']] },
    ])
  })
})
