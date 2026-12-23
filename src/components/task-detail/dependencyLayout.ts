import { groupBy, type GraphItem } from './dependencyGraph'

/** Every card has this size, so that columns and gaps line up. */
export const NODE = { width: 172, height: 112 }
/** Space left of the first column, the same as for the text above the graph. */
export const MARGIN = 24
/** Cards are still easy to read at this size. */
const SMALLEST_ZOOM = 0.8

const ROW_GAP = 20
const COLUMN_GAP = { min: 44, max: 104 }
const HEADING_HEIGHT = 36
/** Room for the outline of a card. */
const EDGE = 4

const HEADINGS = new Map([[-1, 'Needed first'], [0, 'This item'], [1, 'Can start after it']])

export interface GraphLayout {
  focus: string
  positions: Map<string, { x: number; y: number }>
  headings: Array<{ text: string; x: number; y: number; firstId: string }>
  width: number
  height: number
}

/** One column per step, each centred on the tallest one. */
export function layoutGraph(items: GraphItem[], paneWidth: number): GraphLayout {
  const columns = [...groupBy(items, item => item.depth).entries()].sort(([a], [b]) => a - b)
  const spare = (paneWidth - 2 * MARGIN - columns.length * NODE.width) / Math.max(columns.length - 1, 1)
  const gap = Math.round(Math.min(COLUMN_GAP.max, Math.max(COLUMN_GAP.min, spare)))
  const heightOf = (count: number) => count * (NODE.height + ROW_GAP) - ROW_GAP
  const tallest = Math.max(...columns.map(([, column]) => heightOf(column.length)))

  const positions = new Map<string, { x: number; y: number }>()
  const headings: GraphLayout['headings'] = []
  columns.forEach(([depth, column], index) => {
    const x = index * (NODE.width + gap)
    const top = HEADING_HEIGHT + (tallest - heightOf(column.length)) / 2
    column.forEach((item, row) => positions.set(item.id, { x, y: top + row * (NODE.height + ROW_GAP) }))
    const text = HEADINGS.get(depth)
    if (text) headings.push({ text, x, y: 0, firstId: column[0].id })
  })

  return {
    focus: items.find(item => item.side === null)!.id,
    positions,
    headings,
    width: columns.length * (NODE.width + gap) - gap + EDGE,
    height: HEADING_HEIGHT + tallest + EDGE,
  }
}

/** Whether the whole graph can be shown at once and still be read. */
export function fits({ width, height }: GraphLayout, paneWidth: number, paneHeight: number): boolean {
  return width * SMALLEST_ZOOM <= paneWidth - 2 * MARGIN && height * SMALLEST_ZOOM <= paneHeight
}
