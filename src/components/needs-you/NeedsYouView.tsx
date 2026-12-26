import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useNeedsYou, type NeedsSource, type NeedsYouList } from '../../hooks/useNeedsYou'
import { useViewFilters } from '../../hooks/useViewFilters'
import type { NeedItem } from '../../lib/needs-you/items'
import { isNew, useNeedsYouMemory } from '../../stores/needsYouMemory'
import { useTextDrafts } from '../../stores/textDrafts'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { useShortcut } from '../shortcuts/useShortcut'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { ViewHeader } from '../ui/ViewHeader'
import { needFilters, type NeedRow } from './filters'
import { NeedDetail } from './NeedDetail'
import { NeedList, type UnsentText } from './NeedList'
import { draftKey, useNeedActions } from './useNeedActions'

/** Below 42rem the list and the item do not fit next to each other. */
const SIDE_BY_SIDE = 672

export function NeedsYouView() {
  const needs = useNeedsYou()
  if (needs.project === null) {
    return (
      <div className="flex h-full flex-col">
        <ViewHeader title="Needs you" />
        <EmptyState icon={<Icon name="FolderOpen" size="lg" />} title="No project connected" description="Connect a project to see what waits for you." />
      </div>
    )
  }
  return <ProjectNeeds key={needs.project} needs={needs} project={needs.project} />
}

