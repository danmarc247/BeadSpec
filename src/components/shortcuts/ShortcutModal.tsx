import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { commands } from '../../bindings'
import type { ShortcutStatus } from '../../bindings'
import { SHORTCUTS, formatCombo, isMac, shortcutLabel, type ShortcutId } from '../../lib/shortcuts'
import { DEFAULT_SETTINGS } from '../../stores/settingsStore'
import { Dialog } from '../ui/Dialog'
import { useShortcut } from './useShortcut'

const useShortcutModal = create<{ open: boolean }>(() => ({ open: false }))

export function openShortcutModal() {
  useShortcutModal.setState({ open: true })
}

const IDS = Object.keys(SHORTCUTS) as ShortcutId[]
const GROUPS = Array.from(new Set(IDS.map(id => SHORTCUTS[id].group)))

function Keys({ children }: { children: string }) {
  return (
    <kbd className="flex-shrink-0 bg-(--color-surface-hi) border border-(--color-border-strong) text-(--color-fg-muted) text-xs px-2 py-0.5 rounded font-mono">
      {children}
    </kbd>
  )
}

export function ShortcutModal() {
  const { open } = useShortcutModal()
  const [quickCaptureStatus, setQuickCaptureStatus] = useState<ShortcutStatus | null>(null)

  useShortcut('help', () => useShortcutModal.setState({ open: !open }))

  // Load quick-capture shortcut status when modal opens
  useEffect(() => {
    if (!open) return
    commands.getShortcutStatus().then(status => {
      setQuickCaptureStatus(status)
    }).catch(() => { /* intentionally silent: shortcut status is supplemental */ })
  }, [open])

  return (
    <Dialog.Root open={open} onOpenChange={next => useShortcutModal.setState({ open: next })}>
      <Dialog.Content className="w-96 max-h-[80vh] overflow-y-auto p-6">
        <Dialog.Header className="border-0 px-0 py-0 mb-4 text-sm">Keyboard Shortcuts</Dialog.Header>
        {GROUPS.map(group => (
          <div key={group} className="mb-4">
            <div className="text-(--color-fg-subtle) text-xs uppercase tracking-wider mb-2">{group}</div>
            {IDS.filter(id => SHORTCUTS[id].group === group).map(id => (
              <div key={id} className="flex justify-between items-center gap-2 py-1">
                <span className="text-(--color-fg-muted) text-sm">{SHORTCUTS[id].description}</span>
                <Keys>{shortcutLabel(id)}</Keys>
              </div>
            ))}
          </div>
        ))}

        {/* Quick Capture global shortcut row */}
        <div className="mb-4">
          <div className="text-(--color-fg-subtle) text-xs uppercase tracking-wider mb-2">Global</div>
          <div className="flex justify-between items-center py-1 gap-2">
            <span className="text-(--color-fg-muted) text-sm">Quick Capture</span>
            <div className="flex items-center gap-2">
              {quickCaptureStatus && !quickCaptureStatus.available && (
                <span className="border border-(--color-warning) text-(--color-warning) text-xs px-1.5 py-0.5 rounded">
                  Unavailable — conflict with another app
                </span>
              )}
              <Keys>{formatCombo(quickCaptureStatus?.shortcut ?? DEFAULT_SETTINGS.quickCaptureShortcut, isMac())}</Keys>
            </div>
          </div>
        </div>

        <p className="text-(--color-fg-subtle) text-xs mt-4 text-center">Press ? or Esc to close</p>
      </Dialog.Content>
    </Dialog.Root>
  )
}
