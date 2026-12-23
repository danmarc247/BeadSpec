import { create } from 'zustand'
import type { EnvironmentId } from '../../lib/agentEnvironments/types'

/** Which guide the settings page shows. */
export const useGuideStore = create<{ page: EnvironmentId }>(() => ({ page: 't3code' }))
