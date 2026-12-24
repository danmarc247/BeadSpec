import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { commands } from '../bindings'
import { createDispatcher, fail, type CommandHandlers } from './ipc'

type CommandName = keyof CommandHandlers

const names = Object.keys(commands) as CommandName[]

// Checked by `bun run typecheck`: a table that misses a command must not compile.
// @ts-expect-error every command in src/bindings.ts needs a handler
const incomplete: CommandHandlers = { listProjects: () => [] }
void incomplete

/** A table whose handlers only record what they were called with. */
function recordingHandlers(seen: Array<[string, unknown[]]>): CommandHandlers {
  return Object.fromEntries(
    names.map(name => [name, (...args: unknown[]) => { seen.push([name, args]); return null }]),
  ) as unknown as CommandHandlers
}

beforeEach(() => {
  vi.stubGlobal('window', new JSDOM('', { url: 'http://localhost/' }).window)
})

afterEach(() => {
  clearMocks()
  vi.unstubAllGlobals()
})

describe('createDispatcher', () => {
  it('routes every command in bindings.ts to its handler with arguments in signature order', async () => {
    const seen: Array<[string, unknown[]]> = []
    const dispatch = createDispatcher(recordingHandlers(seen))
    mockIPC((command, args) => dispatch(command, args as Record<string, unknown>))

    for (const name of names) {
      const command = commands[name] as (...args: unknown[]) => Promise<unknown>
      // The last parameter holds options for Tauri and is not sent.
      const args = Array.from({ length: command.length - 1 }, (_, i) => `${name}-${i}`)
      seen.length = 0
      await command(...args)
      expect(seen).toEqual([[name, args]])
    }
  })

  it('rejects an unknown command and reports it', async () => {
    const unknown: string[] = []
    const dispatch = createDispatcher(recordingHandlers([]), {}, command => unknown.push(command))

    await expect(dispatch('plugin:window|explode', {})).rejects.toBe('Command plugin:window|explode not found')
    expect(unknown).toEqual(['plugin:window|explode'])
  })

  it('surfaces a failing handler as the string error a Rust command returns', async () => {
    const handlers: CommandHandlers = { ...recordingHandlers([]), bdStale: () => fail('bd CLI not found') }
    const dispatch = createDispatcher(handlers)
    mockIPC((command, args) => dispatch(command, args as Record<string, unknown>))

    await expect(commands.bdStale('id')).resolves.toEqual({ status: 'error', error: 'bd CLI not found' })
  })

  it('prefers raw handlers for plugin commands', async () => {
    const dispatch = createDispatcher(recordingHandlers([]), { 'plugin:window|hide': () => 'hidden' })
    await expect(dispatch('plugin:window|hide', {})).resolves.toBe('hidden')
  })
})
