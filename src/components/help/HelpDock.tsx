import type { ReactNode } from 'react'
import { closeHelp, openHelp, topicPage, useHelpStore } from '../../stores/help'
import { useShortcut } from '../shortcuts/useShortcut'
import { useOnboarding } from '../../stores/onboarding'
import { onDemand } from '../onDemand'
import { useViewTopic } from './useHelp'

const HelpSheet = onDemand(async () => (await import('./HelpSheet')).HelpSheet)

/** The app with the help next to it. In a narrow window the help lies over the right side. */
export function HelpDock({ children }: { children: ReactNode }) {
  const open = useHelpStore(state => state.open)
  // The setup covers the whole window and shows the help itself.
  const setup = useOnboarding(state => state.open)
  const viewTopic = useViewTopic()
  useShortcut('help', () => open ? closeHelp() : openHelp(topicPage(viewTopic)))

  return (
    <div className="@container relative flex h-screen w-screen overflow-hidden bg-(--color-bg) text-(--color-fg)">
      <div className="h-full min-w-0 flex-1">{children}</div>
      {open && !setup && <HelpSheet viewTopic={viewTopic} />}
    </div>
  )
}
