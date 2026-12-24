import type { CityFormulaVariable, OrderArgument } from '../../../bindings'

/** What an order declares, together with the inputs of the formula that it starts. */
export function orderVariables(declared: OrderArgument[], formula: CityFormulaVariable[]): CityFormulaVariable[] {
  const own = declared.map(({ name, description, required }) => {
    const input = formula.find(other => other.name === name)
    return {
      name, required: required || (input?.required ?? false), description: description ?? input?.description ?? null,
      // gc asks for an argument that the order requires, also when the formula has a default for it.
      default_value: required ? null : input?.default_value ?? null, choices: input?.choices ?? [],
    }
  })
  return [...own, ...formula.filter(({ name }) => !declared.some(other => other.name === name))]
}

/** `name=value` lines. */
export function readArguments(text: string): { vars: Record<string, string>; problem: string | null } {
  const vars: Record<string, string> = {}
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const at = line.indexOf('=')
    const name = line.slice(0, at).trim()
    if (at < 1 || !name || /\s/.test(name)) return { vars: {}, problem: `“${line.trim()}” is not in the form name=value.` }
    vars[name] = line.slice(at + 1).trim()
  }
  return { vars, problem: null }
}
