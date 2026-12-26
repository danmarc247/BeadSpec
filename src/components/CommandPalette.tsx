import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TaskDetail } from '../bindings'
import { useIssueSearch } from '../hooks/useIssueSearch'
import { useActiveProject, useHasBeads } from '../hooks/useProject'
import {
  actionLabel, findAction, hasOptions, matchScore, offeredActions, type Action, type ActionContext, type ChoiceAction,
} from '../lib/actions/registry'
import { countIssues, type IssueInfo } from '../lib/issueChanges'
import { shortcutLabel } from '../lib/shortcuts'
import { statusLabel } from '../lib/status'
import { paletteEmptyAction } from '../lib/usability/helpers'
import { rememberItem, useRecentItems } from '../stores/recentItems'
import { takeHeldKeys } from './actions/heldKeys'
import { usePalette } from './actions/uiState'
import { useActionContext } from './actions/useActionContext'
import { Button } from './ui/Button'
import { Dialog } from './ui/Dialog'
import { Icon, type IconName } from './ui/Icon'
import { Kbd } from './ui/Kbd'
import { loadedIssueList } from '../lib/issueCache'

interface Item {
  key: string
  label: string
  icon?: IconName
  detail?: string
  shortcut?: string
  /** Why it cannot be used now. */
  reason?: string | null
  current?: boolean
  score: number
  /** Leads to another page of the palette instead of closing it. */
  open?: () => void
  run?: () => void
}

interface Group {
  title: string
  items: Item[]
}

const RECENT_SHOWN = 5

/** Reaches every action, view and setting, and every issue. */
export function CommandPalette() {
  const { open, actionId, issues } = usePalette()
  // Runs after the palette is gone, because closing it gives the focus back to where it was.
  const next = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (open || !next.current) return
    const run = next.current
    next.current = null
    setTimeout(run)
  }, [open])

  // What it offers is about the project it was opened in.
  const project = useActiveProject()
  const openedIn = useRef(project)
  useEffect(() => {
    // Not on the first run: this part is loaded when the palette opens for the first time.
    if (openedIn.current === project) return
    openedIn.current = project
    usePalette.setState({ open: false })
  }, [project])

  const close = (then?: () => void) => {
    next.current = then ?? null
    usePalette.setState({ open: false })
  }

  return (
    <Dialog.Root open={open} onOpenChange={value => { if (!value) close() }}>
      <Dialog.Content
        data-tour="command-palette"
        aria-describedby={undefined}
        className="top-24 max-w-[35rem] -translate-y-0"
      >
        <Dialog.Header className="sr-only">Command palette</Dialog.Header>
        {open && <Palette key={actionId ?? ''} actionId={actionId} given={issues} close={close} />}
      </Dialog.Content>
    </Dialog.Root>
  )
}

interface PaletteProps {
  actionId: string | null
  given: readonly IssueInfo[] | null
  close: (then?: () => void) => void
}

