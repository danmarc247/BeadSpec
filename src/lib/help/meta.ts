import type { HelpAudience, ProductId } from './types'

export interface TopicMeta {
  readonly id: TopicId
  readonly title: string
  readonly product: ProductId
  readonly developerOnly?: boolean
}

/**
 * Lightweight topic index kept in the initial bundle so HelpLink, HelpDock, and topicForView
 * do not pull help prose or toolFacts into startup. Parity with HELP_PRODUCTS is verified in content.test.ts.
 */
export const HELP_TOPICS_META = [
  // BeadSpec+
  { id: 'beadspec.what', title: 'What does BeadSpec+ do?', product: 'beadspec' },
  { id: 'beadspec.software-factory', title: 'What is a software factory, and why use one?', product: 'beadspec' },
  { id: 'beadspec.together', title: 'What does not happen automatically?', product: 'beadspec' },
  { id: 'beadspec.issues', title: 'The issue list', product: 'beadspec' },
  { id: 'beadspec.changed', title: 'The dots: what changed since you last looked', product: 'beadspec' },
  { id: 'beadspec.needs-you', title: 'Needs you: what waits for a person', product: 'beadspec' },
  { id: 'beadspec.focus', title: 'Focus: your own issues', product: 'beadspec' },
  { id: 'beadspec.board', title: 'Board: issues in columns', product: 'beadspec' },
  { id: 'beadspec.progress', title: 'Progress: how far is the work?', product: 'beadspec' },
  { id: 'beadspec.health', title: 'Health: checks and connection', product: 'beadspec' },
  { id: 'beadspec.activity', title: 'Activity: what happened lately', product: 'beadspec' },
  { id: 'beadspec.tracker', title: 'Issues in Linear, Jira, GitHub or GitLab', product: 'beadspec' },
  { id: 'beadspec.past-sessions', title: 'Past sessions: what agents said and tried', product: 'beadspec' },
  { id: 'beadspec.memory', title: 'Memory: notes that agents keep', product: 'beadspec' },
  { id: 'beadspec.costs', title: 'Cost analysis: spend and token efficiency', product: 'beadspec' },
  { id: 'beadspec.web-companion', title: 'Web View companion & headless --server mode', product: 'beadspec' },
  { id: 'beadspec.live', title: 'Live mode', product: 'beadspec' },
  { id: 'beadspec.notifications', title: 'Messages about finished work', product: 'beadspec' },
  { id: 'beadspec.coding-agents', title: 'Let a coding agent use BeadSpec+', product: 'beadspec' },
  { id: 'beadspec.agent-environments', title: 'Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev and Orca', product: 'beadspec' },
  { id: 'beadspec.modules', title: 'Show or hide parts and tabs', product: 'beadspec' },
  { id: 'beadspec.answer-decision', title: 'Answer a decision', product: 'beadspec' },
  { id: 'beadspec.find-ready', title: 'Find out what can start next', product: 'beadspec' },
  { id: 'beadspec.capture', title: 'Write down an issue quickly', product: 'beadspec' },
  { id: 'beadspec.palette', title: 'Jump to anything with the keyboard', product: 'beadspec' },
  { id: 'beadspec.setup', title: 'Go through the setup again', product: 'beadspec' },
  { id: 'beadspec.projects', title: 'Add a project, also in WSL or over SSH', product: 'beadspec' },
  { id: 'beadspec.tools', title: 'Install or update a tool', product: 'beadspec' },
  { id: 'beadspec.new-versions', title: 'Hear about new versions', product: 'beadspec' },
  { id: 'beadspec.privacy', title: 'Privacy: what BeadSpec+ sends', product: 'beadspec' },
  { id: 'beadspec.bd-missing', title: '“bd CLI not found”', product: 'beadspec' },
  { id: 'beadspec.connection', title: 'The project does not open', product: 'beadspec' },
  { id: 'beadspec.ssh', title: 'The SSH connection does not work', product: 'beadspec' },
  { id: 'beadspec.not-updating', title: 'Changes do not appear', product: 'beadspec' },
  { id: 'beadspec.install-denied', title: 'An installation fails with “permission denied”', product: 'beadspec' },

  // Beads
  { id: 'beads.what', title: 'What is Beads?', product: 'beads' },
  { id: 'beads.ready', title: 'What does “ready” mean?', product: 'beads' },
  { id: 'beads.blocked', title: 'What does “blocked” mean?', product: 'beads' },
  { id: 'beads.priority', title: 'Priorities P0 to P4', product: 'beads' },
  { id: 'beads.epic', title: 'What is an epic?', product: 'beads' },
  { id: 'beads.decision', title: 'Decisions that wait for a person', product: 'beads' },
  { id: 'beads.claim', title: 'Taking and closing work', product: 'beads' },
  { id: 'beads.formulas', title: 'Formulas: work from a template', product: 'beads' },
  { id: 'beads.start', title: 'Start a project with Beads', product: 'beads' },
  { id: 'beads.dolt-sync', title: 'What is Dolt and how does syncing work?', product: 'beads' },
  { id: 'beads.close-refused', title: 'An issue cannot be closed', product: 'beads' },
  { id: 'beads.old-database', title: 'The database is from an older version', product: 'beads' },

  // OpenSpec
  { id: 'openspec.what', title: 'What is OpenSpec?', product: 'openspec' },
  { id: 'openspec.change', title: 'What is a change?', product: 'openspec' },
  { id: 'openspec.requirement', title: 'Requirements and scenarios', product: 'openspec' },
  { id: 'openspec.spec', title: 'What is a spec?', product: 'openspec' },
  { id: 'openspec.review', title: 'Review the requirements of a change', product: 'openspec' },
  { id: 'openspec.store', title: 'What is a store?', product: 'openspec' },
  { id: 'openspec.validate', title: 'What does “valid” mean?', product: 'openspec' },
  { id: 'openspec.import', title: 'Turn a change into issues', product: 'openspec' },
  { id: 'openspec.differences', title: 'When tasks and issues differ', product: 'openspec' },
  { id: 'openspec.archive', title: 'Finish and archive a change', product: 'openspec' },
  { id: 'openspec.forgotten', title: 'Issues that look forgotten', product: 'openspec' },
  { id: 'openspec.actions', title: 'Presets and lifecycle actions', product: 'openspec' },
  { id: 'openspec.prune', title: 'Delete old archived changes', product: 'openspec' },
  { id: 'openspec.new', title: 'Start a new change', product: 'openspec' },
  { id: 'openspec.setup', title: 'Install and set up OpenSpec', product: 'openspec' },
  { id: 'openspec.documents', title: 'Write the documents of a change', product: 'openspec' },
  { id: 'openspec.workflow', title: 'Change the workflow or the project configuration', product: 'openspec' },
  { id: 'openspec.invalid', title: 'The check finds problems', product: 'openspec' },

  // Gas City
  { id: 'gas-city.what', title: 'What is Gas City?', product: 'gas-city' },
  { id: 'gas-city.agents', title: 'Agents and sessions', product: 'gas-city' },
  { id: 'gas-city.rigs', title: 'What is a rig?', product: 'gas-city' },
  { id: 'gas-city.convoys', title: 'What is a convoy?', product: 'gas-city' },
  { id: 'gas-city.formulas', title: 'How is a formula started?', product: 'gas-city' },
  { id: 'gas-city.waits', title: 'Why is a session waiting?', product: 'gas-city' },
  { id: 'gas-city.health', title: 'Check the city and its services', product: 'gas-city' },
  { id: 'gas-city.commands', title: 'Run any command of Gas City', product: 'gas-city' },
  { id: 'gas-city.contexts', title: 'Use a saved remote city', product: 'gas-city' },
  { id: 'gas-city.orders', title: 'What is an order?', product: 'gas-city' },
  { id: 'gas-city.packs', title: 'What is a pack?', product: 'gas-city' },
  { id: 'gas-city.settings', title: 'Settings of a city', product: 'gas-city' },
  { id: 'gas-city.mail', title: 'Mail from agents', product: 'gas-city' },
  { id: 'gas-city.chat', title: 'Chat with agents in Slack or Discord', product: 'gas-city' },
  { id: 'gas-city.cost', title: 'What agents cost, and what they may do', product: 'gas-city' },
  { id: 'gas-city.sandbox', title: 'Codex agents and the sandbox', product: 'gas-city' },
  { id: 'gas-city.closed', title: 'An agent closed an issue. Is it done?', product: 'gas-city' },
  { id: 'gas-city.start', title: 'Set up a first city', product: 'gas-city' },
  { id: 'gas-city.sling', title: 'Hand an issue to an agent', product: 'gas-city' },
  { id: 'gas-city.stop', title: 'Pause or stop the agents', product: 'gas-city' },
  { id: 'gas-city.service', title: 'The background service, and how to remove it', product: 'gas-city' },
  { id: 'gas-city.not-starting', title: 'An agent does not start on its task', product: 'gas-city' },
  { id: 'gas-city.city-gone', title: 'A city is off or missing from the list', product: 'gas-city' },
  { id: 'gas-city.dolt-identity', title: '“Startup is blocked by Dolt author identity”', product: 'gas-city' },

  // GitNexus (developer-only)
  { id: 'gitnexus.what', title: 'What is GitNexus?', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.index', title: 'What is the code index?', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.flows', title: 'What is a code flow?', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.impact', title: 'What does Impact tell me?', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.limits', title: 'When Impact shows no callers', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.licence', title: 'May I use GitNexus at work?', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.setup', title: 'Set up GitNexus for a project', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.check-impact', title: 'See what a change would affect', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.remove', title: 'Remove the index or GitNexus', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.stale', title: 'The index is out of date', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.unreadable', title: 'The index cannot be read', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.failed', title: 'Indexing fails or takes too long', product: 'gitnexus', developerOnly: true },
  { id: 'gitnexus.remote', title: 'GitNexus with WSL and SSH projects', product: 'gitnexus', developerOnly: true },
] as const

/** Every topic by name, so that a link in the code to a missing topic does not compile. */
export type TopicId = (typeof HELP_TOPICS_META)[number]['id']

const META_BY_ID: ReadonlyMap<string, TopicMeta> = new Map(
  HELP_TOPICS_META.map(entry => [entry.id, entry] as const),
)

/** Topic metadata without loading prose, or undefined when unavailable for this reader. */
export function findTopicMeta(id: string, audience: HelpAudience): TopicMeta | undefined {
  const entry = META_BY_ID.get(id)
  return entry && !(audience === 'manager' && entry.developerOnly) ? entry : undefined
}
