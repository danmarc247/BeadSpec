import { useCallback } from 'react'
import type { BeadLink } from '../../../bindings'
import { useAppState } from '../../../contexts/HashStateContext'
import { useActiveProject } from '../../../hooks/useProject'
import { useSwitchProject } from '../../../hooks/useSwitchProject'
import { useWorkspaceStore } from '../../../stores/workspace'
import { useToast } from '../../ui/useToast'
import { useCity } from './cityContext'

/** Opens projects and beads of a city. A bead lives in one rig, so opening it may switch projects. */
export function useCityNavigation() {
  const activeProject = useActiveProject()
  const { city, project } = useCity()
  const { setState } = useAppState()
  const switchProject = useSwitchProject()
  const { toast } = useToast()

  /** The open project may be a subfolder of the rig, or reach it through a symlink. */
  const openRig = project?.matches.find(match => match.city_path === city.path)?.rig_name ?? null
  const isOpen = useCallback(
    (path: string, rig: string | null) => path === activeProject || (rig !== null && rig === openRig),
    [activeProject, openRig],
  )

  const openProject = useCallback(async (path: string): Promise<boolean> => {
    try {
      return await switchProject(path) !== null
    } catch (e) {
      toast(`Could not open ${path}. ${e instanceof Error ? e.message : String(e)}`)
      return false
    }
  }, [switchProject, toast])

  const openBead = useCallback(async (bead: BeadLink) => {
    if (!bead.project_path) return
    if (!isOpen(bead.project_path, bead.rig) && !(await openProject(bead.project_path))) return
    useWorkspaceStore.getState().openPreview(bead.id)
    setState({ view: 'all' })
  }, [isOpen, openProject, setState])

  return { isOpen, openProject, openBead }
}
