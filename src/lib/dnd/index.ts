/**
 * Internal drag-and-drop adapter isolating `@dnd-kit/*` behind a single boundary.
 * Feature modules import DnD primitives from here so future `@dnd-kit` major
 * upgrades (or swaps) only need to update this file.
 */
export {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Active,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'

export {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'

export { CSS as DndCss } from '@dnd-kit/utilities'
