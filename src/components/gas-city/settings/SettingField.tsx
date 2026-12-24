import { useState } from 'react'
import type { CitySetting } from '../../../bindings'
import { Field, TextInput } from '../../ui/Field'
import { presetOf } from './settingsModel'

export const FIELD = 'w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-1.5 text-sm text-(--color-fg)'
const SCRIPT = 'exec:'

interface Props { id: string; setting: CitySetting; value: string; onChange: (value: string) => void }

/** One setting. An empty field stands for the preset of Gas City. */
export function SettingField({ id, setting, value, onChange }: Props) {
  const { kind, label } = setting
  const preset = presetOf(setting)
  const helper = [setting.help, preset && kind !== 'choice' && kind !== 'program' && kind !== 'switch' ? `Preset: ${preset}.` : ''].filter(Boolean).join(' ')
  const describedBy = helper ? `${id}-helper` : undefined

  if (kind === 'names') return <Names id={id} setting={setting} value={value} onChange={onChange} />
  if (kind === 'text' && value.includes('\n')) {
    return <Field id={id} label={label} helper="This text has several lines. Change it in the file."><TextInput id={id} disabled aria-describedby={`${id}-helper`} value={value.split('\n')[0]} /></Field>
  }
  if (kind === 'program') return <Program id={id} setting={setting} value={value} onChange={onChange} helper={helper} />
  if (kind === 'switch' || kind === 'choice') {
    const options = kind === 'choice' ? setting.choices : [{ value: '', label: preset === null ? 'Not set' : `Preset (${preset})` }, { value: 'true', label: 'On' }, { value: 'false', label: 'Off' }]
    return (
      <Field id={id} label={label} helper={helper || undefined}>
        <select id={id} className={FIELD} aria-describedby={describedBy} value={value} onChange={event => onChange(event.target.value)}>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          {!options.some(option => option.value === value) && <option value={value}>{value}</option>}
        </select>
      </Field>
    )
  }
  return (
    <Field id={id} label={label} helper={helper || undefined}>
      {kind === 'list' || kind === 'map'
        ? <textarea id={id} rows={3} spellCheck={false} aria-describedby={describedBy} className={`${FIELD} font-mono`} value={value} onChange={event => onChange(event.target.value)} />
        : <TextInput id={id} inputMode={kind === 'number' ? 'numeric' : undefined} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby={describedBy} placeholder={setting.preset ?? undefined} value={value} onChange={event => onChange(event.target.value)} />}
    </Field>
  )
}

/** One of the programs of Gas City, or a script. */
function Program({ id, setting, value, onChange, helper }: Props & { helper: string }) {
  const isScript = value.startsWith(SCRIPT)
  const isKnown = isScript || setting.choices.some(choice => choice.value === value)
  return (
    <>
      <Field id={id} label={setting.label} helper={helper || undefined}>
        <select id={id} className={FIELD} aria-describedby={helper ? `${id}-helper` : undefined} value={isScript ? SCRIPT : value} onChange={event => onChange(event.target.value)}>
          {setting.choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          <option value={SCRIPT}>Own script</option>
          {!isKnown && <option value={value}>{value}</option>}
        </select>
      </Field>
      {isScript && (
        <Field id={`${id}-script`} label={`Script for: ${setting.label}`} helper="The full path of a program. It runs with your rights.">
          <TextInput id={`${id}-script`} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby={`${id}-script-helper`} placeholder="/usr/local/bin/my-provider" value={value.slice(SCRIPT.length)} onChange={event => onChange(`${SCRIPT}${event.target.value}`)} />
        </Field>
      )}
    </>
  )
}

/** Variables can be taken out here. Their values are not sent to the interface. */
function Names({ id, setting, value, onChange }: Props) {
  const [names] = useState(() => (setting.value ?? '').split('\n').filter(Boolean))
  const left = value.split('\n')
  return (
    <fieldset aria-describedby={`${id}-helper`}>
      <legend className="text-sm font-medium">{setting.label}</legend>
      {names.map(name => (
        <label key={name} className="mt-1 flex items-center gap-2.5 text-sm">
          <input
            type="checkbox" checked={left.includes(name)} className="h-4 w-4 accent-(--color-accent)"
            onChange={event => onChange(names.filter(other => (other === name ? event.target.checked : left.includes(other))).join('\n'))}
          />
          <span className="font-mono text-xs [overflow-wrap:anywhere]">{name}</span>
        </label>
      ))}
      <p id={`${id}-helper`} className="mt-1 text-xs text-(--color-fg-subtle)">{names.length > 0 ? 'Clear a box to take the variable out of the file. ' : ''}{setting.help}</p>
    </fieldset>
  )
}
