import { useSettings } from '../../contexts/SettingsContext'
import type { NotificationPrefs } from '../../stores/settingsStore'
import { Button } from '../ui/Button'

export function NotificationPrefsPanel() {
  const { settings, updateSettings } = useSettings()
  const prefs = settings.notificationPrefs

  const update = (patch: Partial<NotificationPrefs>) => {
    updateSettings({ notificationPrefs: { ...prefs, ...patch } })
  }

  return (
    <div className="p-4 flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-(--color-fg)">Notifications</h3>

      <Toggle
        label="Global mute"
        description="Suppress all notifications"
        checked={prefs.globalMute}
        onChange={v => update({ globalMute: v })}
      />

      <div className={prefs.globalMute ? 'opacity-40 pointer-events-none' : ''}>
        <Toggle
          label="Task assigned"
          description="When a task is assigned to you"
          checked={prefs.assignment}
          onChange={v => update({ assignment: v })}
        />
        <Toggle
          label="Unblocked"
          description="When a blocking dependency is resolved"
          checked={prefs.unblock}
          onChange={v => update({ unblock: v })}
        />
        <Toggle
          label="Comments"
          description="When someone comments on your tasks"
          checked={prefs.comment}
          onChange={v => update({ comment: v })}
        />
      </div>
    </div>
  )
}

function Toggle({ label, description, checked, onChange }: {
  label: string
  description: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="flex items-center justify-between py-2 cursor-pointer group">
      <div>
        <div className="text-sm text-(--color-fg)">{label}</div>
        <div className="text-xs text-(--color-fg-subtle)">{description}</div>
      </div>
      <Button
        variant="ghost"
        size="xs"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={[
          'w-10 h-6 justify-start rounded-full p-0 transition-colors flex-shrink-0',
          checked ? 'border-(--color-accent) bg-(--color-accent) hover:bg-(--color-accent-hover)' : 'border-(--color-border-control)',
        ].join(' ')}
      >
        <span
          className={[
            'block w-4 h-4 rounded-full mx-0.5 transition-transform motion-reduce:transition-none',
            checked ? 'translate-x-4 bg-(--color-accent-fg)' : 'translate-x-0 bg-(--color-fg-subtle)',
          ].join(' ')}
        />
      </Button>
    </label>
  )
}
