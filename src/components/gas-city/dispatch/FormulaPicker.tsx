import { useId } from 'react'
import type { CityFormula, CityFormulaSelection } from '../../../bindings'
import { Field } from '../../ui/Field'
import { selectClass } from '../formulas/useCityFormulas'
import { missingValue, VariableFields } from '../formulas/VariableFields'

export function missingInput(formula: CityFormula | undefined, selection: CityFormulaSelection | null) {
  if (!selection) return null
  if (!formula) return 'Choose an available formula or use the agent default.'
  return missingValue(formula.variables, selection.vars)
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
          <VariableFields variables={formula.variables} vars={selection.vars} onChange={vars => onChange({ ...selection, vars })} />
        </fieldset>
      )}
    </div>
  )
}
