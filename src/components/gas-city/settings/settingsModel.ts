import type { CityPatch, CitySetting, PatchKind, PatchPlace, PatchTarget, SettingOrigin, SettingValue } from '../../../bindings'

/** What was entered, by the key of the setting. */
export type SettingDraft = Readonly<Record<string, string>>

const linesOf = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean)

/** Only what differs from the files. `null` takes a setting out. */
export function changedValues(settings: readonly CitySetting[], draft: SettingDraft): SettingValue[] {
  return settings.flatMap(({ key, kind, value }): SettingValue[] => {
    const before = value ?? ''
    const entered = draft[key] ?? before
    if (kind === 'names') {
      const left = linesOf(entered)
      return linesOf(before).filter(name => !left.includes(name)).map(name => ({ key: `${key}.${name}`, value: null }))
    }
    const now = kind === 'list' || kind === 'map' ? linesOf(entered).join('\n') : entered.trim()
    return entered === before || now === before ? [] : [{ key, value: now || null }]
  })
}

/** A value in the words of the form. */
export function wordsFor({ kind, choices }: Pick<CitySetting, 'kind' | 'choices'>, value: string): string {
  if (kind === 'switch') return value === 'true' ? 'On' : 'Off'
  if (kind === 'list' || kind === 'map' || kind === 'names') return linesOf(value).join(', ') || 'Empty list'
  return choices.find(choice => choice.value === value)?.label ?? value
}

/** What applies without a value in a file. */
export function presetOf(setting: CitySetting): string | null {
  if (setting.preset !== null) return wordsFor(setting, setting.preset)
  return setting.choices.find(({ value }) => value === '')?.label ?? null
}

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean)
const hasAll = (text: string, search: string) => words(search).every(word => text.toLowerCase().includes(word))

export const isMatch = ({ key, label, help }: CitySetting, search: string) => hasAll(`${key} ${label} ${help}`, search)

/** Settings with a value first. The rest keeps its order. */
export const setFirst = (settings: readonly CitySetting[]): CitySetting[] =>
  [...settings.filter(({ value }) => value !== null), ...settings.filter(({ value }) => value === null)]

// ── Patches ───────────────────────────────────────────────────────────────────

export const PATCH_KINDS: Record<PatchKind, string> = {
  agent: 'Agent', rig: 'Rig', provider: 'Provider', named_session: 'Permanent session', github_monitor: 'GitHub monitor',
}

export const targetText = ({ name, rig }: PatchTarget): string => (rig === null ? name : rig === '*' ? `${name} in the city and all rigs` : `${name} in ${rig}`)
export const patchTitle = ({ kind, name, rig }: PatchPlace): string => `${PATCH_KINDS[kind]} ${targetText({ name, rig })}`
export const setIn = ({ settings }: CityPatch): CitySetting[] => settings.filter(({ value }) => value !== null)

// ── Where values come from ────────────────────────────────────────────────────

/** Parts with the search text in their name, or with the values that have it. */
export function findOrigins(origins: readonly SettingOrigin[], search: string): SettingOrigin[] {
  if (!search.trim()) return [...origins]
  return origins.flatMap(origin => {
    const values = origin.values.filter(({ key, value, from }) => hasAll(`${origin.name} ${key} ${value ?? ''} ${from}`, search))
    return values.length > 0 ? [{ ...origin, values }] : hasAll(`${origin.name} ${origin.from}`, search) ? [origin] : []
  })
}
