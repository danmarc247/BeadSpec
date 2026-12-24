import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { listen } from '@tauri-apps/api/event'
import { getTaskSummaries } from '../../ipc'
import type { TaskDetail } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { errorMessage } from '../../lib/errorMessage'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { DependencyCanvas } from './DependencyCanvas'
import { DependencyList } from './DependencyList'
import type { ItemActions, ShownItem } from './DependencyItem'
import { buildGraph, loadGraph, sentence, stateOf, type Expanded, type GraphItem, type Side, type Summaries } from './dependencyGraph'

type View = 'graph' | 'list'

const VIEW_KEY = 'beadspec:dependency-view'
/** In a pane smaller than this only one or two cards would fit. */
const SMALLEST_PANE = { width: 480, height: 320 }
/** Beyond this many items a list is quicker to read than a drawing. */
const MANY = 50

const NOTHING_EXPANDED: Expanded = { before: new Set(), after: new Set() }

/** The view the user picked last. Local storage can be blocked; then it lasts until the tab closes. */
function useChosenView(): [View | null, (view: View) => void] {
  const [chosen, setChosen] = useState<View | null>(() => {
    try {
      const stored = localStorage.getItem(VIEW_KEY)
      return stored === 'graph' || stored === 'list' ? stored : null
    } catch {
      return null
    }
  })
  const choose = useCallback((view: View) => {
    setChosen(view)
    try {
      localStorage.setItem(VIEW_KEY, view)
    } catch {
      // Not remembered, but it still applies now.
    }
  }, [])
  return [chosen, choose]
}

interface Size { width: number; height: number }

function useSize() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size | null>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setSize({ width: element.offsetWidth, height: element.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, size }
}

interface Props { task: TaskDetail; project: string }

export function DependencyGraphTab({ task, project }: Props) {
  const queryClient = useQueryClient()
  const { ref, size } = useSize()
  const [expanded, setExpanded] = useState(NOTHING_EXPANDED)
  const isLinked = task.dependencies.length + task.dependents.length > 0

  const { data: map, error, refetch } = useQuery({
    queryKey: ['dep-graph', project, task.id, [...expanded.before].sort(), [...expanded.after].sort()],
    queryFn: () => loadGraph(task.id, expanded, async ids => (await getTaskSummaries(project, ids)).tasks),
    enabled: isLinked && !!project,
    // Opening one more branch keeps what is already drawn.
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

  const mapRef = useRef<Summaries | undefined>(undefined)
  useEffect(() => { mapRef.current = map }, [map])
  useEffect(() => {
    const unlisten = listen<{ project?: string; task_ids: string[] }>('tasks_changed', ({ payload }) => {
      if (payload.project && payload.project !== project) return
      if (payload.task_ids.some(id => id === task.id || mapRef.current?.has(id))) {
        void queryClient.invalidateQueries({ queryKey: ['dep-graph', project, task.id] })
      }
    })
    return () => { void unlisten.then(stop => stop()) }
  }, [task.id, project, queryClient])

  const toggle = useCallback(({ id, side }: GraphItem) => {
    if (side) setExpanded(current => ({ ...current, [side]: toggled(current, side, id) }))
  }, [])

  return (
    <div ref={ref} data-tour="dependencies" className="h-full">
      {!isLinked ? (
        <EmptyState
          icon={<Icon name="GitBranch" size="sm" />}
          title="No dependencies"
          description="Nothing has to be done before this item, and nothing waits for it. Links are added in the Details tab, with “Add a field”."
        />
      ) : error && !map ? (
        <ErrorState title="Could not load the dependencies" details={errorMessage(error)} retry={() => void refetch()} />
      ) : !map || !size ? (
        <div className="p-6" aria-busy="true"><Skeleton className="h-28 w-full max-w-lg" /></div>
      ) : !map.has(task.id) ? (
        <ErrorState title="This item is no longer in the project" retry={() => void refetch()} />
      ) : (
        <Dependencies focus={task.id} map={map} expanded={expanded} toggle={toggle} size={size} />
      )}
    </div>
  )
}

function toggled(expanded: Expanded, side: Side, id: string): ReadonlySet<string> {
  const next = new Set(expanded[side])
  if (!next.delete(id)) next.add(id)
  return next
}

interface DependenciesProps {
  focus: string
  map: Summaries
  expanded: Expanded
  toggle: ItemActions['toggle']
  size: Size
}

function Dependencies({ focus, map, expanded, toggle, size }: DependenciesProps) {
  const { openTask } = useOpenTask()
  const [chosen, choose] = useChosenView()

  const graph = useMemo(() => buildGraph(focus, map, expanded), [focus, map, expanded])
  const items = useMemo(() => graph.items.map(item => show(item, focus, map)), [graph, focus, map])
  const others = useMemo(
    () => graph.others.map(({ id, relation }) => ({
      ...show({ id, depth: 1, side: 'after', via: null, hidden: 0, expanded: false }, focus, map), relation,
    })),
    [graph, focus, map],
  )
  const actions = useMemo((): ItemActions => ({
    open: id => openTask(id, { from: focus }),
    openInNewTab: id => openTask(id, { pin: true, from: focus }),
    toggle,
  }), [openTask, focus, toggle])

  const parent = others.find(item => item.relation === 'Part of' && item.summary)
  const rest = others.length - (parent ? 1 : 0)

  const canDraw = items.length > 1
  const suggested: View =
    size.width < SMALLEST_PANE.width || size.height < SMALLEST_PANE.height || items.length > MANY ? 'list' : 'graph'
  const view = canDraw ? chosen ?? suggested : 'list'

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-1 px-6 pt-4 pb-3">
        <p className="min-w-0 flex-1 basis-60 py-1 text-sm text-(--color-fg-muted)">{sentence(focus, map)}</p>
        {canDraw && (
          <Button
            variant="ghost"
            leadingIcon={<Icon name={view === 'graph' ? 'List' : 'Workflow'} size="sm" />}
            onClick={() => choose(view === 'graph' ? 'list' : 'graph')}
          >
            {view === 'graph' ? 'Show as list' : 'Show as graph'}
          </Button>
        )}
      </div>
      {view === 'graph' && others.length > 0 && (
        <p className="-mt-2 flex shrink-0 flex-wrap items-center gap-x-1.5 px-6 pb-3 text-xs text-(--color-fg-subtle)">
          {parent && (
            <>
              Part of
              <Button variant="link" className="text-xs" onClick={() => actions.open(parent.id)}>{parent.title}</Button>
            </>
          )}
          {parent && rest > 0 && <span aria-hidden>·</span>}
          {rest > 0 && (
            <Button variant="link" className="text-xs" onClick={() => choose('list')}>
              {rest === 1 ? 'One other link' : `${rest} other links`}
            </Button>
          )}
        </p>
      )}
      <div className="min-h-0 flex-1">
        {view === 'graph'
          ? <DependencyCanvas graph={graph} items={items} width={size.width} actions={actions} />
          : <DependencyList items={items} others={others} actions={actions} />}
      </div>
    </div>
  )
}

function show(item: GraphItem, focus: string, map: Summaries): ShownItem {
  const summary = map.get(item.id) ?? null
  return {
    ...item,
    summary,
    title: summary?.title ?? item.id,
    shortId: item.id.split('-').pop() || item.id,
    state: stateOf(item.id, focus, map),
  }
}
