import { emit } from '@tauri-apps/api/event'
import type { OpenSpecPlaces, PlanningHomeState } from '../bindings'
import type { CommandHandlers } from './ipc'

const PLACES: OpenSpecPlaces = {
  stores: [
    { id: 'harbor-plans', folder: '/home/dev/openspec/harbor-plans' },
    { id: 'team-standards', folder: '/home/dev/openspec/team-standards' },
  ],
  worksets: [{
    name: 'harbor-all', tool: 'code',
    members: [{ name: 'harbor', path: '/home/dev/code/harbor' }, { name: 'harbor-plans', path: '/home/dev/openspec/harbor-plans' }],
  }],
  tools: [
    { id: 'code', label: 'VS Code', problem: null },
    { id: 'cursor', label: 'Cursor', problem: 'The command cursor is not on the PATH.' },
    { id: 'claude', label: 'Claude Code', problem: 'OpenSpec opens worksets in coding agents only when OPENSPEC_ENABLE_CLI_AGENT_OPENERS=1 is set.' },
    { id: 'zed', label: 'Zed', problem: null },
  ],
  tools_problem: null,
}

/** The store chosen in this window. */
export function createStoreHandlers(): Pick<CommandHandlers, 'getPlanningHome' | 'choosePlanningStore' | 'readOpenSpecPlaces'> {
  let chosen: string | null = null
  const state = (project: string): PlanningHomeState => {
    const store = PLACES.stores.find(({ id }) => id === chosen)
    return { home: { folder: store?.folder ?? project, store: chosen, is_chosen: store !== undefined }, chosen, problem: null }
  }
  return {
    getPlanningHome: project => state(project),
    choosePlanningStore: async (project, store) => {
      chosen = store
      await emit('changes_list_changed', { project })
      return state(project)
    },
    readOpenSpecPlaces: () => PLACES,
  }
}
