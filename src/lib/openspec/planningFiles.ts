/** Which documents a change has or misses, and where a new one goes. */
import type { ChangePlan, PlanArtifact } from '../../bindings'
import { artifactLabel } from './stages'

export interface DocumentRow {
  id: string
  label: string
  /** Paths from the change folder. */
  files: string[]
  /** Said when there is no file. */
  detail: string | null
  /** Where a new file goes. `null` when there is one already, or none is needed. */
  create: string | null
}

export const isPattern = (output: string) => /[*?[\]{}]/.test(output)
export const isSpecs = ({ output }: Pick<PlanArtifact, 'output'>) => output.startsWith('specs/')

/** One row for each document of the workflow, then the files that the workflow does not name. */
export function documentRows({ artifacts }: Pick<ChangePlan, 'artifacts'>, existing: string[]): DocumentRow[] {
  const written = new Set(artifacts.filter(a => a.files.length > 0 || a.status === 'skipped').map(a => a.id))
  const named = new Set(artifacts.flatMap(artifact => artifact.files))
  const others = existing.filter(path => !named.has(path))
  return [
    ...artifacts.map(artifact => {
      const { id, files, output } = artifact
      const missing = artifact.requires.filter(other => !written.has(other)).map(other => artifactLabel(other).toLowerCase())
      const isNeeded = artifact.status !== 'skipped'
      return {
        id, files, label: artifactLabel(id),
        detail: files.length > 0 ? null : !isNeeded ? 'Not needed' : missing.length > 0 ? `Not written. Usually follows ${missing.join(', ')}.` : 'Not written',
        create: isNeeded && !isSpecs(artifact) && (files.length === 0 || isPattern(output)) ? output : null,
      }
    }),
    ...(others.length > 0 ? [{ id: ' others', label: 'Other files', files: others, detail: null, create: null }] : []),
  ]
}

/** `notes/name.md` for `notes/*.md`. */
export const exampleFor = (output: string) => output.replace(/\*\*\//g, '').replace(/\*+/g, 'name')

const matches = (output: string, path: string) => {
  // Alternatives and sets are rare. OpenSpec then decides alone.
  if (/[[\]{}]/.test(output)) return true
  const pattern = output.replace(/\*\*\/|\*+|\?|[.+^$()|\\]/g, part =>
    part === '**/' ? '(?:.*/)?' : part === '?' ? '[^/]' : part.startsWith('*') ? '[^/]*' : `\\${part}`)
  return new RegExp(`^${pattern}$`).test(path)
}

export function newFileProblem(output: string, path: string, existing: string[]): string | null {
  if (path.split('/').some(part => !part || part.startsWith('.') || /[\\:<>"|?*]|[. ]$/.test(part))) return 'Enter a path inside the change, such as ' + exampleFor(output)
  if (existing.includes(path)) return 'This file exists already.'
  return matches(output, path) ? null : `The workflow expects a path like ${output}`
}

export function capabilityProblem(id: string, taken: string[]): string | null {
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*(?:\/[a-z0-9]+(?:[-_][a-z0-9]+)*)*$/.test(id)) return 'Use lower case letters, digits and hyphens. A slash puts the spec into a subfolder, such as identity/keys.'
  return taken.includes(id) ? 'This change has a delta spec for it already.' : null
}

/** The template for a delta spec. The purpose belongs only to a spec that does not exist yet. */
export function deltaTemplate(template: string, isNew: boolean): string {
  if (isNew) return template
  const lines = template.split('\n')
  const start = lines.findIndex(line => /^##\s+Purpose\s*$/i.test(line))
  if (start < 0) return template
  const end = lines.findIndex((line, at) => at > start && /^##?\s/.test(line))
  return [...lines.slice(0, start), ...(end < 0 ? [] : lines.slice(end))].join('\n').trimStart()
}
