import { useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { TabKey, TabPlace } from '../../lib/tabs'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Menu, MenuItem } from '../ui/Menu'
import { focusOpenTab, useHideTab } from './hideTab'

interface Opened { key: TabKey; label: string; fixed: boolean; tab: HTMLElement; point: { x: number; y: number } }

/**
 * The menu of a tab: right click, or Shift+F10 and the menu key on a focused tab. Spread `tabProps`
 * on each tab and render `menu` once. `fixed` is for a tab that always stays.
 */
export function useTabMenu() {
  const [opened, setOpened] = useState<Opened | null>(null)
  const { hidden, hide, setShown, reasonToKeep } = useHideTab()

  const tabProps = (key: TabKey, label: string, fixed = false) => {
    const openBelow = (element: HTMLElement) => {
      const { left, bottom } = element.getBoundingClientRect()
      setOpened({ key, label, fixed, tab: element, point: { x: left, y: bottom } })
    }
    return {
      'data-tab': key,
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault()
        // The keyboard gives no place.
        if (event.clientX === 0 && event.clientY === 0) openBelow(event.currentTarget)
        else setOpened({ key, label, fixed, tab: event.currentTarget, point: { x: event.clientX, y: event.clientY } })
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
        event.preventDefault()
        openBelow(event.currentTarget)
      },
    }
  }

  const isHidden = opened !== null && hidden.includes(opened.key)
  const menu = (
    <Menu open={opened !== null} onOpenChange={open => { if (!open) setOpened(null) }} label={`Tab ${opened?.label ?? ''}`} point={opened?.point}>
      {opened && (isHidden
        ? <MenuItem icon="Eye" onSelect={() => setShown(opened.key, true)}>Show this tab again</MenuItem>
        : <MenuItem icon="EyeOff" reason={opened.fixed ? 'This tab always stays.' : reasonToKeep(opened.key)} onSelect={() => hide(opened.key, opened.tab)}>Hide this tab</MenuItem>)}
      <MenuItem icon="SlidersHorizontal" onSelect={() => openSettingsPage('view')}>Choose tabs…</MenuItem>
    </Menu>
  )
  return { tabProps, menu }
}

/** Above the content of a tab that was opened by a link although it is switched off. */
export function HiddenTabNote({ tab }: { tab: TabKey }) {
  const isHidden = useModuleSettingsStore(s => s.hidden.includes(tab))
  const setTabHidden = useModuleSettingsStore(s => s.setTabHidden)
  if (!isHidden) return null
  return (
    <div role="note" className="flex flex-shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-(--color-border) bg-(--color-surface) px-6 py-2 text-xs text-(--color-fg-muted)">
      <Icon name="EyeOff" size="sm" className="shrink-0" />
      <p>You hid this tab. It is listed only while it is open.</p>
      <Button
        size="xs"
        onClick={event => {
          // This note goes away, and the focus would go with it.
          focusOpenTab(tab.slice(0, tab.indexOf('.')) as TabPlace, event.currentTarget)
          setTabHidden(tab, false)
        }}
      >
        Show it again
      </Button>
    </div>
  )
}
