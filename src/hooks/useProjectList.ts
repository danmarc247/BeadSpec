import { useCallback } from 'react'
import { getStore } from '../lib/storeCache'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ProjectMeta } from '../bindings'
import { commands, unwrap } from '../ipc'
import { getWebCompanionToken, isWebCompanionBrowser } from '../lib/ipcTransport'
import { isSshProject, mergeProjects } from '../lib/projectPath'
import { useSwitchProject } from './useSwitchProject'

const PROJECTS_KEY = ['project-list']

async function readSaved(): Promise<ProjectMeta[]> {
  const store = await getStore('app.json')
  const saved = await store.get<ProjectMeta[]>('saved-projects') ?? []
  const legacySsh = await store.get<ProjectMeta[]>('ssh-projects') ?? []
  return mergeProjects(saved, legacySsh)
}

/** One broken source must not hide the projects of the other. */
const orNone = (projects: Promise<ProjectMeta[]>) => projects.catch((error: unknown) => {
  console.error('Could not read the list of projects:', error)
  return []
})

/** Projects that were found on this computer, and those that were added. */
export function useProjectList(): ProjectMeta[] {
  const { data } = useQuery({
    queryKey: PROJECTS_KEY,
    queryFn: async () => {
      // The bridge invalidates this query after connecting. Avoid a request
      // before sign-in and never mix desktop project history into a web session.
      if (isWebCompanionBrowser()) return getWebCompanionToken() ? orNone(unwrap(commands.listProjects())) : []
      return mergeProjects(...await Promise.all([orNone(unwrap(commands.listProjects())), orNone(readSaved())]))
    },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  return data ?? []
}

async function save(meta: ProjectMeta) {
  const store = await getStore('app.json')
  const keep = async (key: string) => {
    const saved = await store.get<ProjectMeta[]>(key) ?? []
    await store.set(key, [...saved.filter(project => project.project_path !== meta.project_path), meta])
  }
  await keep('saved-projects')
  // Older versions read SSH projects from here.
  if (isSshProject(meta.project_path)) await keep('ssh-projects')
  await store.save()
}

/** Open a project and keep it in the list. Null when the user decided to stay; rejects with a readable Error. */
export function useAddToProjects() {
  const client = useQueryClient()
  const openProject = useSwitchProject()
  return useCallback(async (address: string) => {
    const meta = await openProject(address)
    if (!meta) return null
    client.setQueryData<ProjectMeta[]>(PROJECTS_KEY, listed => listed && mergeProjects(listed, [meta]))
    // The project is open; that the list was not saved is no reason to stop.
    try {
      await save(meta)
      void client.invalidateQueries({ queryKey: PROJECTS_KEY })
    } catch (error) {
      console.warn('Could not save the project list:', error)
    }
    return meta
  }, [client, openProject])
}
