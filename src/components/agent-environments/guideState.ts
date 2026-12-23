import { create } from 'zustand'
import type { EnvironmentId } from '../../lib/agentEnvironments/types'

interface GuideState {
  open: boolean
  page: EnvironmentId
}

export const useGuideStore = create<GuideState>(() => ({ open: false, page: 't3code' }))

export function openAgentEnvironments(page?: EnvironmentId) {
  useGuideStore.setState(page ? { open: true, page } : { open: true })
}
