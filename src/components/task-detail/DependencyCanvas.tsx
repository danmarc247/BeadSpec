import { createContext, useCallback, useContext, useEffect, useMemo, type CSSProperties } from 'react'
import {
  Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, useViewportStore,
  type Edge, type Node, type NodeTypes, type Viewport, type ViewportStore,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { PriorityChip } from '../ui/PriorityChip'
import { ItemButtons, StateLine, type ItemActions, type ShownItem } from './DependencyItem'
import type { DependencyGraph } from './dependencyGraph'
import { MARGIN, NODE, fits, layoutGraph, type GraphLayout } from './dependencyLayout'

const ActionsContext = createContext<ItemActions | null>(null)

type CardNode = Node<{ item: ShownItem }, 'card'>
type HeadingNode = Node<{ text: string }, 'heading'>
type AnyNode = CardNode | HeadingNode

function Card({ data: { item } }: { data: CardNode['data'] }) {
  const actions = useContext(ActionsContext)!
  const reveal = useReveal()
  const isFocus = item.side === null
  const text = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs text-(--color-fg-subtle)">
        <span className="truncate">{item.shortId}</span>
        {item.summary && <PriorityChip value={item.summary.priority} />}
      </span>
      <span className="line-clamp-2 text-sm leading-tight font-medium text-(--color-fg)" title={item.title}>{item.title}</span>
      <StateLine state={item.state} className="mt-auto" />
    </>
  )
  const box = 'flex h-full w-full items-stretch justify-start border-0 font-normal whitespace-normal flex-col gap-1.5 rounded-lg px-3.5 py-3 text-left'
  return (
    <div className="group relative h-full w-full">
      <Handle type="target" position={Position.Left} isConnectable={false} className="invisible" />
      {item.summary && !isFocus ? (
        <Button
          variant="ghost"
          onClick={() => actions.open(item.id)}
          onFocus={() => reveal(item.id)}
          className={cn(box, 'bg-(--color-surface-hi) transition-colors duration-(--dur-1) hover:bg-(--color-surface-active)')}
        >
          {text}
        </Button>
      ) : (
        <div
          aria-current={isFocus || undefined}
          className={cn(box, isFocus ? 'bg-(--color-accent-subtle) outline-2 outline-(--color-accent-text)' : 'bg-(--color-surface-hi)')}
        >
          {text}
        </div>
      )}
      <ItemButtons item={item} actions={actions} className="absolute right-1.5 bottom-1.5 rounded-md bg-(--color-surface-hi)" />
      <Handle type="source" position={Position.Right} isConnectable={false} className="invisible" />
    </div>
  )
}

function Heading({ data }: { data: HeadingNode['data'] }) {
  return <h3 className="text-xs text-(--color-fg-subtle)">{data.text}</h3>
}

const nodeTypes: NodeTypes = { card: Card, heading: Heading }

const paneSize = (state: ViewportStore) => `${state.width}x${state.height}`

/** Moves the view when keyboard focus lands on a card outside of it. */
function useReveal() {
  const flow = useReactFlow()
  const size = useViewportStore(paneSize)
  return useCallback((id: string) => {
    const node = flow.getNode(id)
    if (!node) return
    const [width, height] = size.split('x').map(Number)
    const { x, y, zoom } = flow.getViewport()
    const [left, top] = [node.position.x * zoom + x, node.position.y * zoom + y]
    const outside = left < 0 || top < 0 || left + NODE.width * zoom > width || top + NODE.height * zoom > height
    if (outside) void flow.setCenter(node.position.x + NODE.width / 2, node.position.y + NODE.height / 2, { zoom })
  }, [flow, size])
}

interface DependencyCanvasProps {
  graph: DependencyGraph
  items: ShownItem[]
  /** Width of the pane, which decides how far apart the columns stand. */
  width: number
  actions: ItemActions
}

export function DependencyCanvas(props: DependencyCanvasProps) {
  return (
    <ReactFlowProvider>
      <ActionsContext.Provider value={props.actions}>
        <Canvas {...props} />
      </ActionsContext.Provider>
    </ReactFlowProvider>
  )
}

