import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HelpDock } from './components/help/HelpDock'
import { HashStateProvider } from './contexts/HashStateContext'
import { AppLayout } from './components/layout'
import { DensityProvider } from './contexts/DensityContext'
import { ToastContainer } from './components/ui/Toast'
import { FinishedWorkNotifier } from './components/notifications/FinishedWorkNotifier'
import { TauriSyncProvider } from './components/TauriSyncProvider'
import { ActionKeys } from './components/actions/ActionKeys'
import { ChangeDialog } from './components/actions/ChangeDialog'
import { NewIssueDialog } from './components/new-issue/NewIssueDialog'
import { CommandPalette } from './components/CommandPalette'
import { LearnDialog } from './components/learn/LearnDialog'
import { AppInit } from './components/AppInit'
import { TrayPopover } from './components/tray/TrayPopover'
import { ErrorBoundary } from './components/ErrorBoundary'
import { RecoveryDialog } from './components/recovery/RecoveryDialog'
import { ConnectingOverlay } from './components/ConnectingOverlay'
import { SettingsProvider } from './contexts/SettingsContext'
import { AddProjectDialog } from './components/projects/AddProjectDialog'
import { Onboarding } from './components/onboarding/Onboarding'
import { TrackerGuide } from './components/trackers/TrackerGuide'
import { TrackerSetup } from './components/trackers/TrackerSetup'
import { SettingsDialog } from './components/settings/SettingsDialog'
import { TestDataBadge } from './components/TestDataBadge'
import { AppTooltipProvider } from './components/ui/Tooltip'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
      <AppTooltipProvider>
      <TauriSyncProvider>
        <HashStateProvider>
          <DensityProvider>
            <AppInit />
            <HelpDock>
              <ErrorBoundary>
                <AppLayout />
              </ErrorBoundary>
            </HelpDock>
            <FinishedWorkNotifier />
            <ToastContainer />
            <TrayPopover />
            <CommandPalette />
            <ActionKeys />
            <ChangeDialog />
            <NewIssueDialog />
            <ConnectingOverlay />
            <RecoveryDialog />
            <SettingsDialog />
            <LearnDialog />
            <Onboarding />
            <AddProjectDialog />
            <TrackerSetup />
            <TrackerGuide />
            <TestDataBadge />
          </DensityProvider>
        </HashStateProvider>
      </TauriSyncProvider>
      </AppTooltipProvider>
      </SettingsProvider>
    </QueryClientProvider>
  )
}
