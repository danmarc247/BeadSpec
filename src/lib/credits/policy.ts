import type { CreditLibrary, CreditsManifest } from './types'

/**
 * Permissive licences allowed in linked frontend and Rust dependencies.
 * Matches docs/developers/licences.md.
 */
export const ALLOWED_PERMISSIVE_LICENCES = new Set([
  'MIT',
  'Apache-2.0',
  'Apache-2.0 WITH LLVM-exception',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'MIT-0',
  'Zlib',
  'BSL-1.0',
  'CC0-1.0',
  'Unlicense',
  'Unicode-3.0',
  'Unicode-DFS-2016',
  'CDLA-Permissive-2.0',
])

/**
 * Reviewed non-permissive licences allowed only for specific packages/crates
 * documented in docs/developers/licences.md.
 */
export const REVIEWED_LICENCE_EXCEPTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  'OFL-1.1': new Set(['@fontsource-variable/inter']),
  'MPL-2.0': new Set(['cssparser', 'selectors', 'dtoa-short', 'option-ext']),
}

export interface LicenceViolation {
  ecosystem: 'frontend' | 'rust'
  name: string
  version: string
  license: string
  reason: string
}

type Token =
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'op'; value: 'AND' | 'OR' }
  | { type: 'id'; value: string }

function tokenizeSpdx(raw: string): Token[] {
  // Cargo allows legacy `/` syntax (e.g. `MIT/Apache-2.0`) as a synonym for `OR`.
  const normalized = raw.replace(/\s*\/\s*/g, ' OR ').trim()
  const tokens: Token[] = []
  let i = 0
  while (i < normalized.length) {
    const ch = normalized[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' })
      i++
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' })
      i++
      continue
    }
    let end = i
    while (end < normalized.length && !/[\s()]/.test(normalized[end])) end++
    const word = normalized.slice(i, end)
    i = end
    if (word === 'AND' || word === 'OR') {
      tokens.push({ type: 'op', value: word })
    } else if (word === 'WITH' && tokens.length > 0 && tokens[tokens.length - 1].type === 'id') {
      // Attach `WITH <exception>` to the preceding licence identifier.
      while (i < normalized.length && /\s/.test(normalized[i])) i++
      let exEnd = i
      while (exEnd < normalized.length && !/[\s()]/.test(normalized[exEnd])) exEnd++
      const exception = normalized.slice(i, exEnd)
      i = exEnd
      const prev = tokens[tokens.length - 1]
      if (prev.type === 'id' && exception) {
        prev.value = `${prev.value} WITH ${exception}`
      } else {
        throw new Error(`Malformed WITH clause in licence expression: ${raw}`)
      }
    } else {
      tokens.push({ type: 'id', value: word })
    }
  }
  return tokens
}

function isIdentifierAllowed(id: string, pkgName: string): boolean {
  if (ALLOWED_PERMISSIVE_LICENCES.has(id)) return true
  const reviewed = REVIEWED_LICENCE_EXCEPTIONS[id]
  return Boolean(reviewed && reviewed.has(pkgName))
}

/**
 * Evaluates whether an SPDX expression is compatible with BeadSpec+'s policy
 * in docs/developers/licences.md for a given linked package/crate name.
 */
export function evaluateLicenceExpression(
  expression: string,
  pkgName: string,
): { ok: boolean; reason?: string } {
  const trimmed = expression.trim()
  if (!trimmed) return { ok: false, reason: 'Licence is missing' }

  let tokens: Token[]
  try {
    tokens = tokenizeSpdx(trimmed)
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
  if (tokens.length === 0) return { ok: false, reason: 'Licence is empty' }

  let pos = 0
  const rejectedIds: string[] = []

  const parseOr = (): boolean => {
    let left = parseAnd()
    while (pos < tokens.length) {
      const tok = tokens[pos]
      if (tok.type === 'op' && tok.value === 'OR') {
        pos++
        const right = parseAnd()
        left = left || right
      } else {
        break
      }
    }
    return left
  }

  const parseAnd = (): boolean => {
    let left = parsePrimary()
    while (pos < tokens.length) {
      const tok = tokens[pos]
      if (tok.type === 'op' && tok.value === 'AND') {
        pos++
        const right = parsePrimary()
        left = left && right
      } else {
        break
      }
    }
    return left
  }

  const parsePrimary = (): boolean => {
    const tok = tokens[pos]
    if (!tok) throw new Error(`Unexpected end of licence expression: ${expression}`)
    if (tok.type === 'lparen') {
      pos++
      const value = parseOr()
      const close = tokens[pos]
      if (!close || close.type !== 'rparen') {
        throw new Error(`Unclosed parenthesis in licence expression: ${expression}`)
      }
      pos++
      return value
    }
    if (tok.type === 'id') {
      pos++
      const allowed = isIdentifierAllowed(tok.value, pkgName)
      if (!allowed) rejectedIds.push(tok.value)
      return allowed
    }
    throw new Error(`Unexpected token in licence expression: ${expression}`)
  }

  try {
    const ok = parseOr()
    if (pos !== tokens.length) {
      return { ok: false, reason: `Could not parse full licence expression: ${expression}` }
    }
    if (ok) return { ok: true }
    const unique = [...new Set(rejectedIds)]
    const needsReview = unique.filter(id => id in REVIEWED_LICENCE_EXCEPTIONS)
    if (needsReview.length > 0 && needsReview.length === unique.length) {
      return {
        ok: false,
        reason: `${needsReview.join(', ')} requires review and source attribution in docs/developers/licences.md`,
      }
    }
    return {
      ok: false,
      reason: `Disallowed or unreviewed licence: ${unique.join(', ')}`,
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

export function validateLibraryLicence(
  ecosystem: 'frontend' | 'rust',
  entry: Pick<CreditLibrary, 'name' | 'version' | 'license' | 'url'>,
): LicenceViolation | null {
  const result = evaluateLicenceExpression(entry.license, entry.name)
  if (!result.ok) {
    return {
      ecosystem,
      name: entry.name,
      version: entry.version,
      license: entry.license,
      reason: result.reason ?? 'Disallowed licence',
    }
  }
  if (entry.license.includes('MPL-2.0') && (!entry.url || !entry.url.startsWith('https://'))) {
    return {
      ecosystem,
      name: entry.name,
      version: entry.version,
      license: entry.license,
      reason: 'MPL-2.0 requires an HTTPS source URL (section 3.2)',
    }
  }
  return null
}

export function validateCreditsManifest(manifest: CreditsManifest): LicenceViolation[] {
  const violations: LicenceViolation[] = []
  for (const pkg of manifest.frontend) {
    const violation = validateLibraryLicence('frontend', pkg)
    if (violation) violations.push(violation)
  }
  for (const crate of manifest.rust) {
    const violation = validateLibraryLicence('rust', crate)
    if (violation) violations.push(violation)
  }
  return violations
}
