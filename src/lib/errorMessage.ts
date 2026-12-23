/** Tauri commands reject with a plain string; everything else throws an Error. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
