import { useEffect, useState, type ReactNode } from 'react'
import type { ShortcutStatus } from '../../bindings'
import { commands } from '../../ipc'
import { SHORTCUTS, formatCombo, isMac, shortcutLabel, type ShortcutId } from '../../lib/shortcuts'
import { DEFAULT_SETTINGS } from '../../stores/settingsStore'
import { Kbd } from '../ui/Kbd'

const IDS = Object.keys(SHORTCUTS) as ShortcutId[]
const GROUPS = Array.from(new Set(IDS.map(id => SHORTCUTS[id].group)))

/** Every key the app listens to, read from the table that also handles them. */
export function ShortcutList({ highlight }: { highlight?: ShortcutId }) {
  const [quickCapture, setQuickCapture] = useState<ShortcutStatus | null>(null)

  useEffect(() => {
    let current = true
    commands.getShortcutStatus()
      .then(status => { if (current) setQuickCapture(status) })
      .catch(() => { /* intentionally silent: without a status the default keys are shown */ })
    return () => { current = false }
  }, [])

  return (
    <div className="space-y-5">
      {GROUPS.map(group => (
        <Group key={group} title={group}>
          {IDS.filter(id => SHORTCUTS[id].group === group).map(id => (
            <Row key={id} name={SHORTCUTS[id].description} keys={shortcutLabel(id)} target={id === highlight} />
          ))}
        </Group>
      ))}
      <Group title="In every program">
        <Row name="Quick Capture" keys={formatCombo(quickCapture?.shortcut ?? DEFAULT_SETTINGS.quickCaptureShortcut, isMac())} />
        {quickCapture && !quickCapture.available && (
          <p className="pb-2 text-xs text-(--color-warning)">Another app uses these keys. Choose others in Settings &gt; Quick Capture.</p>
        )}
      </Group>
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <dl className="divide-y divide-(--color-border)">{children}</dl>
    </section>
  )
}

function Row({ name, keys, target }: { name: string; keys: string; target?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-1.5 text-sm ${target ? 'bg-(--color-accent-subtle)' : ''}`}>
      <dt tabIndex={target ? -1 : undefined} data-help-target={target || undefined} className="text-(--color-fg-muted) outline-none">{name}</dt>
      <dd><Kbd>{keys}</Kbd></dd>
    </div>
  )
}
