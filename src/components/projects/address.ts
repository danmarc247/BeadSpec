const PART = '[A-Za-z0-9._][A-Za-z0-9._-]*'
const HOST = new RegExp(`^(?:${PART}@)?${PART}(?::\\d{1,5})?$`)

/** What is wrong with a host as typed, or null. The backend checks it again before it is used. */
export function hostProblem(host: string): string | null {
  if (!host) return 'Enter the name of the host, such as build-box or me@build-box.'
  return HOST.test(host) ? null : 'A host has only letters, digits, dots, dashes and underscores, such as me@build-box:22.'
}

/** Turns a leading `~` into the home folder there. Null while that folder is not known. */
export function expandHome(folder: string, home: string | null): string | null {
  if (!/^~(\/|$)/.test(folder)) return folder.startsWith('/') ? folder : `/${folder}`
  return home === null ? null : `${home.replace(/\/$/, '')}${folder.slice(1)}`
}

