import type { TopLevelView } from '../../components/layout/viewSelection'
import type { AppHashState } from '../hashState'
import { findTopicMeta, type TopicId } from './meta'
import type { HelpAudience } from './types'

/** The topic each view opens the help with. A new view does not compile without one. */
export const VIEW_TOPICS: Record<TopLevelView, TopicId> = {
  all: 'beadspec.issues',
  'needs-you': 'beadspec.needs-you',
  focus: 'beadspec.focus',
  ready: 'beads.ready',
  board: 'beadspec.board',
  progress: 'beadspec.progress',
  costs: 'beadspec.costs',
  health: 'beadspec.health',
  changes: 'openspec.what',
  activity: 'beadspec.activity',
  processes: 'gitnexus.flows',
  memory: 'beadspec.memory',
  gascity: 'gas-city.what',
  tracker: 'beadspec.tracker',
  'past-sessions': 'beadspec.past-sessions',
}

/** By the id of the tab in gas-city/tabs.ts. */
export const CITY_TAB_TOPICS: Record<string, TopicId | undefined> = {
  overview: 'gas-city.what',
  agents: 'gas-city.agents',
  rigs: 'gas-city.rigs',
  convoys: 'gas-city.convoys',
  orders: 'gas-city.orders',
  formulas: 'gas-city.formulas',
  waits: 'gas-city.waits',
  health: 'gas-city.health',
  contexts: 'gas-city.contexts',
  computer: 'gas-city.service',
  commands: 'gas-city.commands',
  mail: 'gas-city.mail',
  packs: 'gas-city.packs',
  settings: 'gas-city.settings',
  chat: 'gas-city.chat',
  activity: 'gas-city.agents',
  about: 'gas-city.what',
}

function topicOf(view: TopLevelView, state: AppHashState): TopicId {
  switch (view) {
    case 'changes':
      if (state.openspec?.tab === 'specs') return 'openspec.spec'
      if (state.openspec?.tab === 'cleanup') return 'openspec.archive'
      if (state.openspec?.change) return state.openspec.section === 'requirements' ? 'openspec.review' : 'openspec.change'
      return VIEW_TOPICS.changes
    case 'health':
      return state.healthTab === 'formulas' ? 'beads.formulas' : VIEW_TOPICS.health
    case 'gascity':
      return CITY_TAB_TOPICS[state.gasCityTab ?? 'overview'] ?? VIEW_TOPICS.gascity
    default:
      return VIEW_TOPICS[view]
  }
}

/** What the reader is looking at right now. */
export function topicForView(view: TopLevelView, state: AppHashState, audience: HelpAudience): TopicId {
  const topic = topicOf(view, state)
  return findTopicMeta(topic, audience) ? topic : 'beadspec.what'
}
