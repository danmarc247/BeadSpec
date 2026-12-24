import { parseWslPath } from '../../../lib/projectPath'

/**
 * Quotes one argument for a POSIX shell, or for PowerShell and cmd when it is a
 * Windows path. Double quotes still expand some characters, so an argument with
 * one of those never gets them.
 */
export function quoteArg(arg: string): string {
  if (/^[\w@%+=:,./~-]+$/.test(arg)) return arg
  if (/^([A-Za-z]:|\\)\\[^"$`%!]*$/.test(arg)) return `"${arg}"`
  return `'${arg.replace(/'/g, "'\\''")}'`
}

/** The folder without the SSH part. Commands for a remote city run on its host. */
export function folderOf(address: string): string {
  return parseWslPath(address)?.linuxPath ?? address.replace(/^ssh:\/\/[^/]+/, '')
}

export function hostOf(address: string): string | null {
  const wsl = parseWslPath(address)
  if (wsl) return 'WSL (' + wsl.distro + ')'
  return /^ssh:\/\/([^/]+)/.exec(address)?.[1] ?? null
}

/** A project in WSL, opened from Windows. Its tools and settings are inside WSL. */
export function isInWsl(path: string): boolean {
  return /^[\\/]{2}(\?[\\/]UNC[\\/])?wsl(\.localhost|\$)[\\/]/i.test(path)
}

export function shellCommand(...args: string[]): string {
  return args.map(quoteArg).join(' ')
}

/** A gc command for one city. */
export function gcCommand(cityPath: string, ...args: string[]): string {
  return shellCommand('gc', '--city', folderOf(cityPath), ...args)
}