function Palette({ actionId, given, close }: PaletteProps) {
  const getContext = useActionContext()
  // Fixed while the palette is open: an update in the background must not change what an action is about.
  const [context] = useState(() => getContext(given ?? undefined))
  const [pageId, setPageId] = useState(actionId)
  const [query, setQuery] = useState('')
  const page = pageId ? findAction(pageId) : null
  const scope = page ? null : query.startsWith('>') ? 'actions' : query.startsWith('#') ? 'issues' : null
  const text = (scope ? query.slice(1) : query).trim()

  const project = useActiveProject()
  const hasBeads = useHasBeads()
  const search = useIssueSearch(!page && scope !== 'actions' && hasBeads ? project : null, text)

  const openPage = (id: string) => { setPageId(id); setQuery('') }
  const mainGroups = useMainGroups(context, text, scope, close, openPage)
  const groups: Group[] = page && hasOptions(page)
    ? optionGroups(page, context, text, close)
    : [
        ...mainGroups,
        {
          title: 'Issues',
          items: search.results.map(({ id, title, status }) => ({
            key: `found:${id}`, label: title, detail: `${id} · ${statusLabel(status)}`, icon: 'CircleDot' as const, score: 0,
            run: () => close(() => { rememberIssue(project, id); context.services.openIssue(id) }),
          })),
        },
      ].filter(group => group.items.length > 0)

  const items = groups.flatMap(group => group.items)
  // Remembered by key: results that arrive later must not move the choice under the user's finger.
  const [picked, setPicked] = useState<string | null>(null)
  const best = items.reduce<Item | undefined>((top, item) => (!item.reason && (!top || item.score > top.score) ? item : top), undefined)
  const active = items.find(item => item.key === picked) ?? best ?? items[0]

  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active?.key])

  const choose = useCallback((item: Item | undefined) => {
    if (!item || item.reason) return
    if (item.open) item.open()
    else item.run?.()
  }, [])

  // What was typed before this field was there.
  const [isSent, setSent] = useState(false)
  const onFocus = () => {
    const typed = takeHeldKeys()
    if (!typed.text) return
    setQuery(typed.text)
    setPicked(null)
    setSent(typed.isSent)
  }
  useEffect(() => {
    if (!isSent) return
    setSent(false)
    choose(active)
  }, [isSent, active, choose])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    const at = active ? items.indexOf(active) : -1
    const move = (to: number) => { event.preventDefault(); setPicked(items[Math.max(0, Math.min(to, items.length - 1))]?.key ?? null) }
    if (event.key === 'ArrowDown') move(at + 1)
    else if (event.key === 'ArrowUp') move(at - 1)
    else if (event.key === 'PageDown') move(at + 8)
    else if (event.key === 'PageUp') move(at - 8)
    else if (event.key === 'Enter') { event.preventDefault(); choose(active) }
    else if (event.key === 'Backspace' && query === '' && page && !actionId) { event.preventDefault(); setPageId(null) }
  }

  const about = context.issues.length === 0 ? null
    : context.issues.length === 1 ? `${context.issues[0].id} · ${context.issues[0].title}` : `${countIssues(context.issues.length)} selected`

  return (
    <>
      {page && (
        <div className="flex items-center gap-2 border-b border-(--color-border) px-4 py-2 text-xs text-(--color-fg-muted)">
          <Icon name={page.icon} size="sm" />
          <span className="shrink-0 font-medium text-(--color-fg)">{actionLabel(page, context.audience)}</span>
          {about && <span className="min-w-0 truncate">{about}</span>}
        </div>
      )}
      <div className="flex items-center border-b border-(--color-border) px-4">
        <Icon name="Search" size="md" className="mr-3 text-(--color-fg-subtle)" />
        <input
          role="combobox"
          aria-label={page ? actionLabel(page, context.audience) : 'Search actions, views, settings and issues'}
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={active && `${listId}-${active.key}`}
          aria-autocomplete="list"
          value={query}
          onChange={event => { setQuery(event.target.value); setPicked(null) }}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          placeholder={page && hasOptions(page) ? page.typed?.placeholder ?? 'Choose a value' : 'Search actions, views, settings and issues'}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent py-3.5 text-sm text-(--color-fg) outline-none placeholder:text-(--color-fg-subtle)"
        />
      </div>

      <div ref={list} id={listId} role="listbox" aria-label="Results" className="max-h-[22rem] min-h-0 overflow-y-auto py-2">
        {groups.map(group => (
          <div key={group.title} role="group" aria-label={group.title}>
            <div className="truncate px-4 py-1.5 text-xs text-(--color-fg-subtle)" aria-hidden>{group.title}</div>
            {group.items.map(item => (
              <Option key={item.key} id={`${listId}-${item.key}`} item={item} active={item === active} onPoint={() => setPicked(item.key)} onChoose={() => choose(item)} />
            ))}
          </div>
        ))}
      </div>
      <div role="status" className="px-4 text-center text-sm text-(--color-fg-muted) not-empty:pb-4">
        {search.error !== null ? 'Could not search the issues. Try again in a moment.'
          : items.length > 0 ? null
            : search.searching ? 'Searching…'
              : page && hasOptions(page) && page.typed ? typedProblem(page, context, text) : (
                <div className="flex flex-col items-center gap-2">
                  <span>Nothing found for “{text}”</span>
                  {(() => {
                    const recovery = paletteEmptyAction(query, scope)
                    return (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {recovery.broadenedQuery && recovery.broadenLabel && (
                          <Button size="xs" variant="secondary" onClick={() => { setQuery(recovery.broadenedQuery!); setPicked(null) }}>
                            {recovery.broadenLabel}
                          </Button>
                        )}
                        {recovery.canClear && (
                          <Button size="xs" variant="ghost" onClick={() => { setQuery(''); setPicked(null) }}>
                            Clear search
                          </Button>
                        )}
                      </div>
                    )
                  })()}
                </div>
              )}
      </div>

      <div className="flex shrink-0 items-center gap-4 border-t border-(--color-border) px-4 py-2 text-xs text-(--color-fg-subtle)">
        <span className="flex items-center gap-1.5"><Kbd>Enter</Kbd> choose</span>
        {page && !actionId && <span className="flex items-center gap-1.5"><Kbd>Backspace</Kbd> back</span>}
        {!page && <span className="flex items-center gap-1.5"><Kbd>&gt;</Kbd> actions only</span>}
        {!page && hasBeads && <span className="flex items-center gap-1.5"><Kbd>#</Kbd> issues only</span>}
        <span className="flex items-center gap-1.5"><Kbd>Esc</Kbd> close</span>
      </div>
    </>
  )
}

