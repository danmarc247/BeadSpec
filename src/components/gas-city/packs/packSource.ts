import type { PackChange, PackScope } from '../../../bindings'

/** What was entered for a pack that no registry lists. */
export interface SourceDraft {
  source: string
  name: string
  /** The name that is used when none is entered. */
  suggested: string
  version: string
  scope: PackScope
}

export const NEW_SOURCE: SourceDraft = { source: '', name: '', suggested: '', version: '', scope: { kind: 'city' } }

export const isPlainAddress = (source: string) => /^\s*http:\/\//i.test(source)

/** The last part of an address or folder, as a name that Gas City takes. */
export function suggestedName(source: string): string {
  const last = source.trim().replace(/\/pack\.toml$/, '').replace(/[/\\]+$/, '').split(/[/\\:]/).pop() ?? ''
  return last.replace(/\.git$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
}

export const withSuggestion = (draft: SourceDraft): SourceDraft => ({ ...draft, suggested: suggestedName(draft.source) })

/** Says what is missing, or null. The backend checks the address. */
export function missingIn({ source, name, suggested }: SourceDraft): string | null {
  if (!source.trim()) return 'Enter the address or folder of the pack first.'
  return name.trim() || suggested ? null : 'Enter a name for the pack first.'
}

export const sourceChange = ({ source, name, suggested, version, scope }: SourceDraft): PackChange =>
  ({ kind: 'add', source: source.trim(), name: name.trim() || suggested, scope, version: version.trim() || null, commit: null })

/** The server of an address, for an access entry. Null for a folder. */
export function serverOf(source: string): string | null {
  const place = /^(?:(?:https?|ssh):\/\/)?(?:[^@/]+@)?([\w.-]+\.[a-z]+|localhost)(?::\d+)?(?:[:/]|$)/i.exec(source.trim())
  return /^(https?:\/\/|ssh:\/\/|git@|github\.com\/)/i.test(source.trim()) ? place?.[1] ?? null : null
}
