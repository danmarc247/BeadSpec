import type { ComponentType } from 'react'
import { AgentsPage } from '../agents/AgentsPage'

export interface SettingsPage {
  title: string
  /** One sentence for the list in Settings. */
  summary: string
  /** What the button in Settings says. */
  open: string
  Page: ComponentType
}

/** Settings that need a page of their own. Another integration is one more entry. */
export const SETTINGS_PAGES = {
  agents: {
    title: 'Coding agents',
    summary: 'Let Claude Code, Codex, OpenCode, Antigravity and Pi work with your issues and plans',
    open: 'Set up',
    Page: AgentsPage,
  },
} satisfies Record<string, SettingsPage>

export type SettingsPageId = keyof typeof SETTINGS_PAGES
