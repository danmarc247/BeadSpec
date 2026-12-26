import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { HEALTH_TABS, ISSUE_TABS, afterHiding, healthTabs, isLastOf, shownTabs, tabKey, type HealthTab, type IssueTab, type TabKey, type TabPlace, type TopLevelView } from '../../lib/tabs'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useWorkspaceStore } from '../../stores/workspace'
import { useToastStore } from '../../stores/toasts'
import { useViews } from './useViews'
import { ALL_VIEWS, viewSelectionState } from '../../lib/viewSelection'

/** The tab of Health to show. A hidden one is shown when a link asks for it, but none whose part is off. */
function openHealthTab(requested: HealthTab | undefined, hidden: readonly TabKey[], tabs: ReturnType<typeof healthTabs>): HealthTab {
  if (requested && tabs.some(({ id }) => id === requested)) return requested
  return tabs.find(({ id }) => !hidden.includes(tabKey('health', id)))?.id ?? 'checks'
}

export function useHealthTabs() {
  const tabs = healthTabs(useFeatureFlag('ruflo'))
  const hidden = useModuleSettingsStore(s => s.hidden)
  const open = openHealthTab(useAppStateValue(state => state.healthTab), hidden, tabs)
  return { open, shown: shownTabs('health', tabs, hidden, open) }
}

const PLACES: Record<Exclude<TabPlace, 'view'>, string> = { issue: ' in issues', health: ' in Health' }

/** The issue that this element belongs to: with two panes, each has its own tabs. Other tabs exist once. */
const tabsAround = (element?: Element | null): ParentNode => element?.closest('[data-issue-detail]') ?? document

const focusSoon = (selector: string, around: ParentNode) => {
  // The menu gives the focus back when it closes, so wait for that.
  setTimeout(() => around.querySelector<HTMLElement>(selector)?.focus(), 50)
}

/**
 * Moves the focus to the open tab of the same place. The tabs of an issue and of Health open when they
 * get the focus, so it must not go to any other of them.
 */
export function focusOpenTab(place: TabPlace, element?: Element | null) {
  const open = place === 'view' ? '[aria-current=page]' : '[aria-selected=true]'
  focusSoon(`[data-tab^="${place}."]${open}`, tabsAround(element))
}

/** Switches single tabs off and on. */
export function useHideTab() {
  const setState = useSetAppState()
  const { open: openHealth, shown: shownHealth } = useHealthTabs()
  const { reachable, listed, activeView } = useViews()
  const hidden = useModuleSettingsStore(s => s.hidden)
  const setTabHidden = useModuleSettingsStore(s => s.setTabHidden)

  /** Hides the tab and leaves it if it is open. Returns what brings all of that back, and the tab that took its place. */
  const leave = (key: TabKey): { restore: () => void; next: TabKey | null } => {
    const [place, id] = split(key)
    if (place === 'view') {
      const next = afterHiding(listed, id)
      const wasOpen = activeView === id
      if (wasOpen && next) setState(viewSelectionState(next))
      return { next: next && tabKey('view', next), restore: () => { if (wasOpen) setState({ view: id }) } }
    }
    if (place === 'health') {
      const next = afterHiding(shownHealth, id)
      const wasOpen = openHealth === id
      if (wasOpen && next) setState({ healthTab: next })
      return { next: next && tabKey('health', next), restore: () => { if (wasOpen) setState({ healthTab: id }) } }
    }
    const before = Object.entries(useWorkspaceStore.getState().innerSubTab).filter(([, open]) => open === id)
    useWorkspaceStore.getState().leaveInnerSubTab(id)
    return {
      next: null,
      restore: () => useWorkspaceStore.setState(s => ({ innerSubTab: { ...s.innerSubTab, ...Object.fromEntries(before) } })),
    }
  }

  return {
    hidden,
    /** Why the tab cannot be hidden, or null. */
    reasonToKeep: (key: TabKey): string | null => {
      const [place, id] = split(key)
      if (place === 'issue') return null
      if (place === 'view') return isLastOf(listed, [id]) ? 'The last tab stays.' : null
      return isLastOf(shownHealth.filter(tab => !hidden.includes(tabKey('health', tab.id))), [id]) ? 'The last tab of Health stays.' : null
    },
    /** For the settings, where the switch itself shows what happened. */
    setShown: (key: TabKey, shown: boolean) => {
      if (!shown) leave(key)
      setTabHidden(key, !shown)
    },
    /** For the menu at the tab: says how to get it back, and offers to undo. `from` is the tab, or something in its panel. */
    hide: (key: TabKey, from?: Element | null) => {
      const { restore, next } = leave(key)
      setTabHidden(key, true)
      const [place, id] = split(key)
      // In the navigation the focus opens nothing, so it can stay where the tab was.
      const panel = from?.closest('[data-issue-detail]')
      const focus = (view: TabKey | null) => place === 'view' && view ? focusSoon(`[data-tab="${view}"]`, document) : focusOpenTab(place, panel)
      focus(next)
      const name = place === 'view'
        ? reachable.find(view => view.id === id)?.label ?? ALL_VIEWS.find(view => view.id === id)?.label
        : [...ISSUE_TABS, ...HEALTH_TABS].find(tab => tab.id === id)?.label
      useToastStore.getState().add({
        key: 'hidden-tab',
        message: `“${name}” is hidden${place === 'view' ? '' : PLACES[place]}`,
        detail: key === 'view.needs-you'
          ? 'The bell at the top now shows how many items wait. Settings › Your view shows the tab again.'
          : 'Settings › Your view shows it again.',
        duration: 10_000,
        undoFn: () => {
          setTabHidden(key, false)
          restore()
          focus(key)
        },
      })
    },
  }
}

type Split = ['view', TopLevelView] | ['issue', IssueTab] | ['health', HealthTab]

function split(key: TabKey): Split {
  const at = key.indexOf('.')
  return [key.slice(0, at), key.slice(at + 1)] as Split
}
