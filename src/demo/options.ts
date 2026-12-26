import type { AppSettings } from '../stores/settingsStore'

/**
 * URL options of the demo page. docs-site/contributing/testing.md explains them to
 * contributors; keep both in step.
 */
const CHOICES = {
  sample: ['harbor', 'zipbox'],
  project: ['local', 'remote'],
  scenario: [
    'default', 'no-project', 'first-run', 'empty', 'unlabelled', 'loading',
    'connecting', 'error', 'connect-error', 'bd-missing', 'shared-server', 'shared-server-refused',
    'openspec-only', 'gascity-only', 'beads-only', 'all-closed',
  ],
  has: ['everything', 'no-openspec', 'nothing'],
  theme: ['oled', 'dark', 'light', 'cream', 'system'],
  density: ['default', 'compact', 'comfortable'],
  advanced: ['on', 'off'],
  gitnexus: ['fresh', 'stale', 'off', 'unindexed', 'broken', 'outdated', 'too-large'],
  git: ['on', 'none'],
  gh: ['on', 'missing', 'signed-out', 'offline', 'not-github'],
  openspec: ['on', 'off'],
  gascity: ['running', 'busy', 'stuck', 'small', 'starting', 'off', 'none', 'not-installed'],
  leftovers: ['off', 'on'],
  packs: ['some', 'none', 'broken', 'saved', 'unreachable', 'no-git', 'refused', 'taken-back'],
  progress: ['default', 'big', 'first-day', 'all-done', 'no-openspec', 'no-beads', 'beads-error', 'plans-error'],
  needs: ['default', 'none', 'failing'],
  ruflo: ['on', 'off'],
  rufloPart: ['on', 'off'],
  doctor: ['on', 'unsupported'],
  tools: ['preview', 'failing', 'missing', 'working', 'lost', 'setup', 'pinned'],
  update: ['in-app', 'page', 'command', 'wrong-signature'],
  place: [
    'found', 'empty', 'plans-only', 'folder-missing', 'not-a-folder', 'no-permission', 'ssh-missing', 'host-key-unknown',
    'host-key-changed', 'not-signed-in', 'host-not-found', 'host-unreachable', 'wsl-missing', 'distribution-missing', 'other',
  ],
  found: ['some', 'none'],
  wsl: ['on', 'off'],
  tracker: ['off', 'none', 'unfinished', 'linear', 'jira', 'github', 'gitlab'],
  trackerState: ['ready', 'no-token', 'wrong-token', 'offline', 'rate-limited'],
  sessions: ['off', 'ready', 'old', 'no-index', 'not-installed', 'slow', 'failing'],
  finished: ['none', 'single', 'bundle', 'history'],
  news: ['none', 'some', 'quiet'],
  agents: ['mixed', 'no-server'],
  environments: ['off', 'on'],
  editor: ['ask', 'chosen', 'remote', 'none'],
  edits: ['alone', 'conflict'],
  chat: ['off', 'new', 'unfinished', 'running', 'failed', 'blocked', 'discord'],
  shortcut: ['free', 'taken'],
  window: ['main', 'quick-capture', 'design'],
} as const

type Choices = { [K in keyof typeof CHOICES]: (typeof CHOICES)[K][number] }

export interface DemoOptions extends Choices {
  theme: AppSettings['theme']
  density: AppSettings['density']
  /** Identity the Focus view filters on. */
  actor: string
  /** Extra generated issues. */
  issues: number
  /** Workflow runs with eight steps each. */
  runs: number
  /** Extra generated OpenSpec changes. */
  changes: number
  /** Adds an OpenSpec change with this many requirements. */
  requirements: number
  /** Extra generated commits that name harbor-9k2.2. */
  commits: number
  /** Extra generated findings in a code scan. */
  findings: number
  /** Extra generated issues in the tracker. */
  trackerIssues: number
  /** Milliseconds added to every backend command. */
  delay: number
}

export function parseOptions(params: URLSearchParams): DemoOptions {
  /** The first choice is the default. */
  function choice<K extends keyof Choices>(name: K): Choices[K] {
    const allowed: readonly string[] = CHOICES[name]
    const value = params.get(name) ?? allowed[0]
    if (!allowed.includes(value)) {
      throw new Error(`Unknown demo option ${name}=${value}. Use one of: ${allowed.join(', ')}`)
    }
    return value as Choices[K]
  }

  function count(name: string): number {
    const value = params.get(name) ?? '0'
    if (!/^\d+$/.test(value)) throw new Error(`Demo option ${name}=${value} must be a whole number`)
    return Number(value)
  }

  return {
    sample: choice('sample'),
    project: choice('project'),
    scenario: choice('scenario'),
    has: choice('has'),
    theme: choice('theme'),
    density: choice('density'),
    advanced: choice('advanced'),
    gitnexus: choice('gitnexus'),
    git: choice('git'),
    gh: choice('gh'),
    openspec: choice('openspec'),
    gascity: choice('gascity'),
    leftovers: choice('leftovers'),
    packs: choice('packs'),
    progress: choice('progress'),
    needs: choice('needs'),
    ruflo: choice('ruflo'),
    rufloPart: choice('rufloPart'),
    doctor: choice('doctor'),
    tracker: choice('tracker'),
    trackerState: choice('trackerState'),
    tools: choice('tools'),
    update: choice('update'),
    place: choice('place'),
    found: choice('found'),
    wsl: choice('wsl'),
    sessions: choice('sessions'),
    finished: choice('finished'),
    news: choice('news'),
    agents: choice('agents'),
    environments: choice('environments'),
    editor: choice('editor'),
    edits: choice('edits'),
    chat: choice('chat'),
    shortcut: choice('shortcut'),
    window: choice('window'),
    actor: params.get('actor') ?? 'me',
    issues: count('issues'),
    runs: count('runs'),
    changes: count('changes'),
    requirements: count('requirements'),
    commits: count('commits'),
    findings: count('findings'),
    trackerIssues: count('trackerIssues'),
    delay: count('delay'),
  }
}
