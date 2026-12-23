import type { GitnexusError } from '../../bindings'

/** Commands reject with a typed error; anything else is a failed IPC call. */
export function asGitnexusError(error: unknown): GitnexusError {
  if (typeof error === 'object' && error !== null && 'kind' in error && 'message' in error) {
    return error as GitnexusError
  }
  return { kind: 'other', message: error instanceof Error ? error.message : String(error) }
}
