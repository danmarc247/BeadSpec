import { HEALTH_TABS, tabName, type TabPlace } from '../tabs'

interface Setting {
  /** As the settings window shows it. */
  label: string
  /** More words to find it by. */
  words?: string
}

const tabs = (place: TabPlace, labels: readonly string[]): Setting[] => labels.map(label => ({ label: tabName(place, label), words: 'hide show' }))

/**
 * What the settings window holds, for its own search and for the command palette.
 * A section is a page of the window. settingsIndex.test.tsx compares this with the window itself.
 */
export const SETTINGS_INDEX: ReadonlyArray<{ section: string; keywords: string; settings: readonly Setting[] }> = [
  {
    section: 'Your view', keywords: 'modules workspace mode preset',
    settings: [
      { label: 'Role', words: 'developer project manager pm mode preset workspace' },
      { label: 'Advanced mode', words: 'power user diagnostics health activity memory code flows past sessions dolt binary paths environments' },
      { label: 'Unified Work sidebar', words: 'work all focus ready board sidebar compact inline switcher' },
      { label: 'OpenSpec', words: 'module plans' },
      ...tabs('view', ['OpenSpec']),
      { label: 'Gas City', words: 'module agents' },
      ...tabs('view', ['Gas City']),
      { label: 'Chat from Slack and Discord', words: 'message bot channel gas city agents' },
      { label: 'Git & PR / Code views', words: 'module github pull request gitnexus' },
      ...tabs('view', ['Code flows']),
      ...tabs('issue', ['Code changes', 'Impact']),
      { label: 'Ruflo integration', words: 'memory' },
      ...tabs('view', ['Memory', 'Needs you', 'All', 'Focus', 'Ready', 'Board', 'Progress', 'Costs', 'Health', 'Activity']),
      ...tabs('issue', ['Dependencies', 'Activity']),
      ...tabs('health', HEALTH_TABS.map(({ label }) => label)),
      { label: 'Your name', words: 'actor identity username me who' },
      { label: 'Setup', words: 'onboarding wizard first start welcome' },
      { label: 'Project permission', words: 'view only normal full remote read only edit write access governance' },
    ],
  },
  {
    section: 'Appearance', keywords: 'look colours',
    settings: [
      { label: 'Theme', words: 'dark oled black light cream system' },
      { label: 'Density', words: 'compact comfortable row height' },
      { label: 'Zoom', words: 'text size bigger smaller' },
      { label: 'Show tooltips', words: 'hover help' },
      { label: 'Hover delay', words: 'tooltips' },
    ],
  },
  {
    section: 'Notifications', keywords: 'messages',
    settings: [
      { label: 'Tell me when work is finished', words: 'mute silence off closed done' },
      { label: 'Issues', words: 'closed finished' },
      { label: 'Plans and specs', words: 'openspec finished' },
    ],
  },
  { section: 'Quick Capture', keywords: 'global', settings: [{ label: 'Shortcut', words: 'quick capture global key hotkey' }] },
  { section: 'Tools & Updates', keywords: 'install version upgrade bd openspec gitnexus release', settings: [{ label: 'Check for new versions automatically', words: 'updates daily' }] },
  {
    section: 'Integrations',
    keywords: 'overrides per project extensions catalogue plugins schemas stringer openspec-guard',
    settings: [
      { label: 'Project integrations', words: 'overrides per project openspec gas city ruflo git gitnexus trackers' },
      { label: 'Extensions', words: 'catalogue plugins schemas stringer openspec-guard mcp beads openspec gas city gitnexus' },
    ],
  },
  { section: 'Task source', keywords: 'tracker', settings: [{ label: 'Issue tracker', words: 'linear jira github gitlab token' }] },
  { section: 'Coding agents', keywords: 'ai claude codex opencode antigravity pi mcp skill', settings: [
    { label: 'Follow MCP context', words: 'agent window' },
    { label: 'Read local coding-agent token logs', words: 'claude codex opencode costs tokens spend usage' },
    { label: 'Search past sessions', words: 'cass history transcript conversation' },
  ] },
  { section: 'Agent environments', keywords: 't3 code paseo herdr rex paradev superset openchamber orca open in', settings: [] },
  {
    section: 'Environments & Web View',
    keywords: 'ssh wsl remote local demo companion pwa tailscale loopback web view',
    settings: [
      { label: 'Saved SSH hosts', words: 'remote linux host add' },
      { label: 'Web View companion server', words: 'http sse loopback 127.0.0.1 tailscale pwa' },
    ],
  },
  { section: 'Editor', keywords: 'open file', settings: [{ label: 'Open files in', words: 'editor program arguments line vs code cursor zed sublime jetbrains idea' }] },
  {
    section: 'Binary Paths', keywords: 'program command location diagnostics error log',
    settings: [
      { label: 'bd', words: 'beads path' },
      { label: 'openspec', words: 'path' },
      { label: 'ruflo', words: 'path' },
      { label: 'gitnexus', words: 'path' },
      { label: 'Diagnostics report', words: 'error log diagnostics crash panic copy folder' },
    ],
  },
  {
    section: 'Credits',
    keywords: 'about licences licenses authors libraries crates packages notices copyright open source mit apache',
    settings: [],
  },
]

export interface SettingsHit {
  page: string
  /** Missing when the page as a whole fits. */
  setting?: string
}

/** Pages and settings that contain every word, the ones with the word in their name first. */
export function searchSettings(query: string): SettingsHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const has = (text: string) => words.every(word => text.toLowerCase().includes(word))
  const hits = SETTINGS_INDEX.flatMap(({ section, keywords, settings }) => [
    ...(has(`${section} ${keywords}`) ? [{ page: section, named: has(section) }] : []),
    ...settings
      .filter(({ label, words: more = '' }) => has(`${label} ${more}`))
      .map(({ label }) => ({ page: section, setting: label, named: has(label) })),
  ])
  return [...hits.filter(hit => hit.named), ...hits.filter(hit => !hit.named)].map(({ named: _, ...hit }) => hit)
}
