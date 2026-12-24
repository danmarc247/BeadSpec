import type { ReactNode } from 'react'
import type { CitySetting } from '../../../bindings'
import { Button } from '../../ui/Button'
import type { IconName } from '../../ui/Icon'
import { Fold, Panel } from '../shared/Panel'
import { presetOf, wordsFor } from './settingsModel'

/** The values of one part. Settings without a value are folded, except the first `shown` ones. */
export function GroupPanel({ title, icon, settings, shown = 1, onEdit, actions, children }: {
  title: string
  icon: IconName
  settings: CitySetting[]
  shown?: number
  /** Missing where the settings can only be read. */
  onEdit?: () => void
  actions?: ReactNode
  children?: ReactNode
}) {
  const main = settings.filter((setting, i) => i < shown || setting.value !== null)
  const rest = settings.filter(setting => !main.includes(setting))
  return (
    <Panel title={title} icon={icon}>
      <SettingRows settings={main} label={title} />
      {rest.length > 0 && (
        <div className="border-t border-(--color-border) p-2">
          <Fold summary={`${rest.length} more without a value in a file`}><SettingRows settings={rest} label={`${title}, without a value`} /></Fold>
        </div>
      )}
      {children}
      {(onEdit || actions) && (
        <div className="flex flex-wrap gap-2 border-t border-(--color-border) px-4 py-3">
          {onEdit && <Button size="sm" aria-label={`Change ${title}`} onClick={onEdit}>Change…</Button>}
          {actions}
        </div>
      )}
    </Panel>
  )
}

function SettingRows({ settings, label }: { settings: CitySetting[]; label: string }) {
  return (
    <dl aria-label={label} className="divide-y divide-(--color-border) text-sm">
      {settings.map(setting => (
        <div key={setting.key} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-2">
          <dt className="min-w-0 flex-1 basis-56">{setting.label}</dt>
          <dd className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
            {setting.value === null
              ? <span className="text-(--color-fg-muted)">{presetOf(setting) ?? 'Not set'}{setting.preset !== null && ' (preset)'}</span>
              : <>{wordsFor(setting, setting.value)} {setting.file && <code className="font-mono text-xs text-(--color-fg-muted)">{setting.file}</code>}</>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
