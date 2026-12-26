import type { ReactNode } from 'react'
import { closeHelp, openHelp, topicPage, useHelpStore } from '../../stores/help'
import { useShortcut } from '../shortcuts/useShortcut'
import { useChatSettings } from '../../stores/chatSettings'
import { useOnboarding } from '../../stores/onboarding'
import { onDemand } from '../onDemand'
import { useViewTopic } from './useHelp'

const HelpSheet = onDemand(async () => (await import('./HelpSheet')).HelpSheet, { prefetch: false })

/** The app with the help next to it. In a narrow window the help lies over the right side. */
export function HelpDock({ children }: { children: ReactNode }) {
  const open = useHelpStore(state => state.open)
  // A setup covers the whole window and shows the help itself.
  const firstSetup = useOnboarding(state => state.open)
  const chatSetup = useChatSettings(state => state.shown)
  const setup = firstSetup || chatSetup
  const viewTopic = useViewTopic()
  useShortcut('help', () => open ? closeHelp() : openHelp(topicPage(viewTopic)))

  return (
    <div className="@container relative flex min-h-0 w-screen flex-1 overflow-hidden bg-(--color-bg) text-(--color-fg)">
      <div className="h-full min-w-0 flex-1">{children}</div>
      {open && !setup && <HelpSheet viewTopic={viewTopic} />}
    </div>
  )
}
