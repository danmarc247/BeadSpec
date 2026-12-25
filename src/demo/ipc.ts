import { commands, type CassError, type EditorError, type GitnexusError, type LocationProblem, type TraceError, type TrackerError, type UpdateProblem } from '../bindings'

type Commands = typeof commands
/** What a command yields once the typed `{ status, data }` wrapper is removed. */
type Data<T> = T extends { status: 'ok'; data: infer D } ? D : T extends { status: 'error' } ? never : T

/**
 * One handler per command in src/bindings.ts, with the same name, parameters and
 * result. A missing, renamed or outdated handler fails `bun run typecheck`.
 */
export type CommandHandlers = {
  [K in keyof Commands]: (
    ...args: Parameters<Commands[K]>
  ) => Data<Awaited<ReturnType<Commands[K]>>> | Promise<Data<Awaited<ReturnType<Commands[K]>>>>
}

/** Tauri plugin calls (store, window, opener) have no bindings, so they are keyed by IPC name. */
export type RawHandlers = Record<string, (args: Record<string, unknown>) => unknown>

/** Reject the way a Rust `Err` does: with the plain value, not an Error. */
export function fail(error: string | GitnexusError | TraceError | TrackerError | LocationProblem | UpdateProblem | EditorError | CassError): never {
  throw error
}

const wireName = (name: string) => name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)

export function createDispatcher(
  handlers: CommandHandlers,
  raw: RawHandlers = {},
  onUnknown: (command: string) => void = () => {},
) {
  // bindings.ts builds the argument object in signature order, so its values are the parameters.
  const byWireName = new Map(
    Object.entries(handlers).map(([name, handler]) => [wireName(name), handler as (...args: unknown[]) => unknown]),
  )

  return async (command: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const rawHandler: RawHandlers[string] | undefined = raw[command]
    if (rawHandler) return rawHandler(args)
    const handler = byWireName.get(command)
    if (handler) return handler(...Object.values(args))
    onUnknown(command)
    return fail(`Command ${command} not found`)
  }
}
