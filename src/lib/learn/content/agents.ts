import type { Introduction } from '../types'

const OVERLAPS = 'harbor-9k2.2'
const SEARCH = 'harbor-9k2.3'

// Checked against Settings > Coding agents, and the skill that BeadSpec+ gives to agents.
export const agents: Introduction = {
  id: 'agents',
  tool: 'agents',
  title: 'Coding agents: give them work and check it',
  about: {
    manager: 'See what an agent needs from you, what “done” means, and how to report that something is still wrong.',
    developer: 'Write an issue an agent can work with, connect the agent to BeadSpec+, and check the work that it reports as done.',
  },
  sample: 'No agent is running, and nothing costs money.',
  steps: [
    {
      id: 'task',
      title: 'An agent works from the text of the issue',
      text: 'A **coding agent**, such as Claude Code or Codex, is a program in which an AI model writes software. You give it an issue. This one has a title and no description, so the agent has to guess what you want.',
      task: 'In the list, open **Reject overlapping reservations at write time**.',
      done: 'This issue says what is wrong, how to repair it, and how to see that it works. An agent needs this information, as a new colleague would. Add it before you hand over an issue.',
      place: { state: { view: 'all' }, issue: { id: SEARCH }, mark: { tour: 'issue-row', item: OVERLAPS } },
      goal: { type: 'open', issue: OVERLAPS },
      topic: 'beadspec.coding-agents',
    },
    {
      id: 'connect',
      title: 'Connect the agent once',
      text: {
        manager: 'An agent has no access to your issues and plans until it is connected. Here BeadSpec+ gives it two things: instructions on how to work with them, called a **skill**, and the tools to read and change them. A developer does this once for each agent.',
        developer: 'An agent has no access to BeadSpec+ until it is connected. It gets two things here: a **skill**, a text that says how to work with issues and changes, and the tools of BeadSpec+’s **MCP server**. MCP is a common way for agents to use other programs.',
      },
      task: 'Select **Install** next to **Claude Code**.',
      done: {
        manager: 'BeadSpec+ first shows every change it would make. It makes them only after a second **Install**. The instructions tell the agent to leave decisions to people, but they cannot force it.',
        developer: 'You see each file and command first. BeadSpec+ writes only after a second **Install**. The skill tells the agent to leave decisions to you, but it cannot force it.',
      },
      place: { state: { view: 'all' }, settings: 'agents', mark: { tour: 'agent-row', item: 'claude_code' } },
      goal: { type: 'visible', mark: { tour: 'agent-plan', item: 'claude_code' } },
      topic: 'beadspec.coding-agents',
    },
    {
      id: 'done',
      title: '“Done” means reported as finished',
      text: 'In this step an agent has closed this issue. Then Priya tried it: one boat leaves at 12:00, the next arrives at 12:00, and Harbor refuses the second one. The work is therefore not finished, although the issue is closed.',
      task: 'In the line under the title, select **closed**, and then **open**.',
      done: 'The issue is **open** again, which shows that work is left. Agree in your team who checks the work of agents before an issue is closed.',
      place: { state: { view: 'all' }, issue: { id: OVERLAPS }, mark: { tour: 'issue-facts' } },
      goal: { type: 'issue', id: OVERLAPS, status: 'open' },
      changes: [{ issue: OVERLAPS, status: 'closed' }],
      commands: [{ command: 'bd reopen harbor-9k2.2', does: 'Opens it again.', changes: 'Sets it to open.' }],
      topic: 'beads.claim',
    },
    {
      id: 'memory',
      title: 'Sessions do not share a memory',
      text: 'What you told an agent in an earlier session is usually not available in the next one, but the issue can be read again. Write down in the issue what is still wrong, and do not rely on the chat alone.',
      task: 'Write a comment that says what is still wrong, and select **Send**.',
      done: 'An agent or a colleague who takes this issue now finds your comment. Say what happened, what should happen, and how to try it.',
      place: { state: { view: 'all' }, issue: { id: OVERLAPS }, mark: { tour: 'issue-comments' } },
      goal: { type: 'comment', id: OVERLAPS },
      changes: [{ issue: OVERLAPS, status: 'open' }],
      commands: [{ command: 'bd comments add harbor-9k2.2 "12:00 to 12:00 is refused"', does: 'Adds a comment.', changes: 'Adds it to the issue.' }],
      topic: 'beads.claim',
    },
    {
      id: 'check',
      title: 'Now without help',
      text: 'You tell an agent: “Tell me what can start now.” It looks at the same list as you.',
      task: 'Find the list of what can start now, and open the first issue in it that is not assigned.',
      done: 'It is **Tide table import drops the last row of each file**. If something else should come first, change the priority of the issues. This applies to people and to agents.',
      place: { state: { view: 'all' }, mark: { tour: 'view', item: 'ready' } },
      goal: { type: 'open', issue: 'harbor-4fd', view: 'ready' },
      commands: [{ command: 'bd ready', does: 'Prints the same list.', changes: null }],
      topic: 'beads.ready',
    },
  ],
}
