import { useId, useState, type ReactNode } from 'react'
import type { CityEdit, CitySetting, CitySummary, SettingValue } from '../../../bindings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { PackChangeDialog } from '../packs/PackChangeDialog'
import { SearchField } from '../shared/SearchField'
import { SettingField } from './SettingField'
import { changedValues, isMatch, setFirst, type SettingDraft } from './settingsModel'

/** So many fields are readable without a search. */
const FEW = 8

export interface SettingsForm {
  /** Such as “Runtime”. It is also the name of the change. */
  title: string
  settings: CitySetting[]
  edits: (values: SettingValue[]) => CityEdit[]
  /** A consequence that has to be confirmed. */
  warning?: (values: SettingValue[]) => string | undefined
  /** Fields before the settings. */
  children?: ReactNode
  /** Why the change cannot be reviewed yet. */
  missing?: string | null
  /** The change also has an effect without a changed setting. */
  complete?: boolean
}

/** A form for some settings, then what changes in the files. */
export function EditSettings({ form, city, onClose }: { form: SettingsForm; city: CitySummary; onClose: () => void }) {
  const id = useId()
  const [draft, setDraft] = useState<SettingDraft>({})
  const [search, setSearch] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [isReview, setIsReview] = useState(false)
  const values = changedValues(form.settings, draft)

  if (isReview) {
    return (
      <PackChangeDialog
        request={{ kind: 'settings', title: form.title, edits: form.edits(values), warning: form.warning?.(values) }}
        city={city} rows={[]} onClose={onClose} onBack={() => setIsReview(false)}
      />
    )
  }
  const review = () => {
    const reason = form.missing ?? (values.length === 0 && !form.complete ? 'Change a setting first.' : null)
    setProblem(reason)
    if (reason === null) setIsReview(true)
  }
  const found = setFirst(form.settings).filter(setting => isMatch(setting, search))
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content size="form" aria-describedby={undefined}>
        <Dialog.Header>{form.title} of {city.name}</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); review() }}>
            {form.children}
            {form.settings.length > FEW && <SearchField value={search} onChange={setSearch} label="Find a setting" />}
            {found.map(setting => (
              <SettingField
                key={setting.key} id={`${id}-${setting.key}`} setting={setting} value={draft[setting.key] ?? setting.value ?? ''}
                onChange={value => { setProblem(null); setDraft(now => ({ ...now, [setting.key]: value })) }}
              />
            ))}
            {found.length === 0 && form.settings.length > 0 && <p role="status">No setting has this text.</p>}
          </form>
        </Dialog.Body>
        <Dialog.Footer className="flex-wrap">
          {problem && <p role="alert" className="mr-auto text-sm text-(--color-danger-fg)">{problem}</p>}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary">Show what changes</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
