/**
 * Filters per project and view, kept in layout.json. Components use hooks/useViewFilters.
 */
import { create } from 'zustand'
import { getStore } from '../lib/storeCache'
import { isRecord } from '../lib/isRecord'
import type { SavedFilterState } from '../lib/view-filters'

const STORE_FILE = 'layout.json'
const KEY = 'viewFilters'
const SAVED_VIEWS_KEY = 'viewFilterPresets'
const SAVE_DELAY_MS = 250

export interface SavedFilterView {
  id: string
  name: string
  state: SavedFilterState
}

/** Saved values are unknown because the file can be old or damaged; parseFilterState checks them. */
type SavedViews = Record<string, unknown>
type SavedProjects = Record<string, SavedViews>
type SavedViewLists = Record<string, Record<string, SavedFilterView[]>>

export const useViewFilterStore = create<{
  projects: SavedProjects
  savedViews: SavedViewLists
}>(() => ({ projects: {}, savedViews: {} }))

const openFile = () => getStore(STORE_FILE)

let loading: Promise<void> | null = null
let loadingPresets: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

const warnSaveFailed = (error: unknown) => console.warn('[viewFilterStore] save failed:', error)

function parseSavedViewList(raw: unknown): SavedFilterView[] {
  if (!Array.isArray(raw)) return []
  const result: SavedFilterView[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    if (typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim()) continue
    if (!isRecord(item.state)) continue
    result.push({ id: item.id, name: item.name.trim(), state: item.state as SavedFilterState })
  }
  return result
}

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

async function readPresetsFile() {
  const store = await openFile()
  const rawPresets = await store.get<unknown>(SAVED_VIEWS_KEY)
  if (!isRecord(rawPresets)) return
  useViewFilterStore.setState(({ savedViews }) => {
    const mergedSavedViews = { ...savedViews }
    for (const [project, views] of Object.entries(rawPresets)) {
      if (!isRecord(views)) continue
      const fromFile: Record<string, SavedFilterView[]> = {}
      for (const [viewId, list] of Object.entries(views)) {
        const parsed = parseSavedViewList(list)
        if (parsed.length > 0) fromFile[viewId] = parsed
      }
      mergedSavedViews[project] = { ...fromFile, ...savedViews[project] }
    }
    return { savedViews: mergedSavedViews }
  })
}

/** Read the file once. After a failure the next call tries again. */
function loadOnce(): Promise<void> {
  return loading ??= readFile().catch(error => {
    loading = null
    throw error
  })
}

function loadPresetsOnce(): Promise<void> {
  return loadingPresets ??= readPresetsFile().catch(error => {
    loadingPresets = null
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

export async function loadSavedFilterViews() {
  try {
    await loadPresetsOnce()
  } catch (error) {
    console.warn('[viewFilterStore] load presets failed:', error)
  }
}

/**
 * Give the filters to the desktop side at once and write the file when changes pause. The
 * desktop side also writes the file on exit, so closing the window loses nothing.
 */
async function save() {
  try {
    // Without the file's content, saving would drop the filters of other projects.
    await loadOnce()
    const store = await openFile()
    await store.set(KEY, useViewFilterStore.getState().projects)
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => { store.save().catch(warnSaveFailed) }, SAVE_DELAY_MS)
  } catch (error) {
    warnSaveFailed(error)
  }
}

async function savePresets() {
  try {
    await loadPresetsOnce()
    const store = await openFile()
    await store.set(SAVED_VIEWS_KEY, useViewFilterStore.getState().savedViews)
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => { store.save().catch(warnSaveFailed) }, SAVE_DELAY_MS)
  } catch (error) {
    warnSaveFailed(error)
  }
}

export function setViewFilters(project: string, view: string, saved: SavedFilterState) {
  useViewFilterStore.setState(({ projects }) => ({
    projects: { ...projects, [project]: { ...projects[project], [view]: saved } },
  }))
  void save()
}

let nextPresetId = 1

export function saveNamedFilterView(
  project: string,
  view: string,
  name: string,
  state: SavedFilterState,
): SavedFilterView | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  const entry: SavedFilterView = { id: `view-${Date.now()}-${nextPresetId++}`, name: trimmed, state }
  useViewFilterStore.setState(({ savedViews }) => {
    const existing = savedViews[project]?.[view] ?? []
    const lower = trimmed.toLowerCase()
    const idx = existing.findIndex(item => item.name.toLowerCase() === lower)
    const nextList = idx >= 0
      ? existing.map((item, i) => (i === idx ? { ...item, name: trimmed, state } : item))
      : [...existing, entry]
    return {
      savedViews: {
        ...savedViews,
        [project]: { ...savedViews[project], [view]: nextList },
      },
    }
  })
  void savePresets()
  return entry
}

export function deleteNamedFilterView(project: string, view: string, id: string) {
  useViewFilterStore.setState(({ savedViews }) => {
    const existing = savedViews[project]?.[view] ?? []
    const nextList = existing.filter(item => item.id !== id)
    return {
      savedViews: {
        ...savedViews,
        [project]: { ...savedViews[project], [view]: nextList },
      },
    }
  })
  void savePresets()
}
