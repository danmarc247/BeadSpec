import { useEffect } from 'react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { useShortcut } from '../components/shortcuts/useShortcut'
import { nextStep, prevStep, DEFAULT_ZOOM } from '../stores/zoomStore'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { useSettings } from '../contexts/SettingsContext'

async function applyZoom(factor: number) {
  // A page cannot change the zoom of its browser.
  if (isWebCompanionBrowser()) {
    document.documentElement.style.setProperty('zoom', String(factor))
    return
  }
  try {
    await getCurrentWebview().setZoom(factor)
  } catch (e) {
    console.warn('[useZoom] setZoom failed:', e)
  }
}

export function useZoom() {
  const { settings, updateSettings } = useSettings()

  useEffect(() => {
    applyZoom(settings.zoom)
  }, [settings.zoom])

  useShortcut('zoomIn', () => {
    const next = nextStep(settings.zoom)
    if (next !== settings.zoom) updateSettings({ zoom: next })
  })

  useShortcut('zoomOut', () => {
    const prev = prevStep(settings.zoom)
    if (prev !== settings.zoom) updateSettings({ zoom: prev })
  })

  useShortcut('zoomReset', () => {
    if (settings.zoom !== DEFAULT_ZOOM) updateSettings({ zoom: DEFAULT_ZOOM })
  })
}
