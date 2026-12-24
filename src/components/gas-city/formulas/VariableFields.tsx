import { useId } from 'react'
import type { CityFormulaVariable } from '../../../bindings'
import { Field, TextInput } from '../../ui/Field'
import { selectClass } from './useCityFormulas'

type Vars = Record<string, string>

const isNeeded = ({ required, default_value }: CityFormulaVariable) => required && default_value === null
const given = (vars: Vars, name: string) => (Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : '')

/** Names the first value that is still missing, or null. */
export function missingValue(variables: CityFormulaVariable[], vars: Vars): string | null {
  const missing = variables.find(variable => isNeeded(variable) && !given(vars, variable.name).trim())
  return missing ? `Enter a value for ${missing.name}.` : null
}

/** One field per input of a formula or an order. An empty field is left out. */
export function VariableFields({ variables, vars, onChange }: {
  variables: CityFormulaVariable[]
  vars: Vars
  onChange: (vars: Vars) => void
}) {
  const id = useId()
  return variables.map((variable, index) => {
    const { name, description, default_value, choices } = variable
    const fieldId = `${id}-var-${index}`
    const required = isNeeded(variable)
    const value = given(vars, name)
    const placeholder = default_value === null ? (required ? (choices.length > 0 ? 'Choose a value' : '') : 'Optional') : `Default: ${default_value}`
    const update = (next: string) => {
      const changed = { ...vars, [name]: next }
      if (next === '') delete changed[name]
      onChange(changed)
    }
    return (
      <Field key={name} id={fieldId} label={name + (required ? ' (required)' : '')} helper={description ?? undefined}>
        {choices.length > 0
          ? <select className={selectClass} id={fieldId} required={required} value={value} onChange={event => update(event.target.value)}>
              <option value="">{placeholder}</option>
              {choices.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          : <TextInput id={fieldId} required={required} maxLength={4096} value={value} placeholder={placeholder} onChange={event => update(event.target.value)} />}
      </Field>
    )
  })
}
