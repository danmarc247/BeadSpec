import { useSettings } from '../../../contexts/SettingsContext'
import type { NotificationPrefs } from '../../../stores/settingsStore'
import { SettingsGroup, SwitchRow } from '../parts'

export function NotificationsPage() {
  const { settings, updateSettings } = useSettings()
  const prefs = settings.notificationPrefs
  const update = (patch: Partial<NotificationPrefs>) => updateSettings({ notificationPrefs: { ...prefs, ...patch } })
  return (
    <>
      <SettingsGroup>
        <SwitchRow label="Global mute" description="No notifications at all" checked={prefs.globalMute} onChange={globalMute => update({ globalMute })} />
      </SettingsGroup>
      {!prefs.globalMute && (
        <SettingsGroup title="Tell me when">
          <SwitchRow label="Task assigned" description="An issue is assigned to you" checked={prefs.assignment} onChange={assignment => update({ assignment })} />
          <SwitchRow label="Unblocked" description="An issue no longer waits for another one" checked={prefs.unblock} onChange={unblock => update({ unblock })} />
          <SwitchRow label="Comments" description="Someone comments on one of your issues" checked={prefs.comment} onChange={comment => update({ comment })} />
        </SettingsGroup>
      )}
    </>
  )
}
