import type { TrackerKind } from '../../bindings'

export interface TrackerFacts {
  kind: TrackerKind
  name: string
  /** What the tracker calls the place where issues are. */
  projectLabel: string
  projectHint: string
  projectExample: string
  /** The usual address. Empty if everyone has their own. */
  address: string
  /** Which token to create, with no more rights than reading. */
  tokenHint: string
}

export const TRACKERS: Record<TrackerKind, TrackerFacts> = {
  linear: {
    kind: 'linear',
    name: 'Linear',
    projectLabel: 'Team key',
    projectHint: 'The first part of an issue name: HAR in HAR-42.',
    projectExample: 'HAR',
    address: 'https://api.linear.app',
    tokenHint: 'A personal API key. Give it the Read permission only.',
  },
  jira: {
    kind: 'jira',
    name: 'Jira',
    projectLabel: 'Project key',
    projectHint: 'The first part of an issue name: HRB in HRB-101.',
    projectExample: 'HRB',
    address: '',
    tokenHint: 'An API token of your account, without scopes. For Jira Data Center: a personal access token.',
  },
  github: {
    kind: 'github',
    name: 'GitHub',
    projectLabel: 'Project',
    projectHint: 'Owner and name, as in the web address.',
    projectExample: 'owner/name',
    address: 'https://api.github.com',
    tokenHint: 'A fine-grained token for this project. It needs Issues: Read-only.',
  },
  gitlab: {
    kind: 'gitlab',
    name: 'GitLab',
    projectLabel: 'Project',
    projectHint: 'Group and name, as in the web address.',
    projectExample: 'group/name',
    address: 'https://gitlab.com',
    tokenHint: 'A project or personal access token with the scope read_api.',
  },
}

export const TRACKER_KINDS = ['linear', 'jira', 'github', 'gitlab'] as const satisfies TrackerKind[]

export const isTrackerKind = (value: unknown): value is TrackerKind =>
  (TRACKER_KINDS as readonly unknown[]).includes(value)

export const TRACKER_SETTINGS_KEY = 'beadspec:trackers'
