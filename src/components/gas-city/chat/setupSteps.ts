import type { ComponentType } from 'react'
import type { ChatApp } from '../../../lib/chat/useCases'
import { AppPage, ConnectPage, CreatePage, DiscordPage, InstallPage, PeoplePage, TestPage, TokensPage, UsePage, type PageProps } from './setupPages'

interface ChatStep {
  /** Saved while the setup is unfinished, so a released id keeps its meaning. */
  id: string
  /** Left out for a page that both apps have. */
  app?: ChatApp
  Component: ComponentType<PageProps>
}

const STEPS: readonly ChatStep[] = [
  { id: 'use', Component: UsePage },
  { id: 'app', Component: AppPage },
  { id: 'people', Component: PeoplePage },
  { id: 'create', app: 'slack', Component: CreatePage },
  { id: 'tokens', app: 'slack', Component: TokensPage },
  { id: 'install', app: 'slack', Component: InstallPage },
  { id: 'connect', app: 'slack', Component: ConnectPage },
  { id: 'test', app: 'slack', Component: TestPage },
  { id: 'discord', app: 'discord', Component: DiscordPage },
]

export const stepsFor = (app: ChatApp) => STEPS.filter(step => !step.app || step.app === app)