function Option({ id, item, active, onPoint, onChoose }: { id: string; item: Item; active: boolean; onPoint: () => void; onChoose: () => void }) {
  return (
    <Button
      id={id}
      role="option"
      aria-selected={active}
      aria-disabled={item.reason ? true : undefined}
      tabIndex={-1}
      variant="ghost"
      onMouseMove={active ? undefined : onPoint}
      onMouseDown={event => event.preventDefault()}
      onClick={onChoose}
      className={[
        'h-auto w-full justify-start gap-3 rounded-none border-0 px-4 py-2 text-left font-normal',
        active ? 'bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)' : '',
        item.reason ? 'text-(--color-fg-subtle)' : 'text-(--color-fg)',
      ].join(' ')}
    >
      {item.icon && <Icon name={item.icon} size="sm" className="shrink-0 text-(--color-fg-subtle)" />}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.current && <Icon name="Check" size="sm" aria-label="Current value" className="shrink-0" />}
      {(item.reason ?? item.detail) && <span className="max-w-[60%] shrink-0 truncate text-xs text-(--color-fg-subtle)">{item.reason ?? item.detail}</span>}
      {item.shortcut && !item.reason && <Kbd>{item.shortcut}</Kbd>}
    </Button>
  )
}

const rememberIssue = (project: string | null, id: string) => { if (project) rememberItem({ kind: 'issue', project, id }) }

const GROUP_TITLES: Array<[Action['group'], string]> = [['create', 'Create'], ['view', 'Go to'], ['app', 'App'], ['settings', 'Settings']]

function useMainGroups(
  context: ActionContext, text: string, scope: 'actions' | 'issues' | null, close: PaletteProps['close'], openPage: (id: string) => void,
): Group[] {
  const recent = useRecentItems(state => state.items)
  const client = useQueryClient()
  const offered = useMemo(() => offeredActions(context), [context])

  if (scope === 'issues') return []

  const toItem = ({ action, label, reason }: (typeof offered)[number], prefix = ''): Item => ({
    key: prefix + action.id, label, icon: action.icon, reason, score: matchScore(text, label, action.keywords),
    shortcut: action.shortcut && shortcutLabel(action.shortcut),
    ...(hasOptions(action)
      ? { open: () => { rememberItem({ kind: 'action', id: action.id }); openPage(action.id) } }
      : { run: () => close(() => { rememberItem({ kind: 'action', id: action.id }); action.run(context) }) }),
  })
  const inGroup = (group: Action['group']) => offered
    .filter(({ action }) => action.group === group)
    .map(entry => toItem(entry))
    .filter(item => item.score > 0)
    // Stable, so equal matches keep the order of the action list.
    .sort((a, b) => b.score - a.score)

  const { issues } = context
  const about: Group = {
    title: issues.length === 1 ? `${issues[0].id} · ${issues[0].title}` : `${countIssues(issues.length)} selected`,
    items: inGroup('issue'),
  }

  const project = context.project?.path
  const recentItems = text || scope ? [] : recent.flatMap((item): Item[] => {
    if (item.kind === 'action') {
      const entry = offered.find(({ action, reason }) => action.id === item.id && !reason)
      return entry ? [toItem(entry, 'recent:')] : []
    }
    if (item.project !== project || !context.hasBeads) return []
    const title = loadedIssueList(client, project)?.find(task => task.id === item.id)?.title
      ?? client.getQueryData<TaskDetail>(['task', project, item.id])?.title
    return [{
      key: `recent:issue:${item.id}`, label: title ?? item.id, detail: title && item.id, icon: 'CircleDot', score: 1,
      run: () => close(() => { rememberIssue(item.project, item.id); context.services.openIssue(item.id) }),
    }]
  }).slice(0, RECENT_SHOWN)

  return [
    // First, because the actions for an issue fill the list.
    { title: 'Recent', items: recentItems },
    about,
    // Settings are many, and wait until something is typed.
    ...GROUP_TITLES.filter(([group]) => group !== 'settings' || text).map(([group, title]) => ({ title, items: inGroup(group) })),
  ]
}

function optionGroups(action: ChoiceAction, context: ActionContext, text: string, close: PaletteProps['close']): Group[] {
  const run = (change: Parameters<ActionContext['services']['apply']>[1]) => () => close(() => context.services.apply(context.issues, change))
  const items: Item[] = action.options(context)
    .map(option => ({ key: option.id, label: option.label, current: option.current, score: matchScore(text, option.label), run: run(option.change) }))
    .filter(item => item.score > 0)
  if (text && action.typed) {
    const typed = action.typed.parse(text, context)
    if (typeof typed !== 'string' && !items.some(item => item.key === typed.id)) {
      items.push({ key: typed.id, label: typed.label, icon: 'Plus', current: typed.current, score: 0.5, run: run(typed.change) })
    }
  }
  return items.length > 0 ? [{ title: actionLabel(action, context.audience), items }] : []
}

function typedProblem(action: ChoiceAction, context: ActionContext, text: string): string {
  const typed = action.typed?.parse(text, context)
  return typeof typed === 'string' ? typed : ''
}