function ProjectNeeds({ needs, project }: { needs: NeedsYouList; project: string }) {
  const { items, all, isReady } = needs
  // Marks compare with the last visit, so they stay while this one goes on.
  const [lastVisit] = useState(() => useNeedsYouMemory.getState().projects[project])
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [selected, setSelected] = useState<NeedItem | null>(null)
  const [focusTurn, setFocusTurn] = useState(0)
  const rows = useMemo(() => items.map((item): NeedRow => ({ item, isNew: isNew(lastVisit, item) })), [items, lastVisit])
  const view = useViewFilters('needs-you', needFilters, rows)
  const visible = view.rows

  const bodyRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  /** Where the focus goes back to when the sheet closes. */
  const lastShown = useRef<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const isWide = useIsWide(bodyRef)
  useRememberVisit(project, needs)

  const select = useCallback((item: NeedItem | null) => {
    setSelected(item)
    if (!item) return
    lastShown.current = item.key
    setOpened(current => new Set(current).add(item.key))
  }, [])

  const focusItem = (key: string | null) => {
    const elements = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-need]') ?? [])
    const target = elements.find(element => element.dataset.need === key) ?? elements[0] ?? listRef.current
    target?.focus()
  }

  // Next to the list there is always something to read. A sheet only opens when asked for.
  const first = visible[0]?.item
  if (selected === null && isWide && first) select(first)

  // After an action the next item moves up, so that work goes on without searching for it.
  const latest = useRef({ selected, visible })
  useEffect(() => { latest.current = { selected, visible } })
  const onDone = (item: NeedItem) => {
    // A write can take seconds. Leave somebody alone who has gone on to another item.
    const { selected: open, visible } = latest.current
    if (open?.key !== item.key) return
    const index = visible.findIndex(row => row.item.key === item.key)
    const next = index === -1 ? visible[0]?.item : (visible[index + 1] ?? visible[index - 1])?.item
    select(next && next.key !== item.key ? next : null)
    setFocusTurn(turn => turn + 1)
  }
  const actions = useNeedActions(project, all, { onDone, onRowGone: () => listRef.current?.focus() })

  useEffect(() => {
    if (focusTurn === 0) return
    const target = headingRef.current ?? listRef.current
    target?.focus()
  }, [focusTurn])

  const current = selected && all.find(item => item.key === selected.key)
  // A reader must never inherit an editor's open agent prompt after disconnect.
  const lostCity = selected?.kind === 'session' && !needs.sources.some(source => source.id === 'city')
  if (lostCity) select(null)
  const shown = lostCity ? null : current ?? selected
  const isGone = selected !== null && !current && hasAnswered(needs, sourceOf(selected))
  const position = shown ? visible.findIndex(row => row.item.key === shown.key) : -1

  const move = (step: 1 | -1) => {
    const next = position === -1 ? visible[0] : visible[position + step]
    if (!next) return
    const wasInList = listRef.current?.contains(document.activeElement)
    select(next.item)
    if (wasInList) requestAnimationFrame(() => focusItem(next.item.key))
    else if (document.activeElement !== document.body) setFocusTurn(turn => turn + 1)
  }
  useShortcut('previewNext', () => move(1))
  useShortcut('previewPrevious', () => move(-1))
  useShortcut('focusNext', () => move(1))
  useShortcut('focusPrevious', () => move(-1))

  const selectIssue = (id: string) => {
    const row = visible.find(candidate => candidate.item.issueId === id)
    if (!row) return false
    select(row.item)
    setFocusTurn(turn => turn + 1)
    return true
  }

  const unsent = useUnsent(project, needs, selected)
  const steps = shown && (
    <div className="flex items-center gap-1">
      {position !== -1 && <span className="mr-1 text-xs tabular-nums text-(--color-fg-muted)">{position + 1} of {visible.length}</span>}
      <Button size="sm" variant="ghost" aria-label="Previous item" disabled={position <= 0} onClick={() => move(-1)}><Icon name="ChevronUp" size="sm" /></Button>
      <Button size="sm" variant="ghost" aria-label="Next item" disabled={position !== -1 ? position >= visible.length - 1 : visible.length === 0} onClick={() => move(1)}><Icon name="ChevronDown" size="sm" /></Button>
    </div>
  )
  const detail = shown && <NeedDetail item={shown} project={project} actions={actions} isGone={isGone} headingRef={headingRef} />

  return (
    <div data-tour="needs-you" className="flex h-full flex-col overflow-hidden">
      <ViewHeader title="Needs you" description="What cannot go on, or cannot be finished, without a person" actions={isWide ? steps : undefined} />
      <ViewFilterBar view={view} className="px-(--space-page-x) py-2" />
      <Sources needs={needs} />
      <div ref={bodyRef} className="flex min-h-0 flex-1">
        <section aria-label="Items that need you" className={isWide && (shown || items.length > 0) ? 'w-2/5 max-w-lg shrink-0 border-r border-(--color-border)' : 'min-w-0 flex-1'}>
          <NeedList
            project={project} rows={visible} isGrouped={view.state.sort === null || view.state.sort === undefined || view.state.sort === 'suggested'}
            opened={opened} selected={shown?.key ?? null} onSelect={select} onSelectIssue={selectIssue}
            waitingTotal={needs.waitingTotal} putOff={needs.putOff} unsent={unsent} actions={actions} listRef={listRef}
          >
            {!isReady && needs.sources.some(source => source.isLoading) ? <div role="status" aria-label="Loading"><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>
              : view.total === 0 ? <div className="px-2"><Nothing needs={needs} /></div>
              : visible.length === 0 ? <NoMatches view={view} />
              : null}
          </NeedList>
        </section>
        {isWide && detail && <section aria-label="Selected item" className="min-w-0 flex-1 bg-(--color-surface)">{detail}</section>}
      </div>
      {!isWide && (
        <Dialog.Root open={shown !== null} onOpenChange={open => { if (!open) select(null) }}>
          {shown && (
            <Dialog.Content
              aria-describedby={undefined}
              onOpenAutoFocus={event => { event.preventDefault(); headingRef.current?.focus() }}
              onCloseAutoFocus={event => { event.preventDefault(); focusItem(lastShown.current) }}
              onInteractOutside={event => {
                // Undo and Reopen are in a message outside the sheet.
                if (event.target instanceof Element && event.target.closest('[role=status]')) event.preventDefault()
              }}
              className="inset-y-0 left-auto right-0 h-full max-h-none w-full max-w-xl translate-x-0 translate-y-0 rounded-none border-y-0 border-r-0"
            >
              <Dialog.Header className="flex items-center justify-between gap-2 px-(--space-dialog) py-2 text-sm">
                Needs you
                <span className="flex items-center gap-1">
                  {steps}
                  <Dialog.Close asChild><Button size="sm" variant="ghost" aria-label="Back to the list"><Icon name="X" size="sm" /></Button></Dialog.Close>
                </span>
              </Dialog.Header>
              <div className="min-h-0 flex-1">{detail}</div>
            </Dialog.Content>
          )}
        </Dialog.Root>
      )}
    </div>
  )
}

function sourceOf({ kind }: NeedItem): NeedsSource['id'] {
  switch (kind) {
    case 'session': case 'mail': case 'failed': case 'stuck': return 'city'
    case 'plan': return 'plans'
    case 'mentioned': return 'commits'
    case 'reply': return 'replies'
    default: return 'issues'
  }
}

/** Only then does a missing item mean that it is gone. */
const hasAnswered = ({ sources }: NeedsYouList, id: NeedsSource['id']) =>
  sources.some(source => source.id === id && !source.isLoading && source.error === null)

function useIsWide(ref: RefObject<HTMLElement | null>): boolean {
  const [isWide, setIsWide] = useState(() => window.innerWidth >= SIDE_BY_SIDE)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(entries => setIsWide(entries[0].contentRect.width >= SIDE_BY_SIDE))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return isWide
}

