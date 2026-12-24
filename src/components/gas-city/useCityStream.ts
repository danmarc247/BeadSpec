import { useEffect, useState } from 'react'
import { emit, listen } from '@tauri-apps/api/event'
import { commands, unwrap } from '../../ipc'
import { useCity } from './shared/cityContext'

/**
 * The supervisor sends changes, the normal query supplies the snapshot. Its
 * polling interval remains a fallback on older supervisors and dropped links.
 */
export function useCityStream(sessionId: string | null, enabled: boolean, refetch: (options: { cancelRefetch: false }) => Promise<unknown>) {
  const { city: { path, state } } = useCity()
  const [visible, setVisible] = useState(!document.hidden)
  const [source, setSource] = useState<string>()
  const key = JSON.stringify([path, sessionId])
  const active = visible && enabled && state === 'running'
  useEffect(() => {
    const changed = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])

  useEffect(() => {
    if (!active) return
    let disposed = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let stop: (() => void) | undefined
    async function watch() {
      const subscription = crypto.randomUUID()
      const event = `city-stream-${subscription}`
      const cancel = () => { void emit(`${event}-stop`).catch(() => {}) }
      // A slow read can overlap another signal. Finish it, then fetch the
      // latest state once instead of repeatedly cancelling it.
      let dirty = false
      let reading = false
      async function refresh() {
        if (disposed) {
          // A close can race the backend's registration of its stop listener.
          cancel()
          return
        }
        setSource(key)
        dirty = true
        if (reading) return
        reading = true
        try {
          while (dirty && !disposed) {
            dirty = false
            await refetch({ cancelRefetch: false })
          }
        } finally {
          reading = false
        }
      }
      const unlisten = await listen(event, () => { void refresh() })
      try {
        if (disposed) return
        stop = cancel
        await unwrap(commands.watchCityStream(path, sessionId, subscription))
      } finally {
        stop = undefined
        unlisten()
      }
    }
    function connect() {
      void watch().catch(() => {
        // A missing stream is fine. The snapshot reports any real read errors.
      }).finally(() => {
        if (disposed) return
        setSource(undefined)
        retry = setTimeout(connect, 30_000)
      })
    }
    connect()
    return () => {
      disposed = true
      setSource(undefined)
      clearTimeout(retry)
      stop?.()
    }
  }, [active, key, path, sessionId, refetch])
  return active && source === key
}
