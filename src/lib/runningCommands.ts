import { create } from 'zustand'

/** Commands under way that change something, by what they do. A restart would interrupt them. */
export const useRunningCommands = create<{ running: readonly string[] }>()(() => ({ running: [] }))

/** Counts the command as running until it answers or fails. */
async function during<T>(work: string, command: () => Promise<T>): Promise<T> {
  useRunningCommands.setState(({ running }) => ({ running: [...running, work] }))
  try {
    return await command()
  } finally {
    useRunningCommands.setState(({ running }) => {
      const index = running.indexOf(work)
      return { running: running.filter((_, i) => i !== index) }
    })
  }
}

type Table<Name extends string> = Record<Name, (...args: never[]) => Promise<unknown>>

/** The same commands. Those that `works` names are counted while they run. */
export function countRunning<Name extends string, Commands extends Table<Name>>(commands: Commands, works: Partial<Record<Name, string>>): Commands {
  const counted = (Object.entries(works) as Array<[Name, string]>).map(([name, work]) => {
    const command = commands[name] as unknown as (...args: unknown[]) => Promise<unknown>
    return [name, (...args: unknown[]) => during(work, () => command(...args))]
  })
  return { ...commands, ...Object.fromEntries(counted) }
}
