export interface Formula {
  name: string
  description: string
  /** Null for bd versions that do not report it. */
  type: string | null
  steps: number
  /** Number of variables the formula asks for. */
  vars: number
  /** Whether the file is in this project or in a folder shared between projects. */
  location: 'project' | 'shared' | null
}

/**
 * Path with forward slashes, as bd itself sees it: without the host of a project opened
 * over SSH, and without the Windows name of a WSL distribution (\\\\wsl.localhost\\Ubuntu).
 */
const normalize = (path: string) =>
  path.replace(/\\/g, '/')
    .replace(/^ssh:\/\/[^/]+/, '')
    .replace(/^\/\/(\?\/UNC\/)?(wsl\.localhost|wsl\$)\/[^/]+/i, '')
    .replace(/\/+$/, '').toLowerCase()

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const count = (value: unknown) => (typeof value === 'number' ? value : 0)

/**
 * Parse the JSON array output of `bd formula list --json`.
 * Returns an empty array on parse error and sets parseError to true.
 */
export function parseFormulaList(output: string, project: string): { formulas: Formula[]; parseError: boolean } {
  try {
    const trimmed = output.trim()
    if (!trimmed) return { formulas: [], parseError: false }
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed === null) return { formulas: [], parseError: false }
    if (!Array.isArray(parsed)) return { formulas: [], parseError: true }
    const projectFolder = `${normalize(project)}/`
    const formulas = parsed
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item): Formula => {
        const source = text(item.source)
        return {
          name: typeof item.name === 'string' ? item.name : String(item.name ?? ''),
          description: text(item.description),
          type: text(item.type) || null,
          steps: count(item.steps),
          vars: count(item.vars),
          location: !source ? null : normalize(source).startsWith(projectFolder) ? 'project' : 'shared',
        }
      })
      .filter(f => f.name.length > 0)
    return { formulas, parseError: false }
  } catch {
    return { formulas: [], parseError: true }
  }
}
