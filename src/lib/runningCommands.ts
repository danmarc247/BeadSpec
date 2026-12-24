import { create } from 'zustand'

/** Commands under way that change something, by what they do. A restart would interrupt them. */
export const useRunningCommands = create<{ running: readonly string[]; lostAnswers: number }>()(() => ({ running: [], lostAnswers: 0 }))

function checkAnswer(error: unknown) {
  const message = error instanceof Error ? error.message : error
  if (typeof message === 'string' && /\btimed? ?out\b|outcome (?:may be|is) uncertain|did not answer within/i.test(message)) {
    useRunningCommands.setState(({ lostAnswers }) => ({ lostAnswers: lostAnswers + 1 }))
  }
}

/** Counts the command as running until it answers or fails. */
async function during<T>(work: string, command: () => Promise<T>): Promise<T> {
  useRunningCommands.setState(({ running }) => ({ running: [...running, work] }))
  try {
    const answer = await command()
    // Tauri returns a typed error for Rust failures and rejects on transport errors.
    if (answer && typeof answer === 'object' && 'status' in answer && answer.status === 'error' && 'error' in answer) checkAnswer(answer.error)
    return answer
  } catch (error) {
    checkAnswer(error)
    throw error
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
