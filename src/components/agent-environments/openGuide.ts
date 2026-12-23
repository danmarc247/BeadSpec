import type { EnvironmentId } from '../../lib/agentEnvironments/types'
import { openSettingsPage } from '../settings/SettingsDialog'
import { useGuideStore } from './guideState'

export function openAgentEnvironments(page?: EnvironmentId) {
  if (page) useGuideStore.setState({ page })
  openSettingsPage('environments')
}
