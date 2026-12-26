import type {
  OutsideIssue, TrackerConnection, TrackerConnectionInfo, TrackerError, TrackerKind,
  TrackerSyncDirection, TrackerSyncPreview, TrackerSyncResult,
} from '../bindings'
import issuesJsonl from '../../test-data/harbor/issues.jsonl?raw'
import project from '../../test-data/harbor/project.json'
import dataset from '../../test-data/harbor/trackers.json'
import { loadIssues, type SeedIssue } from '../../test-data/seed'
import { loadTrackers, trackerLinks, type Tracker, type TrackerId, type TrackerLink } from '../../test-data/trackers'
import { TRACKER_SETTINGS_KEY, TRACKERS as FACTS } from '../lib/trackers/trackers'
// Only the type: the store reads what is saved as soon as it loads.
import type { TrackerSettings } from '../stores/trackerSettings'
import { NOW, PROJECT_PATH } from './data'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

// The issue trackers of the sample project. The mock servers in scripts/trackers use the same data.

export const TRACKERS: Record<TrackerId, Tracker> = loadTrackers(dataset, project, NOW).trackers

/** Every upstream issue with its bead, OpenSpec change, pull request and sync state. */
export const TRACKER_LINKS: TrackerLink<SeedIssue>[] = trackerLinks(TRACKERS, loadIssues(issuesJsonl, project, { now: NOW }))

const ADDRESSES: Record<TrackerKind, { address: string; account: string; variable: string }> = {
  linear: { address: 'https://api.linear.app', account: '', variable: 'LINEAR_API_KEY' },
  jira: { address: 'https://harbor.jira.example', account: '', variable: 'JIRA_API_TOKEN' },
  github: { address: 'https://github.example', account: '', variable: 'GITHUB_TOKEN' },
  gitlab: { address: 'https://gitlab.example', account: '', variable: 'GITLAB_TOKEN' },
}

/** The settings that an earlier session would have saved. */
export function seedTrackerSettings({ tracker }: Pick<DemoOptions, 'tracker'>, storage: Storage = window.localStorage) {
  if (tracker === 'off') return
  const kind = tracker === 'unfinished' ? 'linear' : tracker
  const settings: TrackerSettings = { enabled: true, tracker: kind, places: {} }
  if (tracker !== 'none' && tracker !== 'unfinished') {
    const { address, account } = ADDRESSES[tracker]
    settings.places[tracker] = { address, account, project: TRACKERS[tracker].project.key }
  }
  storage.setItem(TRACKER_SETTINGS_KEY, JSON.stringify({ [PROJECT_PATH]: settings }))
}

const STATES: Record<string, OutsideIssue['state']> = { open: 'open', closed: 'closed' }

function outsideIssue({ tracker, key, url, issue }: TrackerLink<SeedIssue>): OutsideIssue {
  const { states } = TRACKERS[tracker]
  return {
    key, url, title: issue.title, state_name: issue.state, labels: issue.labels, updated_at: issue.updatedAt,
    state: STATES[states.find(({ name }) => name === issue.state)!.status] ?? 'in_progress',
    // GitHub and GitLab have no field for it.
    priority: tracker === 'linear' || tracker === 'jira' ? issue.priority : null,
    assignee: issue.assignee && dataset.people[issue.assignee as keyof typeof dataset.people].name,
  }
}

function extraIssues(kind: TrackerKind, count: number): OutsideIssue[] {
  const { key, name } = TRACKERS[kind].project
  return Array.from({ length: count }, (_, index) => ({
    key: kind === 'linear' || kind === 'jira' ? `${key}-${1000 + index}` : `#${1000 + index}`,
    title: `Request ${index + 1} from the ${name} office`,
    state: 'open', state_name: 'Open', priority: null, assignee: null, labels: [], url: null,
    updated_at: new Date(NOW - index * 60_000).toISOString(),
  }))
}

type TrackerHandlers = Pick<CommandHandlers,
  'inspectTrackerConnection' | 'saveTrackerToken' | 'forgetTrackerToken' | 'listTrackerBeads' | 'readTrackerIssues' | 'stopTrackerReading' | 'previewTrackerSync' | 'runTrackerSync'>

/** Contacts nothing. The messages are those of src-tauri/src/trackers. */
function syncFlag(kind: TrackerKind, direction: TrackerSyncDirection) {
  if (direction === 'both') return ''
  return kind === 'github' || kind === 'gitlab' ? ` --${direction}-only` : ` --${direction}`
}

