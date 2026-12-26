import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { cn } from '../../lib/cn'
import { isAdvancedSettingsPage } from '../../lib/advancedMode'
import { searchSettings } from '../../lib/actions/settingsIndex'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject } from '../../hooks/useProject'
import { closeSettings, showSettings, useSettingsWindow } from '../../stores/settingsWindow'
import { useUpdateCount } from '../../stores/toolUpdatesStore'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Skeleton } from '../ui/Skeleton'
import { SETTINGS_PAGES, type SettingsPage, type SettingsPageId } from '../../lib/settingsPages'
import { AgentEnvironmentsPage } from '../agent-environments/AgentEnvironmentsPage'
import { AppearancePage } from './pages/AppearancePage'
import { BinaryPathsPage } from './pages/BinaryPathsPage'
import { CodingAgentsPage } from './pages/CodingAgentsPage'
import { EditorPage } from './pages/EditorPage'
import { EnvironmentsPage } from './pages/EnvironmentsPage'
import { IntegrationsPage } from './pages/IntegrationsPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { QuickCapturePage } from './pages/QuickCapturePage'
import { TaskSourcePage } from './pages/TaskSourcePage'
import { ToolsPage } from './pages/ToolsPage'
import { YourViewPage } from './pages/YourViewPage'

const LazyCreditsSection = lazy(() => import('../credits/CreditsSection'))

function CreditsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-40 w-full rounded-lg" />
        </div>
      }
    >
      <LazyCreditsSection />
    </Suspense>
  )
}

const COMPONENTS: Record<SettingsPageId, ComponentType> = {
  view: YourViewPage,
  appearance: AppearancePage,
  notifications: NotificationsPage,
  capture: QuickCapturePage,
  tools: ToolsPage,
  integrations: IntegrationsPage,
  sources: TaskSourcePage,
  agents: CodingAgentsPage,
  environments: AgentEnvironmentsPage,
  remote: EnvironmentsPage,
  editor: EditorPage,
  paths: BinaryPathsPage,
  credits: CreditsPage,
}

type Entry = SettingsPage & { id: SettingsPageId; Page: ComponentType }
const PAGES = (Object.keys(SETTINGS_PAGES) as SettingsPageId[]).map((id): Entry => ({ id, ...SETTINGS_PAGES[id], Page: COMPONENTS[id] }))

/** The settings themselves. SettingsDialog.tsx opens them. */
export function SettingsWindow() {
  const title = useSettingsWindow(state => state.page)

  return (
    <Dialog.Root open={title !== null} onOpenChange={open => { if (!open) closeSettings() }}>
      <Dialog.Content
        data-tour="settings"
        aria-describedby={undefined}
        className="h-[min(44rem,calc(100vh-4rem))] max-h-none max-w-[60rem] border-(--color-border) bg-(--color-bg)"
      >
        <SettingsContent page={PAGES.find(page => page.title === title) ?? PAGES[0]} />
      </Dialog.Content>
    </Dialog.Root>
  )
}

