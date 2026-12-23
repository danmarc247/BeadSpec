import { create } from 'zustand'

export type ProjectSource = 'local' | 'wsl' | 'ssh' | 'gascity'

interface AddProjectState {
  open: boolean
  source: ProjectSource
  /** Filled in and checked at once, for a folder that is known already. */
  address: string
}

export const useAddProject = create<AddProjectState>(() => ({ open: false, source: 'local', address: '' }))

export function openAddProject({ source = 'local', address = '' }: Partial<Pick<AddProjectState, 'source' | 'address'>> = {}) {
  useAddProject.setState({ open: true, source, address })
}

export const closeAddProject = () => useAddProject.setState({ open: false })
