import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { useActiveProject } from '../../hooks/useProject'
import { HEALTH_TABS, shownTabs, tabKey, type HealthTab } from '../../lib/tabs'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { ChecksTab } from './ChecksTab'
import { WorkerFindingsPanel } from './WorkerFindingsPanel'
import { FormulasBrowser } from '../bd-formulas/FormulasBrowser'
import { SessionsTab } from './SessionsTab'
import { ReviewsHealthTab } from './ReviewsHealthTab'
import { openHealthTab } from '../layout/hideTab'
import { HiddenTabNote, useTabMenu } from '../layout/useTabMenu'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { Tabs } from '../ui/Tabs'

export function HealthPanel() {
  const setState = useSetAppState()
  const project = useActiveProject()
  const hidden = useModuleSettingsStore(state => state.hidden)
  const activeTab = openHealthTab(useAppStateValue(state => state.healthTab), hidden)
  const { tabProps, menu } = useTabMenu()

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Tab bar */}
      <Tabs.Root
        value={activeTab}
        onValueChange={(value) => setState({ healthTab: value as HealthTab })}
        className="h-full flex flex-col overflow-hidden"
      >
        <Tabs.List className="flex-shrink-0 gap-0 px-5 pt-1">
          {shownTabs('health', HEALTH_TABS, hidden, activeTab).map(tab => (
            <Tabs.Trigger key={tab.id} value={tab.id} {...tabProps(tabKey('health', tab.id), tab.label)} className="px-4 py-2 text-xs font-medium">
              {tab.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {menu}
        <HiddenTabNote tab={tabKey('health', activeTab)} />

        {/* Tab content */}
        <Tabs.Content value="checks" className="flex-1 overflow-hidden">
          {project
            ? <ChecksTab key={project} project={project} />
            : <EmptyState icon={<Icon name="FolderOpen" size="sm" />} title="No project open" description="Open a project to check it." />}
        </Tabs.Content>
        <Tabs.Content value="findings" className="flex-1 overflow-hidden">
          <WorkerFindingsPanel />
        </Tabs.Content>
        <Tabs.Content value="formulas" className="flex-1 overflow-hidden">
          <FormulasBrowser />
        </Tabs.Content>
        <Tabs.Content value="sessions" className="flex-1 overflow-hidden">
          {project && <SessionsTab project={project} />}
        </Tabs.Content>
        <Tabs.Content value="reviews" className="flex-1 overflow-hidden">
          {project && <ReviewsHealthTab project={project} />}
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}
