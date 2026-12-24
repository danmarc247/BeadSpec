// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { RemoteCities } from './RemoteCities'

const context = { key: 'saved-key', city: 'east', name: 'production', origin: 'https://remote.example', blocked: null, read_only: false }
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
      list_remote_cities: () => [{ ...context, read_only: true }, { ...context, key: 'b', name: 'unavailable', blocked: 'Requires special settings' }],
      read_remote_city: () => status,
    })
    await renderApp(<RemoteCities />)
    await click(button('Saved contexts'))
    expect(document.querySelector('[aria-label="unavailable"] button')).toBeNull()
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
