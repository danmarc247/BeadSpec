import type { ComponentType } from 'react'
import type { ChatApp } from '../../../lib/chat/useCases'
import { DiscordBotPage, DiscordInstallPage, DiscordRoomsPage, DiscordTestPage } from './discordPages'
import { AppPage, ConnectPage, CreatePage, InstallPage, PeoplePage, TestPage, TokensPage, UsePage, type PageProps } from './setupPages'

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
  { id: 'discord', app: 'discord', Component: DiscordInstallPage },
  { id: 'discord_bot', app: 'discord', Component: DiscordBotPage },
  { id: 'discord_rooms', app: 'discord', Component: DiscordRoomsPage },
  { id: 'discord_test', app: 'discord', Component: DiscordTestPage },
]

export const stepsFor = (app: ChatApp) => STEPS.filter(step => !step.app || step.app === app)
