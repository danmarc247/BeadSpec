import type { ComponentType } from 'react'
import { AgentEnvironmentsPage } from '../agent-environments/AgentEnvironmentsPage'
import type { IconName } from '../ui/Icon'
import { AppearancePage } from './pages/AppearancePage'
import { BinaryPathsPage } from './pages/BinaryPathsPage'
import { CodingAgentsPage } from './pages/CodingAgentsPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { QuickCapturePage } from './pages/QuickCapturePage'
import { TaskSourcePage } from './pages/TaskSourcePage'
import { ToolsPage } from './pages/ToolsPage'
import { YourViewPage } from './pages/YourViewPage'

export interface SettingsPage {
  title: string
  /** One sentence under the title. */
  summary: string
  icon: IconName
  /** Heading in the list, shown above the first page of the group. */
  group?: string
  Page: ComponentType
}

/** Every page of the settings window, in order. A new page is one more entry here and one in settingsIndex.ts. */
export const SETTINGS_PAGES = {
  view: { title: 'Your view', summary: 'Which parts BeadSpec shows, and which wording it uses.', icon: 'UserCog', Page: YourViewPage },
  appearance: { title: 'Appearance', summary: 'Colours and sizes.', icon: 'SunMoon', Page: AppearancePage },
  notifications: { title: 'Notifications', summary: 'When BeadSpec sends notifications.', icon: 'Bell', Page: NotificationsPage },
  capture: { title: 'Quick Capture', summary: 'Create an issue from any program.', icon: 'Keyboard', Page: QuickCapturePage },
  tools: { title: 'Tools & Updates', summary: 'What is installed, and in which version.', icon: 'Package', group: 'Connections', Page: ToolsPage },
  sources: { title: 'Task source', summary: 'Another tracker that your team uses.', icon: 'Ticket', group: 'Connections', Page: TaskSourcePage },
  agents: { title: 'Coding agents', summary: 'Which of your agents are connected to BeadSpec.', icon: 'Bot', group: 'Connections', Page: CodingAgentsPage },
  environments: { title: 'Agent environments', summary: 'What works with Herdr, T3 Code, Paseo and others. Optional.', icon: 'AppWindow', group: 'Connections', Page: AgentEnvironmentsPage },
  paths: { title: 'Binary Paths', summary: 'Only needed when BeadSpec does not find a program automatically.', icon: 'Wrench', group: 'Advanced', Page: BinaryPathsPage },
} satisfies Record<string, SettingsPage>

export type SettingsPageId = keyof typeof SETTINGS_PAGES
