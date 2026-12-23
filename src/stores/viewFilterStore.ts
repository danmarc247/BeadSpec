/**
 * Filters per project and view, kept in layout.json. Components use hooks/useViewFilters.
 */
import { create } from 'zustand'
import { load } from '@tauri-apps/plugin-store'
import type { SavedFilterState } from '../lib/view-filters'

const STORE_FILE = 'layout.json'
const KEY = 'viewFilters'
const SAVE_DELAY_MS = 250

/** Saved values are unknown because the file can be old or damaged; parseFilterState checks them. */
type SavedViews = Record<string, unknown>
type SavedProjects = Record<string, SavedViews>

export const useViewFilterStore = create<{ projects: SavedProjects }>(() => ({ projects: {} }))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const openFile = () => load(STORE_FILE, { defaults: {}, autoSave: false })

let loading: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

async function readFile() {
  const store = await openFile()
  const raw = await store.get<unknown>(KEY)
  if (!isRecord(raw)) return
  useViewFilterStore.setState(({ projects }) => {
    const merged = { ...projects }
    // Changes made while the file was loading are newer than the file.
    for (const [project, views] of Object.entries(raw)) {
      if (isRecord(views)) merged[project] = { ...views, ...projects[project] }
    }
    return { projects: merged }
  })
}

/** Read the file once. After a failure the next call tries again. */
function loadOnce(): Promise<void> {
  return loading ??= readFile().catch(error => {
    loading = null
    throw error
  })
}

export async function loadViewFilters() {
  try {
    await loadOnce()
  } catch (error) {
    console.warn('[viewFilterStore] load failed:', error)
  }
}

async function save() {
  try {
    // Without the file's content, saving would drop the filters of other projects.
    await loadOnce()
    const store = await openFile()
    await store.set(KEY, useViewFilterStore.getState().projects)
    await store.save()
  } catch (error) {
    console.warn('[viewFilterStore] save failed:', error)
  }
}

export function setViewFilters(project: string, view: string, saved: SavedFilterState) {
  useViewFilterStore.setState(({ projects }) => ({
    projects: { ...projects, [project]: { ...projects[project], [view]: saved } },
  }))
  if (saveTimer !== null) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void save() }, SAVE_DELAY_MS)
}
