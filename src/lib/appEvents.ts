import { listen } from '@tauri-apps/api/event'

/** Hears an event of the app until the returned function is called. A page in a browser has none. */
export function onAppEvent<Payload>(name: string, handler: (payload: Payload) => void): () => void {
  const listening = listen<Payload>(name, ({ payload }) => handler(payload))
  // Without the app, listening fails at once and nothing else needs to know.
  listening.catch(() => {})
  return () => { void listening.then(stop => stop()).catch(() => {}) }
}
