import type { ProjectMeta } from '../bindings'

const WSL_PREFIXES = [
  '\\\\?\\unc\\wsl.localhost\\',
  '\\\\?\\unc\\wsl$\\',
  '\\\\wsl.localhost\\',
  '\\\\wsl$\\',
  '//wsl.localhost/',
  '//wsl$/',
  'wsl://',
] as const

export interface ParsedWslPath {
  distro: string
  linuxPath: string
}

const VALID_WSL_DISTRO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * Parse a WSL UNC path (`\\wsl.localhost\<distro>\...`, `\\wsl$\<distro>\...`,
 * forward-slash or `\\?\UNC\` variants) or `wsl://<distro>/...` URI.
 */
export function parseWslPath(raw: string): ParsedWslPath | null {
  const lower = raw.toLowerCase()
  const matched = WSL_PREFIXES.find(prefix => lower.startsWith(prefix))
  if (!matched) return null

  const remainder = raw.slice(matched.length)
  if (!remainder) return null

  const sepIdx = remainder.search(/[\\/]/)
  const distro = sepIdx === -1 ? remainder : remainder.slice(0, sepIdx)
  if (!VALID_WSL_DISTRO.test(distro) || distro.endsWith('.')) return null

  const rest = sepIdx === -1 ? '' : remainder.slice(sepIdx + 1).replace(/\\/g, '/')
  const parts = rest.split('/').filter(Boolean)
  return {
    distro,
    linuxPath: parts.length === 0 ? '/' : `/${parts.join('/')}`,
  }
}

export function isWslProject(path: string): boolean {
  return parseWslPath(path) !== null
}

export function isSshProject(path: string): boolean {
  return path.startsWith('ssh://')
}

/** Extract the final directory name from POSIX, Windows, WSL UNC, or SSH paths. */
export function projectBaseName(path: string): string {
  const wsl = parseWslPath(path)
  if (wsl) {
    const seg = wsl.linuxPath.split('/').filter(Boolean).pop()
    return seg ?? wsl.distro
  }
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.pop() ?? path
}

/** Short origin label for remote or WSL workspaces, or null for local projects. */
export function projectOriginTag(path: string): string | null {
  const wsl = parseWslPath(path)
  if (wsl) return `WSL · ${wsl.distro}`
  if (isSshProject(path)) return 'SSH'
  return null
}

/** Combine discovered and persisted projects without duplicate project_path entries. */
export function mergeProjects(
  discovered: readonly ProjectMeta[],
  saved: readonly ProjectMeta[],
): ProjectMeta[] {
  const seen = new Set<string>()
  const merged: ProjectMeta[] = []
  for (const project of [...discovered, ...saved]) {
    if (seen.has(project.project_path)) continue
    seen.add(project.project_path)
    merged.push(project)
  }
  return merged
}
