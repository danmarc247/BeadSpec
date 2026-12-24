/**
 * Tauri commands reject with a plain string; everything else throws an Error.
 * `fallback` is for values that are neither.
 */
export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : fallback ?? String(error)
}
