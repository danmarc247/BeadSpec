interface Setting {
  /** As the settings window shows it. */
  label: string
  /** More words to find it by. */
  words?: string
}

/**
 * What the settings window holds, so that the command palette can lead there.
 * settingsIndex.test.tsx compares this with the window itself.
 */
export const SETTINGS_INDEX: ReadonlyArray<{ section: string; keywords: string; settings: readonly Setting[] }> = [
  {
    section: 'Modules & Workspace Mode', keywords: 'developer project manager pm preset',
    settings: [
      { label: 'Setup', words: 'onboarding wizard first start welcome' },
      { label: 'Workspace preset', words: 'developer pm mode manager' },
      { label: 'OpenSpec', words: 'module plans' },
      { label: 'Gas City', words: 'module agents' },
      { label: 'Git & PR / Code views', words: 'module github pull request gitnexus' },
      { label: 'Issue tracker', words: 'linear jira github gitlab tracker' },
    ],
  },
  { section: 'Integrations', keywords: '', settings: [{ label: 'Ruflo integration', words: 'memory' }] },
  { section: 'Agents & Environments', keywords: 'claude codex opencode antigravity pi mcp skill', settings: [] },
  { section: 'Tools & Updates', keywords: 'install version upgrade bd openspec gitnexus', settings: [] },
  { section: 'Binary Paths', keywords: 'bd openspec ruflo gitnexus dolt program command location', settings: [] },
  { section: 'Identity', keywords: '', settings: [{ label: 'Actor (your username)', words: 'name me who' }] },
  { section: 'Quick Capture', keywords: 'global hotkey', settings: [{ label: 'Shortcut', words: 'quick capture global key' }] },
  {
    section: 'Appearance', keywords: 'look colours',
    settings: [
      { label: 'Theme', words: 'dark oled black light cream system' },
      { label: 'Density', words: 'compact comfortable row height' },
      { label: 'Zoom', words: 'text size bigger smaller' },
    ],
  },
  { section: 'Tooltips', keywords: 'hover help delay', settings: [{ label: 'Show tooltips' }, { label: 'Hover delay' }] },
  { section: 'Notifications', keywords: 'messages mute assigned unblocked comments', settings: [] },
]
