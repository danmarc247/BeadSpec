import type { DemoProject } from '../demo/project'
import { openPalette } from '../components/actions/uiState'
import { DEFAULT_FILTERS, decodeHash, encodeHash } from '../lib/hashState'
import { selectorOf, type Mark, type Place, type SampleHandle } from '../lib/learn/sample'
import { closeHelp } from '../stores/help'
import { useModuleSettingsStore } from '../stores/moduleSettings'
import { activeTabId, useWorkspaceStore } from '../stores/workspace'

const APPEARS_WITHIN_MS = 6000
const MARKED = 'data-learn-mark'

function find(mark: Mark): HTMLElement | null {
  const found = [...document.querySelectorAll<HTMLElement>(selectorOf(mark))]
  return found.find(element => element.getClientRects().length > 0) ?? null
}

/** Lets the Learn page steer the sample app and see what the reader did in it. */
export function createSampleHandle(project: DemoProject): SampleHandle {
  let current: Mark | null = null
  const listeners = new Set<() => void>()

  /** Views draw their parts anew, so the outline is set again after every change of the page. */
  const outline = () => {
    const target = current && find(current)
    for (const element of document.querySelectorAll(`[${MARKED}]`)) if (element !== target) element.removeAttribute(MARKED)
    if (target && !target.hasAttribute(MARKED)) target.setAttribute(MARKED, '')
    return target
  }

  let frame = 0
  const changed = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      outline()
      for (const listener of listeners) listener()
    })
  }
  new MutationObserver(changed).observe(document.body, { childList: true, subtree: true, attributes: true })
  useWorkspaceStore.subscribe(changed)

  const appears = async (mark: Mark) => {
    const end = Date.now() + APPEARS_WITHIN_MS
    while (Date.now() < end) {
      if (current !== mark) return null
      const target = outline()
      if (target) return target
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return null
  }

  return {
    show: async ({ state, issue, mark }: Place) => {
      current = mark
      closeHelp()
      const workspace = useWorkspaceStore.getState()
      workspace.resetAll()
      if (issue) {
        workspace.openPreview(issue.id)
        workspace.setInnerSubTab(useWorkspaceStore.getState().activePaneId, issue.id, issue.tab ?? 'details')
      }
      history.replaceState(null, '', '#' + encodeHash({ filters: DEFAULT_FILTERS, ...state }, issue?.id ?? null))
      window.dispatchEvent(new PopStateEvent('popstate'))
      const target = await appears(mark)
      // The view may still be filling in above it.
      if (target) await new Promise(resolve => setTimeout(resolve, 150))
      outline()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return target !== null
    },
    setRole: role => useModuleSettingsStore.getState().applyPreset(role === 'manager' ? 'pm' : 'developer'),
    openPalette: () => openPalette(),
    state: () => {
      const workspace = useWorkspaceStore.getState()
      const activeTab = activeTabId(workspace)
      return {
        hash: decodeHash(window.location.hash).state,
        activeTab,
        issueTab: workspace.innerSubTab[`${workspace.activePaneId}:${activeTab}`] ?? 'details',
        sees: mark => find(mark) !== null,
        status: id => project.tasks.get(id)?.status ?? null,
        comments: id => project.history(id).filter(entry => entry.entry_type === 'comment').length,
        issues: project.tasks.size,
        accepted: change => Object.keys(project.specs.review(change).review.accepted ?? {}).length,
      }
    },
    watch: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
