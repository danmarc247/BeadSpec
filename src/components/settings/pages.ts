import type { ComponentType } from 'react'
import { AgentEnvironmentsPage } from '../agent-environments/AgentEnvironmentsPage'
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
  environments: {
    title: 'Agent environments',
    summary: 'What works with Herdr, OpenChamber, T3 Code, Paseo, Rex and Paradev, and how to set it up. Optional',
    open: 'Guides',
    Page: AgentEnvironmentsPage,
  },
} satisfies Record<string, SettingsPage>

export type SettingsPageId = keyof typeof SETTINGS_PAGES
