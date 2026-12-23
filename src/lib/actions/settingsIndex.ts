interface Setting {
  /** As the settings window shows it. */
  label: string
  /** More words to find it by. */
  words?: string
}

/**
 * What the settings window holds, for its own search and for the command palette.
 * A section is a page of the window. settingsIndex.test.tsx compares this with the window itself.
 */
export const SETTINGS_INDEX: ReadonlyArray<{ section: string; keywords: string; settings: readonly Setting[] }> = [
  {
    section: 'Your view', keywords: 'modules workspace mode preset',
    settings: [
      { label: 'Role', words: 'developer project manager pm mode preset workspace' },
      { label: 'OpenSpec', words: 'module plans' },
      { label: 'Gas City', words: 'module agents' },
      { label: 'Git & PR / Code views', words: 'module github pull request gitnexus' },
      { label: 'Ruflo integration', words: 'memory' },
      { label: 'Your name', words: 'actor identity username me who' },
    ],
  },
  {
    section: 'Appearance', keywords: 'look colours',
    settings: [
      { label: 'Theme', words: 'dark light system' },
      { label: 'Density', words: 'compact comfortable row height' },
      { label: 'Zoom', words: 'text size bigger smaller' },
      { label: 'Show tooltips', words: 'hover help' },
      { label: 'Hover delay', words: 'tooltips' },
    ],
  },
  {
    section: 'Notifications', keywords: 'messages',
    settings: [
      { label: 'Global mute', words: 'silence off' },
      { label: 'Task assigned' },
      { label: 'Unblocked' },
      { label: 'Comments' },
    ],
  },
  { section: 'Quick Capture', keywords: 'global', settings: [{ label: 'Shortcut', words: 'quick capture global key hotkey' }] },
  { section: 'Tools & Updates', keywords: 'install version upgrade bd openspec gitnexus', settings: [] },
  { section: 'Task source', keywords: 'tracker', settings: [{ label: 'Upstream Task Source', words: 'linear jira github gitlab tracker' }] },
  { section: 'Coding agents', keywords: 'ai claude codex', settings: [{ label: 'Follow MCP context', words: 'agent window' }] },
  {
    section: 'Binary Paths', keywords: 'program command location',
    settings: [
      { label: 'bd', words: 'beads path' },
      { label: 'openspec', words: 'path' },
      { label: 'ruflo', words: 'path' },
      { label: 'gitnexus', words: 'path' },
      { label: 'dolt', words: 'database path' },
    ],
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
