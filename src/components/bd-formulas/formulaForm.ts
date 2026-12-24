import type { FormulaVariable } from '../../bindings'

export type FormulaValues = Record<string, string>

export const isEmpty = (value: string) => value.trim() === ''

export interface ValueOption { value: string; label: string }

const YES_NO: ValueOption[] = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]

/** What the user can choose from, or null when the value is typed. */
export function optionsOf(variable: FormulaVariable): ValueOption[] | null {
  const { choices, kind, required } = variable
  const known = choices.length > 0 ? choices.map(value => ({ value, label: value })) : kind === 'yes_no' ? YES_NO : null
  if (!known) return null
  const missing = variable.default ?? ''
  if (known.some(({ value }) => value === missing)) return known
  if (missing !== '') return [{ value: missing, label: missing }, ...known]
  return [{ value: '', label: required ? 'Choose…' : 'No value' }, ...known]
}

/** The defaults, with the values that were typed earlier and still fit the formula. */
export function startValues(variables: readonly FormulaVariable[], kept: FormulaValues): FormulaValues {
  return Object.fromEntries(variables.map(variable => {
    const value = kept[variable.name]
    const options = optionsOf(variable)
    const fits = value !== undefined && (!options || options.some(option => option.value === value))
    return [variable.name, fits ? value : variable.default ?? '']
  }))
}

/**
 * bd compiles the pattern with the rules of Go. The "u" flag refuses nearly everything that
 * JavaScript would read differently, and then only bd checks the value, in the preview.
 */
function compile(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'u')
  } catch {
    return null
  }
}

/** Why the formula cannot be started with this value, or null. */
export function valueProblem({ required, kind, pattern }: FormulaVariable, value: string): string | null {
  if (isEmpty(value)) return required ? 'A value is needed.' : null
  if (kind === 'number' && !/^[+-]?\d+$/.test(value.trim())) return 'Enter a whole number.'
  if (pattern && compile(pattern)?.test(value) === false) return `This does not have the format ${pattern}`
  return null
}

/** What to know about the value besides its description. */
export function valueNotes(variable: FormulaVariable, value: string): string {
  const { name, kind, pattern, declared } = variable
  const useDefault = isEmpty(value) && variable.default && !isEmpty(variable.default)
  return [
    kind === 'number' && 'Whole number.',
    pattern && `Format: ${pattern}`,
    !declared && 'The formula does not explain this value.',
    !declared && isEmpty(value) && `If empty, the issues contain {{${name}}}.`,
    useDefault && `If empty, ${variable.default} is used.`,
  ].filter(Boolean).join(' ')
}