export function createTrackerHandlers(
  options: DemoOptions,
  demo: DemoProject,
  requireWritable?: (projectPath: string) => void,
): TrackerHandlers {
  const { trackerState } = options
  let hasToken = trackerState !== 'no-token'

  const error = (kind: TrackerError['kind'], message: string, more: Partial<TrackerError> = {}) =>
    fail({ kind, message, detail: null, retry_after_seconds: null, ...more })

  function info(connection: TrackerConnection): TrackerConnectionInfo {
    if (!connection.project.trim()) return error('invalid', 'Enter the project.')
    const { address: usual, variable } = ADDRESSES[connection.kind]
    const address = connection.address.trim() || (connection.kind === 'jira' ? '' : usual)
    if (!address.startsWith('https://')) return error('invalid', 'The address must start with https://.')
    return {
      connection: { ...connection, address, project: connection.project.trim() },
      host: new URL(address).host, credential: hasToken ? 'session' : null, token_variable: variable,
    }
  }

  return {
    inspectTrackerConnection: info,
    saveTrackerToken: connection => { info(connection); hasToken = true; return info(connection) },
    forgetTrackerToken: connection => { hasToken = false; return info(connection) },
    listTrackerBeads: (_path, { kind }) => {
      if (options.scenario === 'error') return fail('connection_failed: connection refused (127.0.0.1:3307)')
      const links = new Map(TRACKER_LINKS.filter(link => link.tracker === kind && link.bead).map(link => [link.bead!.id, link]))
      return [...demo.tasks.values()].map(({ id, title, status, priority, task_type, updated_at, labels }) => {
        const link = links.get(id)
        return {
          id, title, status, priority, task_type, updated_at,
          changes: labels.filter(label => label.startsWith('openspec:')).map(label => label.slice('openspec:'.length)),
          external_ref: link?.url ?? null,
          link: link ? { kind: 'issue', key: link.key } : { kind: 'none' },
        }
      })
    },
    stopTrackerReading: () => null,
    readTrackerIssues: connection => {
      const { host } = info(connection)
      const { name } = FACTS[connection.kind]
      if (!hasToken) return error('no_token', `BeadSpec+ needs a ${name} token to read the issues.`)
      switch (trackerState) {
        case 'wrong-token': return error('wrong_token', `${name} does not accept the token. It may be wrong or expired.`, { detail: `${host} answered with status 401.` })
        case 'offline': return error('offline', `${host} cannot be reached. Check the internet connection, VPN and address.`)
        case 'rate-limited': return error('rate_limited', `${name} allows no more requests for now.`, { detail: `${host} answered with status 429.`, retry_after_seconds: 1500 })
      }
      const issues = TRACKER_LINKS.filter(link => link.tracker === connection.kind).map(outsideIssue)
      return {
        issues: [...issues, ...extraIssues(connection.kind, options.trackerIssues)],
        read_at: new Date().toISOString(), capped: false, pull_requests: [], requests: 1,
      }
    },
    previewTrackerSync: (_projectPath, kind, direction): TrackerSyncPreview => {
      const flag = syncFlag(kind, direction)
      const commandPreview = `bd ${kind} sync${flag} --dry-run`
      const name = FACTS[kind].name
      const toCreate = direction === 'push'
        ? [`Would create ${name} issue for bd-42: Refresh sync state`]
        : [`Would create bead for ${name} #108: Investigate webhook retries`]
      const toUpdate = [`Would update status for ${name} #104 (open -> in_progress)`]
      const conflicts = direction === 'both'
        ? [`CONFLICT: ${name} #101 title differs locally and in ${name}`]
        : []
      const rawOutput = [
        `Dry run (${commandPreview})`,
        ...toCreate,
        ...toUpdate,
        ...conflicts,
      ].join('\n')
      return {
        direction,
        command_preview: commandPreview,
        to_create: toCreate,
        to_update: toUpdate,
        conflicts,
        raw_output: rawOutput,
        not_understood: [],
        state: 'changes',
      }
    },
    runTrackerSync: (projectPath, kind, direction: TrackerSyncDirection): TrackerSyncResult => {
      requireWritable?.(projectPath)
      const flag = syncFlag(kind, direction)
      const commandPreview = `bd ${kind} sync${flag}`
      const name = FACTS[kind].name
      const summary = `Synced with ${name} (${direction}).`
      return {
        direction,
        command_preview: commandPreview,
        succeeded: true,
        summary,
        raw_output: `${summary}\nUpdated 1 issue, created 1 issue.`,
      }
    },
  }
}
