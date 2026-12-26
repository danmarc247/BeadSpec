/**
 * Public IPC facade re-exporting domain-scoped modules under `src/lib/ipc/*`.
 * Keeps `tauri-specta` RC details isolated inside `src/lib/ipc/core.ts`.
 */
export { commands, unwrap } from './lib/ipc/core'
export * from './lib/ipc/openspec'
export * from './lib/ipc/integrations'
export * from './lib/ipc/tools'
export * from './lib/ipc/workspace'
