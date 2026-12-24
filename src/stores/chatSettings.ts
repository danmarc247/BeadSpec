import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'
import { CHAT_SETTINGS_KEY, type ChatApp } from '../lib/chat/useCases'

/** Where the setup of one city stopped. There is no field for a token, and there must never be one. */
export interface ChatProgress {
  step: string
  useCase: string
  app: ChatApp
  /** The user confirmed who can write to the agents. */
  understood: boolean
}

export const NEW_PROGRESS: ChatProgress = { step: 'use', useCase: 'ask', app: 'slack', understood: false }

interface ChatSettings {
  /** Off by default. While it is off, nothing is shown or read. */
  enabled: boolean
  cities: Record<string, ChatProgress>
  /** The city whose setup is open. */
  open: string | null
  /** Whether the setup covers the window at the moment. */
  shown: boolean
}

export const useChatSettings = create<ChatSettings>()(persist(
  (): ChatSettings => ({ enabled: false, cities: {}, open: null, shown: false }),
  {
    name: CHAT_SETTINGS_KEY,
    version: 1,
    storage: draftStorage(),
    partialize: ({ enabled, cities }) => ({ enabled, cities }),
  },
))

export const setChatEnabled = (enabled: boolean) => useChatSettings.setState({ enabled, open: null })

export function changeProgress(city: string, change: Partial<ChatProgress>) {
  useChatSettings.setState(({ cities }) => ({ cities: { ...cities, [city]: { ...NEW_PROGRESS, ...cities[city], ...change } } }))
}

/** Goes on where the setup stopped, or opens the given step. */
export function openChatSetup(city: string, step?: string, app?: ChatApp) {
  if (step) changeProgress(city, app ? { step, app } : { step })
  useChatSettings.setState({ open: city })
}

/** The step stays for the next time. */
export const leaveChatSetup = () => useChatSettings.setState({ open: null })

export function finishChatSetup(city: string) {
  changeProgress(city, { step: NEW_PROGRESS.step })
  leaveChatSetup()
}
