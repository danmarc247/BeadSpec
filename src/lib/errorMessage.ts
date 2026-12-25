/**
 * Tauri commands reject with a plain string; everything else throws an Error.
 * `fallback` is for values that are neither.
 */
export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : fallback ?? String(error)
}

/** Whether a command may have done its work although its answer did not arrive. */
export const isAnswerLost = (message: string) => /uncertain|result is unknown|timed? ?out|connection|error sending request/i.test(message)

/** What to show about a change that failed. `lead`, such as "Not archived.", is left out when the result is unknown. */
export const failureText = (lead: string, message: string) => (isAnswerLost(message) ? message : `${lead} ${message}`)
