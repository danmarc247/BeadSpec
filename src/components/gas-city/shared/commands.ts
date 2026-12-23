/** Quotes one argument for a POSIX shell, or for PowerShell and cmd when it is a Windows path. */
export function quoteArg(arg: string): string {
  if (/^[\w@%+=:,./~-]+$/.test(arg)) return arg
  if (/^([A-Za-z]:)?\\/.test(arg)) return `"${arg}"`
  return `'${arg.replace(/'/g, "'\\''")}'`
}

/** The folder without the SSH part. Commands for a remote city run on its host. */
export function folderOf(address: string): string {
  return address.replace(/^ssh:\/\/[^/]+/, '')
}

export function hostOf(address: string): string | null {
  return /^ssh:\/\/([^/]+)/.exec(address)?.[1] ?? null
}

export function shellCommand(...args: string[]): string {
  return args.map(quoteArg).join(' ')
}

/** A gc command for one city. */
export function gcCommand(cityPath: string, ...args: string[]): string {
  return shellCommand('gc', '--city', folderOf(cityPath), ...args)
}
