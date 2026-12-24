// @vitest-environment jsdom
import { act } from 'react'
import { emit, listen } from '@tauri-apps/api/event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GasCityList } from '../../../bindings'
import { cleanupApps, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { ControlsContext } from '../control/controls'
import running from '../fixtures/running.json'
import { CityContext } from '../shared/cityContext'
import { useCityStream } from '../useCityStream'
import { ActivityTab } from './ActivityTab'

const { cities: [city], gc } = running.list_gas_cities as GasCityList
const context = { city, gc, dashboardUrl: null, project: null, consent: 'none' as const, allow: vi.fn(), openTab: vi.fn() }
const controls = { canChange: false, act: vi.fn(), openSession: vi.fn() }
const ACTIVITY = <CityContext.Provider value={context}><ControlsContext.Provider value={controls}><ActivityTab /></ControlsContext.Provider></CityContext.Provider>

afterEach(async () => {
  await cleanupApps()
  vi.useRealTimers()
})

describe('Gas City streams', () => {
  it('updates activity from its own subscription and stops it on close', async () => {
    const read = vi.fn(() => running.list_city_activity)
    let finish = () => {}
    const calls = mockCommands({
      list_city_activity: read,
      watch_city_stream: () => new Promise(resolve => { finish = () => resolve(null) }),
    })
    const app = await renderApp(ACTIVITY)
    await settle()
    const subscription = calls.find(call => call.command === 'watch_city_stream')?.args
    expect(subscription).toMatchObject({ cityPath: city.path, sessionId: null })
    const name = `city-stream-${subscription?.subscription}`
    const stop = vi.fn(finish)
    const remove = await listen(`${name}-stop`, stop)
    await act(() => emit('city-stream-unrelated'))
    expect(read).toHaveBeenCalledTimes(1)
    await act(() => emit(name))
    await settle()
    expect(read).toHaveBeenCalledTimes(2)
    expect(app.host.textContent).toContain('Live updates')
    await app.unmount()
    expect(stop).toHaveBeenCalledTimes(1)
    remove()
  })

  it('keeps scheduled activity reads when a supervisor lacks streams', async () => {
    vi.useFakeTimers()
    const read = vi.fn(() => running.list_city_activity)
    const watch = vi.fn(() => { throw 'unsupported' })
    mockCommands({ list_city_activity: read, watch_city_stream: watch })
    const app = await renderApp(ACTIVITY)
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(watch).toHaveBeenCalledTimes(1)
    expect(app.host.textContent).not.toContain('Live updates')
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('scopes session changes to the opened session and skips sleeping sessions', async () => {
    const refresh = vi.fn(async () => {})
    const watch = vi.fn(() => new Promise(() => {}))
    const calls = mockCommands({ watch_city_stream: watch })
    function Session({ live }: { live: boolean }) {
      useCityStream('abc', live, refresh)
      return null
    }
    const show = (live: boolean) => <CityContext.Provider value={context}><Session live={live} /></CityContext.Provider>
    const app = await renderApp(show(false))
    expect(watch).not.toHaveBeenCalled()
    await app.rerender(show(true))
    const subscription = calls.find(call => call.command === 'watch_city_stream')?.args
    expect(subscription).toMatchObject({ cityPath: city.path, sessionId: 'abc' })
    const name = `city-stream-${subscription?.subscription}`
    await act(() => emit(name))
    expect(refresh).toHaveBeenCalledTimes(1)
    await app.rerender(show(false))
    await act(() => emit(name))
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
