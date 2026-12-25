import type { IconName } from '../ui/Icon'

export interface SettingsPage {
  title: string
  /** One sentence under the title. */
  summary: string
  icon: IconName
  /** Heading in the list, shown above the first page of the group. */
  group?: string
}

/** Every page of the settings window, in order. A new page is one more entry here, in SettingsWindow.tsx and in settingsIndex.ts. */
export const SETTINGS_PAGES = {
  view: { title: 'Your view', summary: 'Which parts BeadSpec+ shows, and which wording it uses.', icon: 'UserCog' },
  appearance: { title: 'Appearance', summary: 'Colours and sizes.', icon: 'SunMoon' },
  notifications: { title: 'Notifications', summary: 'When BeadSpec+ sends notifications.', icon: 'Bell' },
  capture: { title: 'Quick Capture', summary: 'Create an issue from any program.', icon: 'Keyboard' },
  tools: { title: 'Tools & Updates', summary: 'What is installed, and in which version.', icon: 'Package', group: 'Connections' },
  integrations: { title: 'Integrations', summary: 'Per-project integration switches and curated extensions.', icon: 'Plug', group: 'Connections' },
  sources: { title: 'Task source', summary: 'Another tracker that your team uses.', icon: 'Ticket', group: 'Connections' },
  agents: { title: 'Coding agents', summary: 'Which of your agents are connected to BeadSpec+.', icon: 'Bot', group: 'Connections' },
  environments: { title: 'Agent environments', summary: 'What works with Herdr, T3 Code, Paseo and others. Optional.', icon: 'AppWindow', group: 'Connections' },
  remote: { title: 'Environments & Web View', summary: 'Local, WSL, remote SSH hosts, and the loopback web companion server.', icon: 'Server', group: 'Connections' },
  editor: { title: 'Editor', summary: 'Which program opens the files of a project.', icon: 'SquarePen', group: 'Connections' },
  paths: { title: 'Binary Paths', summary: 'Only needed when BeadSpec+ does not find a program automatically.', icon: 'Wrench', group: 'Advanced' },
  credits: { title: 'Credits', summary: 'Authors, libraries, external tools and their licences.', icon: 'Scale', group: 'About' },
} satisfies Record<string, SettingsPage>

export type SettingsPageId = keyof typeof SETTINGS_PAGES
