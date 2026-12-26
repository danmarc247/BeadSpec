import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HelpDock } from './components/help/HelpDock'
import { HashStateProvider } from './contexts/HashStateContext'
import { AppLayout } from './components/layout'
import { DensityProvider } from './contexts/DensityContext'
import { ToastContainer } from './components/ui/Toast'
import { FinishedWorkNotifier } from './components/notifications/FinishedWorkNotifier'
import { TauriSyncProvider } from './components/TauriSyncProvider'
import { ActionKeys } from './components/actions/ActionKeys'
import { AppInit } from './components/AppInit'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ConnectingOverlay } from './components/ConnectingOverlay'
import { SettingsProvider } from './contexts/SettingsContext'
import { SettingsDialog } from './components/settings/SettingsDialog'
import { TestDataBadge } from './components/TestDataBadge'
import { AppTooltipProvider } from './components/ui/Tooltip'
import { usePalette } from './components/actions/uiState'
import { onDemand } from './components/onDemand'
import { useTrackerGuide } from './components/trackers/guideStore'
import { useTrackerSetup } from './components/trackers/setupStore'
import { useAddProject } from './stores/addProject'
import { useCityDispatch } from './stores/cityDispatch'
import { useCodeScan } from './stores/codeScan'
import { useChangeDialog } from './stores/changeDialog'
import { useChangePrompt } from './stores/changePrompt'
import { useEditorChooser } from './stores/editorChooser'
import { useLearnStore } from './stores/learn'
import { useNewIssue } from './stores/newIssue'
import { useOnboarding } from './stores/onboarding'
import { useSampleProject } from './stores/sampleProject'
import { useSessionSearchStore } from './stores/sessionSearch'
import { useToolActionDialog } from './stores/toolActionDialog'
import { isWebCompanionBrowser } from './lib/ipcTransport'

const WebCompanionBridge = onDemand(async () => (await import('./components/WebCompanionBridge')).WebCompanionBridge,
  { prefetch: false })

const UpdateWatcher = onDemand(async () => (await import('./components/tools/UpdateWatcher')).UpdateWatcher)
const CommandPalette = onDemand(async () => (await import('./components/CommandPalette')).CommandPalette,
  { useWanted: () => usePalette(state => state.open) })
const ChangeDialog = onDemand(async () => (await import('./components/actions/ChangeDialog')).ChangeDialog,
  { useWanted: () => useChangeDialog(state => state.request !== null) })
const ToolActionDialog = onDemand(async () => (await import('./components/actions/ToolActionDialog')).ToolActionDialog,
  { useWanted: () => useToolActionDialog(state => state.request !== null) })
const DispatchDialog = onDemand(async () => (await import('./components/gas-city/dispatch/DispatchDialog')).DispatchDialog,
  { useWanted: () => useCityDispatch(state => state.request !== null) })
const CreateConvoyDialog = onDemand(async () => (await import('./components/gas-city/convoys/CreateConvoy')).CreateConvoyDialog,
  { useWanted: () => useCityDispatch(state => state.convoy !== null) })
const NewIssueDialog = onDemand(async () => (await import('./components/new-issue/NewIssueDialog')).NewIssueDialog,
  { useWanted: () => useNewIssue(state => state.openFor !== null) })
const CodeScanDialog = onDemand(async () => (await import('./components/code-scan/CodeScanDialog')).CodeScanDialog,
  { useWanted: () => useCodeScan(state => state.openFor !== null) })
const LearnDialog = onDemand(async () => (await import('./components/learn/LearnDialog')).LearnDialog,
  { useWanted: () => useLearnStore(state => state.open) })
const ChangePromptDialog = onDemand(async () => (await import('./components/openspec/ChangePromptDialog')).ChangePromptDialog,
  { useWanted: () => useChangePrompt(state => state.about !== null) })
const SampleProject = onDemand(async () => (await import('./components/learn/SampleProject')).SampleProject,
  { useWanted: () => useSampleProject(state => state.open) })
const Onboarding = onDemand(async () => (await import('./components/onboarding/Onboarding')).Onboarding,
  // The setup covers the window from its first moment.
  { useWanted: () => useOnboarding(state => state.open), fallback: <div className="fixed inset-0 z-50 bg-(--color-bg)" /> })
const AddProjectDialog = onDemand(async () => (await import('./components/projects/AddProjectDialog')).AddProjectDialog,
  { useWanted: () => useAddProject(state => state.open) })
const EditorChooser = onDemand(async () => (await import('./components/editor/EditorChooser')).EditorChooser,
  { useWanted: () => useEditorChooser(state => state.file !== null) })
const TrackerSetup = onDemand(async () => (await import('./components/trackers/TrackerSetup')).TrackerSetup,
  { useWanted: () => useTrackerSetup(state => state.open) })
const TrackerGuide = onDemand(async () => (await import('./components/trackers/TrackerGuide')).TrackerGuide,
  { useWanted: () => useTrackerGuide(state => state.start !== null) })
const SessionSearchWizard = onDemand(async () => (await import('./components/past-sessions/SessionSearchWizard')).SessionSearchWizard,
  { useWanted: () => useSessionSearchStore(state => state.wizard) })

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
      {isWebCompanionBrowser()
        ? <WebCompanionBridge>{bar => <Workspace bar={bar} />}</WebCompanionBridge>
        : <Workspace />}
    </QueryClientProvider>
  )
}

function Workspace({ bar }: { bar?: ReactNode }) {
  return (
      <SettingsProvider>
      <AppTooltipProvider>
      <TauriSyncProvider>
        <HashStateProvider>
          <DensityProvider>
            <AppInit />
            {/* Both together are as high as the window, also under the bar of a phone browser. */}
            <div data-app-frame className="flex h-dvh flex-col">
              {bar}
              <HelpDock>
                <ErrorBoundary>
                  <AppLayout />
                </ErrorBoundary>
              </HelpDock>
            </div>
            <FinishedWorkNotifier />
            <UpdateWatcher />
            <ToastContainer />
            <ErrorBoundary>
              <CommandPalette />
              <ActionKeys />
              <ChangeDialog />
              <ToolActionDialog />
              <DispatchDialog />
              <CreateConvoyDialog />
              <NewIssueDialog />
              <ChangePromptDialog />
              <CodeScanDialog />
              <ConnectingOverlay />
              <SettingsDialog />
              <LearnDialog />
              <Onboarding />
              <AddProjectDialog />
              <EditorChooser />
              <TrackerSetup />
              <TrackerGuide />
              <SampleProject />
              <SessionSearchWizard />
            </ErrorBoundary>
            <TestDataBadge />
          </DensityProvider>
        </HashStateProvider>
      </TauriSyncProvider>
      </AppTooltipProvider>
      </SettingsProvider>
  )
}
