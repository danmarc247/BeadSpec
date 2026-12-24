import type { TrackerConnection, TrackerKind } from '../../../bindings'

/** Where a service runs. The guide and the form show only what one of them needs. */
export type VariantId = 'cloud' | 'residency' | 'server'
export type GuidePlace = Pick<TrackerConnection, 'address' | 'project' | 'account'>

export const JIRA_CLOUD = '.atlassian.net'
export const GITHUB_RESIDENCY = '.ghe.com'

/** Null unless the text is an address that BeadSpec+ would use. */
function parse(address: string): URL | null {
  try {
    const url = new URL(address.trim())
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

/** The address that people open in the browser, without a slash at the end. Empty if there is none. */
export function webAddress(kind: TrackerKind, address: string): string {
  const url = parse(address)
  if (!url) return ''
  const { hostname } = url
  if (kind === 'linear') return 'https://linear.app'
  if (kind === 'github') {
    if (hostname === 'api.github.com' || hostname === 'www.github.com') return 'https://github.com'
    if (hostname.endsWith(GITHUB_RESIDENCY)) return `https://${hostname.replace(/^api\./, '')}`
    return url.origin
  }
  if (hostname.endsWith(JIRA_CLOUD) || hostname === 'gitlab.com') return url.origin
  return url.origin + url.pathname.replace(/\/(api\/v4\/?)?$/, '')
}

export function variantOf(kind: TrackerKind, { address, account }: Pick<GuidePlace, 'address' | 'account'>): VariantId {
  if (kind === 'linear') return 'cloud'
  const web = webAddress(kind, address)
  if (kind === 'jira') return !address.trim() || account.trim() || web.endsWith(JIRA_CLOUD) ? 'cloud' : 'server'
  if (!address.trim() || web === 'https://github.com' || web === 'https://gitlab.com') return 'cloud'
  return kind === 'github' && web.endsWith(GITHUB_RESIDENCY) ? 'residency' : 'server'
}
