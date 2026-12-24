export interface GlossaryTerm {
  id: string
  term: string
  /** Other words people look for. */
  also?: string[]
  meaning: string
}

export const GLOSSARY = [
  { id: 'gas-city', term: 'Gas City', also: ['gc'], meaning: 'A free tool that runs teams of coding agents. It starts them, hands out work and restarts them when they fail.' },
  { id: 'city', term: 'City', also: ['workspace'], meaning: 'A folder with the setup for one team of agents and the projects they work on.' },
  { id: 'rig', term: 'Rig', also: ['project', 'repo'], meaning: 'A project folder that was added to a city. It keeps its own beads, so BeadSpec+ can open it like any other project.' },
  { id: 'hq', term: 'HQ', also: ['headquarters'], meaning: 'The city’s own place for work and messages that belong to no single rig.' },
  { id: 'agent', term: 'Agent', also: ['worker'], meaning: 'A worker you set up: a name, instructions and the coding tool it uses. It is a description, not a running program.' },
  { id: 'session', term: 'Session', also: ['tmux', 'terminal'], meaning: 'One running copy of an agent, in its own terminal. The work stays in beads when a session ends.' },
  { id: 'pool', term: 'Pool', also: ['scale', 'queue'], meaning: 'An agent that may run several sessions at once. They share one queue, and Gas City starts more when there is more work.' },
  { id: 'provider', term: 'Provider', also: ['Claude Code', 'Codex', 'Gemini', 'model'], meaning: 'The coding tool behind an agent, such as Claude Code, Codex or Gemini.' },
  { id: 'bead', term: 'Bead', also: ['issue', 'task', 'ticket'], meaning: 'One piece of work in Beads, the same thing BeadSpec+ shows in its lists. Gas City also stores mail, convoys and sessions as beads.' },
  { id: 'claim', term: 'Claim', also: ['assignee', 'in progress'], meaning: 'An agent takes a bead, so that no other agent works on it.' },
  { id: 'convoy', term: 'Convoy', also: ['batch', 'group'], meaning: 'A group of beads followed together, such as “1 of 3 done”. It usually closes when all its beads are closed.' },
  { id: 'sling', term: 'Sling', also: ['assign', 'dispatch'], meaning: 'To hand a bead to an agent or a pool. This also creates a convoy to follow it.' },
  { id: 'formula', term: 'Formula', also: ['recipe', 'workflow', 'template'], meaning: 'A recipe with steps that you can use again and again.' },
  { id: 'run', term: 'Run', also: ['molecule', 'wisp'], meaning: 'A formula that is being carried out. Gas City’s own texts also say molecule or wisp.' },
  { id: 'order', term: 'Order', also: ['schedule', 'cron', 'trigger', 'automation'], meaning: 'Work that Gas City starts automatically: every few minutes, at a set time, or when something happens.' },
  { id: 'mail', term: 'Mail', also: ['message', 'inbox', 'human'], meaning: 'Messages between agents and people. Mail to “human” is for you.' },
  { id: 'supervisor', term: 'Supervisor', also: ['daemon', 'background', 'controller'], meaning: 'The one background program on a computer that looks after all its cities. It must run for agents to work.' },
  { id: 'pack', term: 'Pack', also: ['bundle', 'plugin'], meaning: 'A ready-made set of agents, formulas, orders and commands that you can add to a city.' },
] as const satisfies readonly GlossaryTerm[]

export type TermId = (typeof GLOSSARY)[number]['id']

export function findTerm(id: TermId): GlossaryTerm {
  return GLOSSARY.find(term => term.id === id)!
}

/** Every word must appear. Matches in the name come before matches in the text. */
export function searchGlossary(query: string): GlossaryTerm[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const terms: readonly GlossaryTerm[] = GLOSSARY
  const names = (term: GlossaryTerm) => [term.term, ...(term.also ?? [])].join(' ').toLowerCase()
  const matches = terms.filter(term => words.every(word => `${names(term)} ${term.meaning.toLowerCase()}`.includes(word)))
  const inName = (term: GlossaryTerm) => words.every(word => names(term).includes(word))
  return [...matches.filter(inName), ...matches.filter(term => !inName(term))]
}