function Canvas({ graph, items, width }: DependencyCanvasProps) {
  const layout = useMemo(() => layoutGraph(graph.items, width), [graph.items, width])
  const { nodes, edges } = useMemo(() => toFlow(graph, items, layout), [graph, items, layout])
  const flow = useReactFlow()
  const size = useViewportStore(paneSize)
  const [paneWidth, paneHeight] = size.split('x').map(Number)
  const isSmall = paneWidth === 0 || fits(layout, paneWidth, paneHeight)

  useEffect(() => {
    if (paneWidth > 0) void flow.setViewport(startView(layout, paneWidth, paneHeight))
  }, [flow, layout, paneWidth, paneHeight])

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="min-h-40 flex-1" role="group" aria-label="Dependency graph">
        <ReactFlow<AnyNode>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          panOnScroll
          minZoom={0.2}
          maxZoom={1.5}
          proOptions={{ hideAttribution: true }}
          // Without it the library paints its own background, in the colours of the system theme.
          style={{ '--xy-background-color': 'transparent' } as CSSProperties}
        />
      </div>
      <div className="flex shrink-0 items-end justify-between gap-4 px-6 py-3">
        <div className="flex gap-1">
          <IconButton label="Zoom in" onClick={() => void flow.zoomIn()}><Icon name="ZoomIn" /></IconButton>
          <IconButton label="Zoom out" onClick={() => void flow.zoomOut()}><Icon name="ZoomOut" /></IconButton>
          <IconButton label="Show everything" onClick={() => void flow.setViewport(wholeView(layout, paneWidth, paneHeight))}>
            <Icon name="Maximize" />
          </IconButton>
        </div>
        {/* Below the graph, so it can never cover a card. */}
        {!isSmall && (
          <MiniMap<AnyNode>
            pannable
            ariaLabel="Overview of the graph"
            style={{ width: 168, height: 84 }}
            bgColor="var(--color-surface)"
            maskColor="color-mix(in srgb, var(--color-bg) 60%, transparent)"
            nodeColor={node => node.type === 'heading' ? 'transparent' : node.data.item.side ? 'var(--color-fg-faint)' : 'var(--color-accent-text)'}
            className="!static !m-0 overflow-hidden rounded-md"
          />
        )}
      </div>
    </div>
  )
}

function toFlow(graph: DependencyGraph, items: ShownItem[], layout: GraphLayout): { nodes: AnyNode[]; edges: Edge[] } {
  // Headings come right before their column, so the graph also reads in order.
  const nodes = items.flatMap((item): AnyNode[] => {
    const heading = layout.headings.find(entry => entry.firstId === item.id)
    // React Flow lets the mouse pass through nodes that cannot be selected or dragged. The cards have buttons.
    const card: CardNode = { id: item.id, type: 'card', position: layout.positions.get(item.id)!, ...NODE, style: { pointerEvents: 'all' }, data: { item } }
    if (!heading) return [card]
    const { text, x, y } = heading
    return [{ id: `heading:${text}`, type: 'heading', position: { x, y }, width: NODE.width, height: 20, data: { text } }, card]
  })
  const edges = graph.arrows.map(({ from, to }) => ({
    id: `${from}>${to}`,
    source: from,
    target: to,
    style: { stroke: 'var(--color-fg-faint)', strokeWidth: 1.5 },
    markerEnd: { type: MarkerType.Arrow, color: 'var(--color-fg-faint)', width: 18, height: 18 },
  }))
  return { nodes, edges }
}

const wholeView = ({ width, height }: GraphLayout, paneWidth: number, paneHeight: number): Viewport => {
  const zoom = Math.max(0.2, Math.min(1, (paneWidth - 2 * MARGIN) / width, paneHeight / height))
  return { x: MARGIN, y: 0, zoom }
}

/** Everything if it stays readable, otherwise this item with what is around it. */
function startView(layout: GraphLayout, paneWidth: number, paneHeight: number): Viewport {
  if (fits(layout, paneWidth, paneHeight)) return wholeView(layout, paneWidth, paneHeight)
  const { x, y } = layout.positions.get(layout.focus)!
  return { x: paneWidth / 2 - x - NODE.width / 2, y: paneHeight / 2 - y - NODE.height / 2, zoom: 1 }
}
