import { expect, it } from 'vitest'
import { countRunning, useRunningCommands } from './runningCommands'

it('signals only lost write answers, with no replay or change to the result', async () => {
  const before = useRunningCommands.getState().lostAnswers
  const timeout = { status: 'error', error: 'OpenSpec did not answer within two minutes' }
  let writes = 0
  const commands = countRunning({
    read: async () => timeout,
    write: async () => { writes++; return timeout },
    disconnected: async () => { throw new Error('bd timed out') },
    refused: async () => ({ status: 'error', error: 'missing title' }),
  }, { write: 'Saving', disconnected: 'Editing', refused: 'Creating' })
  await commands.read()
  await commands.refused()
  expect(useRunningCommands.getState().lostAnswers).toBe(before)
  expect(await commands.write()).toBe(timeout)
  expect(writes).toBe(1)
  await expect(commands.disconnected()).rejects.toThrow('bd timed out')
  expect(useRunningCommands.getState()).toMatchObject({ running: [], lostAnswers: before + 2 })
})
