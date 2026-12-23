import type { TrackerError } from '../../bindings'

/** The message of a tracker error, or of anything else that went wrong. */
export function problemOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) return String(error.message)
  return String(error)
}

/** What people can do about it. */
export function adviceFor({ kind, retry_after_seconds: seconds }: TrackerError): string | null {
  if (kind === 'rate_limited') return seconds ? `Try again in ${waitText(seconds)}.` : 'Try again later.'
  return null
}

function waitText(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`
  const minutes = Math.ceil(seconds / 60)
  return minutes < 90 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`
}

/** Problems that the settings can solve. */
export const isSetupProblem = ({ kind }: TrackerError): boolean =>
  kind === 'invalid' || kind === 'no_token' || kind === 'wrong_token' || kind === 'no_access' || kind === 'not_found'
