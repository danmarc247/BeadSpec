import type { AgentApp, AgentAppRequest } from '../../bindings'
import { parseWslPath } from '../projectPath'
import { ENVIRONMENT_IDS, type EnvironmentId, type Product } from './types'

const TITLE_LIMIT = 300

/** One visible line. Hidden characters could carry instructions that nobody sees. */
export function visibleLine(text: string): string {
  const line = text.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  const characters = Array.from(line)
  return characters.length > TITLE_LIMIT ? `${characters.slice(0, TITLE_LIMIT).join('')}…` : line
}

/** Only the ID and the title leave BeadSpec+, never the description. */
export function issuePrompt({ id, title }: { id: string; title: string }): string {
  const issue = visibleLine(id)
  return `Please look at Beads issue ${issue}. Its title is: "${visibleLine(title)}"\n\nRead the issue first, with BeadSpec+’s tools or with: bd show ${issue}`
}

export function projectPrompt(): string {
  return 'Which BeadSpec+ project is this, and which issues are ready to start?\n\nUse BeadSpec+’s tools, or: bd ready'
}

export interface OpenAction {
  app: AgentApp
  label: string
  request: AgentAppRequest
}

export interface OpenContext {
  project: string
  prompt: string
  /** `owner/name` on GitHub. */
  repository: string | null
  assignee?: string | null
  /** The ID of the issue, if this is about one. */
  issue?: string
}

const isOnThisComputer = (project: string) => !/^ssh:/i.test(project) && !parseWslPath(project)

/** The one way to open something in this program, or null if we know of none. */
export function openAction({ app }: Product, { project, prompt, repository, assignee, issue }: OpenContext): OpenAction | null {
  switch (app) {
    case 't3code':
      return { app, label: 'Open a draft', request: { kind: 'draft', prompt, repository } }
    case 'paseo':
    case 'herdr_terminal':
    case 'herdr_desktop':
    case 'rex':
      return isOnThisComputer(project) ? { app, label: 'Open the folder', request: { kind: 'folder', path: project } } : null
    case 'orca':
      if (!isOnThisComputer(project)) return null
      return issue
        ? { app, label: 'Create a worktree', request: { kind: 'worktree', path: project, issue } }
        : { app, label: 'Open the folder', request: { kind: 'folder', path: project } }
    case 'openchamber': {
      const id = /^opencode:(ses_[A-Za-z0-9]+)$/.exec(assignee ?? '')?.[1]
      return id ? { app, label: 'Open the session', request: { kind: 'session', id } } : null
    }
    case 'paradev':
    case 'herdr_core':
      return null
  }
}

/** The environments that the user switched on, from settings that may be old or edited. */
export function readEnvironmentIds(saved: unknown): EnvironmentId[] {
  return Array.isArray(saved) ? ENVIRONMENT_IDS.filter(id => saved.includes(id)) : []
}
