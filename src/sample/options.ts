import type { SampleOptions } from '../lib/learn/sample'

/** The address of the sample carries its options, so a new start needs no message between the windows. */
export function sampleAddress({ role, theme, density, changes, tracker }: SampleOptions): string {
  return `/sample/sample.html?${new URLSearchParams({ role, theme, density, changes: JSON.stringify(changes), ...(tracker && { tracker }) })}`
}

export function readSampleOptions(params: URLSearchParams): SampleOptions {
  return {
    role: params.get('role') === 'manager' ? 'manager' : 'developer',
    theme: (params.get('theme') ?? 'dark') as SampleOptions['theme'],
    density: (params.get('density') ?? 'default') as SampleOptions['density'],
    tracker: params.get('tracker') === 'jira' ? 'jira' : undefined,
    changes: JSON.parse(params.get('changes') ?? '[]') as SampleOptions['changes'],
  }
}
