import { useId } from 'react'
import type { ProviderOption } from '../../../bindings'
import { Field } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { selectClass } from '../formulas/useCityFormulas'
import { permissionWarning } from './providerText'

interface Props {
  options: readonly ProviderOption[]
  /** Only what is changed here. Everything else stays as the city has it. */
  values: Record<string, string>
  onChange: (values: Record<string, string>) => void
}

/** Model, effort and permissions, as the provider offers them. */
export function StartSettings({ options, values, onChange }: Props) {
  const id = useId()
  return (
    <div className="grid gap-3 @md:grid-cols-2">
      {options.map(option => {
        const value = values[option.key] ?? option.value
        const warning = permissionWarning(option, value)
        const isListed = option.choices.some(choice => choice.value === value)
        const change = (next: string) => {
          const { [option.key]: _previous, ...others } = values
          onChange(next === option.value ? others : { ...others, [option.key]: next })
        }
        return (
          <Field key={option.key} id={`${id}-${option.key}`} label={option.label}>
            <select id={`${id}-${option.key}`} className={selectClass} value={value} aria-describedby={warning ? `${id}-${option.key}-warning` : undefined} onChange={event => change(event.target.value)}>
              {!isListed && <option value={value}>{value || 'The provider decides'}</option>}
              {option.choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
            {warning && (
              <p id={`${id}-${option.key}-warning`} className="flex gap-1.5 text-xs text-(--color-fg)">
                <Icon name="TriangleAlert" size="sm" className="shrink-0 text-(--color-warning)" />{warning}
              </p>
            )}
          </Field>
        )
      })}
    </div>
  )
}
