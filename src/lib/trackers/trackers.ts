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
  /** The rights of the token. The guide has its name. */
  tokenHint: string
  /** The same name as in `TrackerKind::token_variable`, which decides. */
  tokenVariable: string
}

export const TRACKERS: Record<TrackerKind, TrackerFacts> = {
  linear: {
    kind: 'linear',
    name: 'Linear',
    projectLabel: 'Team key',
    projectHint: 'The first part of an issue name: HAR in HAR-42.',
    projectExample: 'HAR',
    address: 'https://api.linear.app',
    tokenHint: 'Give it the permission Read only.',
    tokenVariable: 'LINEAR_API_KEY',
  },
  jira: {
    kind: 'jira',
    name: 'Jira',
    projectLabel: 'Project key',
    projectHint: 'The first part of an issue name: HRB in HRB-101.',
    projectExample: 'HRB',
    address: '',
    tokenHint: 'It can do everything that your account can do.',
    tokenVariable: 'JIRA_API_TOKEN',
  },
  github: {
    kind: 'github',
    name: 'GitHub',
    projectLabel: 'Project',
    projectHint: 'Owner and name, as in the web address.',
    projectExample: 'owner/name',
    address: 'https://api.github.com',
    tokenHint: 'It needs Issues: Read-only for this repository.',
    tokenVariable: 'GITHUB_TOKEN',
  },
  gitlab: {
    kind: 'gitlab',
    name: 'GitLab',
    projectLabel: 'Project',
    projectHint: 'Group, subgroups and name, as in the web address.',
    projectExample: 'group/name',
    address: 'https://gitlab.com',
    tokenHint: 'It needs the scope read_api. A project access token works too.',
    tokenVariable: 'GITLAB_TOKEN',
  },
}

export const TRACKER_KINDS = ['linear', 'jira', 'github', 'gitlab'] as const satisfies TrackerKind[]

export const isTrackerKind = (value: unknown): value is TrackerKind =>
  (TRACKER_KINDS as readonly unknown[]).includes(value)

export const TRACKER_SETTINGS_KEY = 'beadspec:trackers'
