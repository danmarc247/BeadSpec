import { useId } from 'react'
import type { PackScope } from '../../../bindings'
import { Choice } from '../../ui/Choice'
import { scopeText } from './packModel'

/** The whole city or one of its rigs. */
export function ScopeChoice({ options, scope, onScope, note }: { options: PackScope[]; scope: PackScope; onScope: (scope: PackScope) => void; note?: string }) {
  const field = useId()
  const chosen = scopeText(scope)
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Where should it apply?</legend>
      <div className="space-y-2">
        {options.map(option => (
          <Choice key={scopeText(option)} name={field} value={scopeText(option)} checked={chosen === scopeText(option)} onChoose={() => onScope(option)}>
            <span className="min-w-0 flex-1">
              <span className="block font-medium [overflow-wrap:anywhere]">{scopeText(option)}</span>
              <span className="block text-xs text-(--color-fg-muted)">{option.kind === 'city' ? 'Its agents and formulas are there for all projects.' : 'For this project. Orders run in its folder.'}</span>
            </span>
          </Choice>
        ))}
      </div>
      {note && <p className="mt-2 text-xs text-(--color-fg-muted)">{note}</p>}
    </fieldset>
  )
}
