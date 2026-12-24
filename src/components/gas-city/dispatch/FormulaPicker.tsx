import { useId } from 'react'
import type { CityFormula, CityFormulaSelection } from '../../../bindings'
import { Field, TextInput } from '../../ui/Field'
import { selectClass } from '../formulas/useCityFormulas'

export function missingInput(formula: CityFormula | undefined, selection: CityFormulaSelection | null) {
  if (!selection) return null
  if (!formula) return 'Choose an available formula or use the agent default.'
  const missing = formula.variables.find(v => v.required && v.default_value === null &&
    (!Object.prototype.hasOwnProperty.call(selection.vars, v.name) || !selection.vars[v.name]?.trim()))
  return missing ? `Enter a value for ${missing.name}.` : null
}

interface Props {
  formulas: CityFormula[]
  loop?: boolean
  selection: CityFormulaSelection | null
  onChange: (selection: CityFormulaSelection | null) => void
}

export function FormulaPicker({ formulas, selection, onChange, loop }: Props) {
  const id = useId()
  const formula = formulas.find(f => f.name === selection?.name)
  if (!formulas.length && !selection) return null
  return (
    <div className="space-y-3">
      <Field id={id} label="Workflow formula" helper={formula?.description ?? (loop ? 'Choose the workflow to repeat.' : 'The agent may have a default formula.')}>
        <select className={selectClass} id={id} value={selection?.name ?? ''} onChange={event => onChange(event.target.value ? { name: event.target.value, vars: {} } : null)}>
          <option value="">{loop ? 'Choose a formula' : 'Use the agent default'}</option>
          {selection && !formula && <option value={selection.name} disabled>{selection.name} (unavailable)</option>}
          {formulas.map(f => <option key={f.name} value={f.name}>{f.name}</option>)}
        </select>
      </Field>
      {formula && selection && (
        <fieldset className="space-y-2 rounded-lg border border-(--color-border) p-3">
          <legend className="px-1 text-xs">{loop ? `Inputs for ${formula.name}` : `Apply ${formula.name} to each selected issue`}</legend>
          {formula.variables.map((v, index) => {
            const fieldId = `${id}-var-${index}`
            const required = v.required && v.default_value === null
            const value = Object.prototype.hasOwnProperty.call(selection.vars, v.name) ? selection.vars[v.name] : ''
            const placeholder = v.default_value === null ? (required ? 'Choose a value' : 'Optional') : `Default: ${v.default_value}`
            const update = (next: string) => {
              const vars = { ...selection.vars, [v.name]: next }
              if (next === '') delete vars[v.name]
              onChange({ ...selection, vars })
            }
            return (
              <Field key={v.name} id={fieldId} label={v.name + (required ? ' (required)' : '')} helper={v.description ?? undefined}>
                {v.choices.length > 0
                  ? <select className={selectClass} id={fieldId} required={required} value={value} onChange={event => update(event.target.value)}>
                      <option value="">{placeholder}</option>
                      {v.choices.map(option => <option key={option} value={option}>{option}</option>)}
                    </select>
                  : <TextInput id={fieldId} required={required} maxLength={4096} value={value} placeholder={placeholder} onChange={event => update(event.target.value)} />}
              </Field>
            )
          })}
        </fieldset>
      )}
    </div>
  )
}