/** Everything listed counts as seen when you leave, by another view or by closing the app. */
function useRememberVisit(project: string, needs: NeedsYouList) {
  const latest = useRef(needs)
  useEffect(() => { latest.current = needs })
  useEffect(() => {
    const leave = () => {
      const { items, all, isReady, isComplete } = latest.current
      if (!isReady) return
      const memory = useNeedsYouMemory.getState()
      memory.markSeen(project, items)
      if (isComplete) memory.prune(project, all)
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [project])
}

/** Answers that were typed for questions that are gone. */
function useUnsent(project: string, needs: NeedsYouList, selected: NeedItem | null): UnsentText[] {
  const { all, putOff } = needs
  const drafts = useTextDrafts(s => s.drafts)
  const isKnown = hasAnswered(needs, 'issues') && hasAnswered(needs, 'replies')
  return useMemo(() => {
    if (!isKnown) return []
    const known = new Set([...all.map(item => item.issueId ?? item.key), ...putOff.map(item => item.id), selected?.issueId ?? selected?.key])
    const prefix = draftKey(project, '')
    return Object.entries(drafts)
      .filter(([key]) => key.startsWith(prefix) && !known.has(key.slice(prefix.length)))
      // Mail and other parts of a city keep their text under a longer name.
      .map(([key, text]) => ({ key, id: key.slice(prefix.length), text }))
      .filter(({ id }) => !id.includes(':'))
  }, [drafts, project, all, putOff, isKnown, selected])
}

/** One line for each source that failed or answered only in part. The others stay usable. */
function Sources({ needs }: { needs: NeedsYouList }) {
  const { sources, elsewhere, uncheckedReplies, onlyInApp } = needs
  const failed = sources.filter(source => source.error !== null)
  const partial = sources.filter(source => source.error === null && source.problems.length > 0)
  if (failed.length + partial.length + elsewhere + uncheckedReplies + onlyInApp.length === 0) return null
  return (
    <div className="flex shrink-0 flex-col gap-(--space-stack-tight) border-b border-(--color-border) px-(--space-page-x) py-2 text-xs text-(--color-fg-muted)">
      {failed.map(source => (
        <div key={source.id} role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Icon name="CircleX" size="sm" className="shrink-0 text-(--color-danger)" />
          <span className="font-medium text-(--color-fg)">{source.label} could not be loaded.</span>
          <Reason source={source} text={source.error ?? ''} />
          <Button size="xs" onClick={source.retry} aria-label={`Try again: ${source.label}`}>Try again</Button>
        </div>
      ))}
      {partial.map(source => (
        <div key={source.id} className="flex flex-wrap items-center gap-x-2">
          <Icon name="Info" size="sm" className="shrink-0" />
          <span>{source.label}: parts of the answer are missing.</span>
          <Reason source={source} text={source.problems.join('\n')} />
        </div>
      ))}
      {elsewhere > 0 && <p>{elsewhere === 1 ? '1 item' : `${elsewhere} items`} of other projects in this city {elsewhere === 1 ? 'is' : 'are'} only in the Gas City view.</p>}
      {uncheckedReplies > 0 && <p>{uncheckedReplies} older issues with comments were not checked for replies.</p>}
      {onlyInApp.length > 0 && <p>Not checked in the browser: {onlyInApp.join(' and ')}. The BeadSpec+ app checks {onlyInApp.length === 1 ? 'this' : 'both'}.</p>}
    </div>
  )
}

function Reason({ source, text }: { source: NeedsSource; text: string }) {
  return (
    <details className="min-w-0">
      <summary className="min-h-6 cursor-pointer content-center" aria-label={`Technical details: ${source.label}`}>Technical details</summary>
      <p className="whitespace-pre-wrap font-mono [overflow-wrap:anywhere]">{text}</p>
    </details>
  )
}

function Nothing({ needs }: { needs: NeedsYouList }) {
  const failed = needs.sources.some(source => source.error !== null)
  const hasCity = needs.sources.some(source => source.id === 'city')
  if (needs.sources.length === 0) {
    return <EmptyState icon={<Icon name="Inbox" size="lg" />} title="Nothing to watch here" description="This project has no issues, plans or agents that are switched on in Settings." />
  }
  if (failed) {
    return <EmptyState icon={<Icon name="CircleHelp" size="lg" />} title="Not everything could be checked" description="Nothing waits for you in the parts that answered. Try the others again above." />
  }
  return (
    <EmptyState
      icon={<Icon name="CircleCheck" size="lg" />}
      title="Nothing waits for you"
      description={`Questions, decisions, stuck work and finished work that is still open show up here.${hasCity ? ' Gas City cannot see every question that an agent asks in its own terminal.' : ''}`}
    />
  )
}