function SettingsContent({ page }: { page: Entry }) {
  const { settings, updateSettings } = useSettings()
  const [query, setQuery] = useState('')
  const setting = useSettingsWindow(state => state.setting)
  const updates = useUpdateCount(useActiveProject())
  const results = useMemo(() => searchSettings(query), [query])
  const visiblePages = useMemo(
    () => settings.advancedMode ? PAGES : PAGES.filter(entry => !isAdvancedSettingsPage(entry.id) || entry.id === page.id),
    [page.id, settings.advancedMode],
  )
  const hiddenAdvancedCount = PAGES.length - visiblePages.length
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = content.current
    if (!element) return
    element.scrollTop = 0
    if (!setting) return
    const row = [...element.querySelectorAll<HTMLElement>('[data-setting]')].find(row => row.dataset.setting === setting)
    row?.scrollIntoView({ block: 'center' })
    // The palette that led here gives the focus back when it closes, so wait for that.
    const timer = setTimeout(() => row?.querySelector<HTMLElement>('input:checked, input:not([type=radio]), button')?.focus({ preventScroll: true }), 50)
    return () => clearTimeout(timer)
  }, [page, setting])

  const open = (title: string, name?: string) => {
    setQuery('')
    showSettings(title, name)
  }

  return (
    <div className="@container h-full min-h-0">
      <div className="flex h-full flex-col @compact:flex-row">
        <div className="flex max-h-56 shrink-0 flex-col gap-3 bg-(--color-surface) p-3 @compact:m-2 @compact:max-h-none @compact:w-56 @compact:rounded-lg">
          <Dialog.Header className="border-0 px-2 pt-2 pb-0"><h2>Settings</h2></Dialog.Header>
          <form role="search" onSubmit={event => { event.preventDefault(); if (results[0]) open(results[0].page, results[0].setting) }}>
            <TextInput type="search" aria-label="Search settings" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)} />
          </form>
          <nav aria-label="Settings pages" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
            {query.trim() ? (
              <>
                <p role="status" className={results.length > 0 ? 'sr-only' : 'px-2 py-1.5 text-sm text-(--color-fg-muted)'}>
                  {results.length > 0 ? `${results.length} found` : 'No setting has this name'}
                </p>
                {results.map(result => (
                  <NavButton key={`${result.page} ${result.setting ?? ''}`} onClick={() => open(result.page, result.setting)}>
                    <span className="min-w-0">
                      <span className="block truncate">{result.setting ?? result.page}</span>
                      {result.setting && <span className="block truncate text-xs text-(--color-fg-subtle)">{result.page}</span>}
                    </span>
                  </NavButton>
                ))}
              </>
            ) : (
              <>
                {visiblePages.map((entry, index) => (
                  <div key={entry.title}>
                    {entry.group && entry.group !== visiblePages[index - 1]?.group && <h3 className="px-2 pt-4 pb-1.5 text-xs text-(--color-fg-subtle)">{entry.group}</h3>}
                    <NavButton current={entry === page} onClick={() => open(entry.title)}>
                      <Icon name={entry.icon} className="shrink-0" />
                      <span className="truncate">{entry.title}</span>
                      {entry.title === SETTINGS_PAGES.tools.title && updates > 0 && (
                        <span className="ml-auto rounded-full bg-(--color-accent-subtle) px-1.5 text-2xs text-(--color-accent-text) tabular-nums">
                          <span className="sr-only">, </span>{updates}<span className="sr-only"> {updates === 1 ? 'update' : 'updates'}</span>
                        </span>
                      )}
                    </NavButton>
                  </div>
                ))}
                {!settings.advancedMode && hiddenAdvancedCount > 0 && (
                  <div className="mt-3 border-t border-(--color-border) pt-2">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => updateSettings({ advancedMode: true })}
                      className="h-auto w-full justify-start gap-2 border-0 px-2 py-1.5 text-left text-xs text-(--color-fg-subtle) hover:text-(--color-fg)"
                    >
                      <Icon name="SlidersHorizontal" size="sm" className="shrink-0" />
                      <span>Show advanced ({hiddenAdvancedCount})</span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </nav>
        </div>

        <section aria-label={page.title} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
            <div>
              <h3 className="text-xl font-medium text-(--color-fg)">{page.title}</h3>
              <p className="mt-1 text-sm text-(--color-fg-muted)">{page.summary}</p>
            </div>
            <IconButton label="Close settings" onClick={closeSettings}><Icon name="X" /></IconButton>
          </div>
          {/* Relative, so that hidden text for screen readers scrolls with the page and not with the window. */}
          <div ref={content} data-settings-section={page.title} className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-1 pb-6">
            <page.Page />
          </div>
        </section>
      </div>
    </div>
  )
}

function NavButton({ current = false, onClick, children }: { current?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      variant="ghost"
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'relative h-auto min-h-(--nav-h) w-full justify-start gap-2.5 border-0 px-2 py-1 text-left font-normal',
        current && 'bg-(--color-surface-active) font-medium text-(--color-fg) before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-(--color-accent)',
      )}
    >
      {children}
    </Button>
  )
}
