/**
 * Whether commits, pull requests and diffs are shown at all. Every place that offers them
 * asks here, so one setting can hide them all.
 */
export function useCodeChangesEnabled(): boolean {
  return true
}
