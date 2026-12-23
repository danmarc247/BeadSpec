// Own words, checked against `gc` 1.5.3. Gas City is under the MIT licence; nothing is copied from it.
import { GLOSSARY } from '../../../components/gas-city/about/glossary'
import type { HelpTerm, ProductHelp } from '../types'

const DOCS = 'https://docs.gascity.com'

/** Explained by Beads already. */
const ELSEWHERE: readonly string[] = ['bead', 'claim']

export const GAS_CITY_HELP = {
  id: 'gas-city',
  name: 'Gas City',
  summary: {
    manager: 'Optional. Runs AI workers and hands them issues from the work list.',
    developer: 'Optional. Starts coding agents, hands them issues and restarts them when they fail. Its command is `gc`.',
  },
  module: 'gascity',
  checked: { version: '1.5.3', date: '2026-12-23' },
  licence: 'MIT',
  source: { label: 'Gas City documentation', url: `${DOCS}/` },
  topics: [
    {
      id: 'gas-city.what',
      kind: 'explain',
      title: 'What is Gas City?',
      text: {
        manager: `Gas City runs a crew of AI workers, called agents. They take issues from the same work list as everybody else and work on them. You see who is busy, what is finished and where an agent waits for you.

It is optional. The tool itself is free, but the AI models that the agents use are not.`,
        developer: `Gas City is a separate, free program that starts coding agents, hands them work from Beads and restarts them when they fail. A **city** is a folder that describes the agents. A project you add to it is a **rig**.

It needs Beads, and knows nothing about OpenSpec. The models that the agents use cost money. The tool does not.`,
      },
      keywords: ['gc', 'agents', 'ai', 'orchestration', 'city', 'crew'],
      related: ['gas-city.agents', 'gas-city.cost', 'gas-city.closed', 'gas-city.start'],
      source: { label: 'How Gas City works', url: `${DOCS}/getting-started/how-gas-city-works` },
    },
    {
      id: 'gas-city.agents',
      kind: 'explain',
      title: 'Agents and sessions',
      text: {
        manager: `An agent is an AI worker with a name and instructions. A session is that worker at work. Sessions come and go; the issue stays in the list. If a session breaks off, another one can take over.

An idle agent is not a problem. It has nothing to do.`,
        developer: `An agent is a description: a name, instructions and the coding tool it uses. A session is that agent running in its own terminal. A pool is an agent that may have several sessions.

If a session dies, its issue stays open and another session can take it.`,
      },
      keywords: ['worker', 'idle', 'pool', 'terminal', 'tmux', 'provider', 'claude', 'codex'],
      related: ['gas-city.sling', 'gas-city.cost', 'gas-city.mail'],
      commands: [
        { command: 'gc session list', does: 'Lists the sessions.', changes: null },
        { command: 'gc session peek <id>', does: 'Shows what a session printed last.', changes: null },
      ],
      source: { label: 'Agents', url: `${DOCS}/tutorials/02-agents` },
    },
    {
      id: 'gas-city.rigs',
      kind: 'explain',
      title: 'What is a rig?',
      text: {
        manager: 'A rig is a project that the crew works on. One city can look after several. Every rig keeps its own work list, so you can open it in BeadSpec like any other project.',
        developer: `A rig is a project folder that was added to a city. It keeps its own Beads database.

Adding one changes the project: it sets up Beads if needed, edits \`.gitignore\` and may make a commit. Removing the rig leaves those files.`,
      },
      keywords: ['project', 'repository', 'hq'],
      related: ['gas-city.what', 'beadspec.projects'],
      commands: [
        { command: 'gc rig list', does: 'Lists the projects of the city.', changes: null },
        { command: 'gc rig add <folder>', does: 'Adds a project.', changes: 'Sets up Beads in it and edits `.gitignore`.' },
        { command: 'gc rig remove <name>', does: 'Takes a project out.', changes: 'Files in the project stay.' },
      ],
      source: { label: 'Cities and rigs', url: `${DOCS}/tutorials/01-cities-and-rigs` },
    },
    {
      id: 'gas-city.convoys',
      kind: 'explain',
      title: 'What is a convoy?',
      text: {
        manager: 'A convoy is a group of issues that is followed together, such as “1 of 3 done”. Gas City makes one whenever work is handed to an agent. It usually closes when all its issues are closed.',
        developer: 'A convoy is a group of issues whose progress is followed together. `gc sling` makes one for you. It usually closes when all its issues are closed.',
      },
      keywords: ['batch', 'group', 'progress'],
      related: ['gas-city.sling', 'gas-city.closed'],
      commands: [
        { command: 'gc convoy list', does: 'Lists the convoys.', changes: null },
        { command: 'gc convoy status <id>', does: 'Shows the issues in one.', changes: null },
      ],
    },
    {
      id: 'gas-city.orders',
      kind: 'explain',
      title: 'What is an order?',
      text: {
        manager: 'An order starts work without a person: every few minutes, at a set time or when something happens. That is useful for routine checks. It also means that agents can work, and cost money, while nobody is looking.',
        developer: 'An order is a rule that starts work on a schedule or after an event. It either runs a formula, which agents carry out, or a plain script. An order with a formula can spend tokens while nobody is looking.',
      },
      keywords: ['schedule', 'cron', 'automation', 'trigger', 'timer', 'event'],
      related: ['gas-city.cost', 'beads.formulas'],
      commands: [
        { command: 'gc order list', does: 'Lists the orders.', changes: null },
        { command: 'gc order check', does: 'Shows which ones are due.', changes: null },
      ],
      source: { label: 'Orders', url: `${DOCS}/tutorials/07-orders` },
    },
    {
      id: 'gas-city.mail',
      kind: 'explain',
      title: 'Mail from agents',
      text: {
        manager: 'Agents and people write to each other inside Gas City. It is not email. Mail to “human” is for you. An agent that asked you something usually cannot go on until you answer, so look here when the crew seems quiet.',
        developer: 'Mail is a message inside Gas City. Your address is `human`. An agent that waits for an answer makes no progress, so unread mail is worth a look. BeadSpec shows mail; to send some, use the command.',
      },
      keywords: ['message', 'inbox', 'human', 'question', 'waiting', 'quiet'],
      related: ['beads.decision', 'gas-city.agents'],
      commands: [
        { command: 'gc mail inbox', does: 'Lists your unread mail.', changes: null },
        { command: 'gc mail send <agent> "<text>"', does: 'Writes to an agent.', changes: 'Sends a message.' },
      ],
      source: { label: 'Communication', url: `${DOCS}/tutorials/04-communication` },
    },
    {
      id: 'gas-city.cost',
      kind: 'explain',
      title: 'What agents cost, and what they may do',
      text: {
        manager: `Your own accounts with the AI companies pay for the agents. The amount that BeadSpec shows is an estimate, not a bill: calls without a known price are left out.

Ask the person who set up the city for two things: a spending limit with the AI company, and a decision on what agents may do without asking.`,
        developer: `Your own model accounts pay. The figure in Gas City is an estimate from list prices and leaves out calls without a known price. Set a limit with your model provider before the first run. \`max_active_sessions\` limits sessions, not money.

The built-in Claude setting is \`permission_mode = "unrestricted"\`: the agent runs commands without asking. Git can bring back your project, but not the rest of your computer.`,
      },
      keywords: ['money', 'price', 'budget', 'tokens', 'permissions', 'safety', 'limit', 'bill'],
      related: ['gas-city.orders', 'gas-city.stop'],
      commands: [{ command: 'gc costs', does: 'Shows the estimate per run.', changes: null }],
      source: { label: 'Trust boundaries', url: `${DOCS}/reference/trust-boundaries` },
    },
    {
      id: 'gas-city.closed',
      kind: 'explain',
      title: 'An agent closed an issue. Is it done?',
      text: {
        manager: 'Not necessarily. Closed means that the agent says it is finished. Unless your team set up a review step, nobody else has looked. Ask who checks the work of agents before you report it as done.',
        developer: 'It means that the agent says it is finished. In the simplest workflow the same agent reads the task, does it and closes the issue. Read the diff and run the tests, as for a colleague. A formula can contain a review step, but someone has to choose that.',
      },
      keywords: ['review', 'approved', 'quality', 'finished', 'done'],
      related: ['beads.claim', 'gas-city.convoys'],
    },
    {
      id: 'gas-city.start',
      kind: 'task',
      title: 'Set up a first city',
      text: {
        manager: 'Setting up a city is a job for a developer, because agents get access to the code. The Gas City view shows the steps. Agree on a budget first.',
        developer: `1. Install \`gc\` in Settings > Tools & Updates.
2. Run \`gc init\` with a new folder. The city lives there, not in your project.
3. Add your project as a rig.
4. Start with one agent, one small issue and a dry run.

A new city can take a few minutes until everything answers.`,
      },
      keywords: ['install', 'init', 'begin', 'setup', 'new city'],
      related: ['gas-city.cost', 'gas-city.sling', 'gas-city.rigs'],
      commands: [
        { command: 'gc init <folder>', does: 'Makes a city.', changes: 'Creates the folder and starts the city.' },
        { command: 'gc status', does: 'Shows how the city is.', changes: null },
      ],
      source: { label: 'Quick start', url: `${DOCS}/getting-started/quickstart` },
    },
    {
      id: 'gas-city.sling',
      kind: 'task',
      title: 'Hand an issue to an agent',
      text: {
        manager: 'Gas City calls this “sling”. BeadSpec shows the result, but the hand-over itself is a command that a developer runs. Choose issues that are ready and clearly described: an agent does what the text says.',
        developer: 'Look at the dry run first. Then run the same command without `--dry-run`. The agent gets the issue, and a convoy appears that follows it. Write down what “done” means in the issue: the agent has only that text.',
      },
      keywords: ['assign', 'dispatch', 'delegate', 'give work'],
      related: ['gas-city.convoys', 'gas-city.closed', 'beads.ready'],
      commands: [
        { command: 'gc sling <agent> <id> --dry-run', does: 'Shows what would happen.', changes: null },
        { command: 'gc sling <agent> <id>', does: 'Hands it over.', changes: 'Routes the issue and makes a convoy.' },
      ],
    },
    {
      id: 'gas-city.stop',
      kind: 'task',
      title: 'Pause or stop the agents',
      text: {
        manager: 'A developer can pause a city or stop it. Pausing prevents new work, stopping also ends what is running. The issues stay in the list, so nothing you planned is lost.',
        developer: '`gc suspend` pauses a city: no new sessions until you resume it. `gc stop` ends the sessions and also unregisters the city, so it disappears from the list until you start it again. Beads and its data stay.',
      },
      keywords: ['halt', 'emergency', 'kill', 'suspend', 'resume', 'off'],
      related: ['gas-city.cost', 'gas-city.city-gone'],
      commands: [
        { command: 'gc suspend', does: 'Pauses the city.', changes: 'No new sessions.' },
        { command: 'gc resume', does: 'Ends the pause.', changes: 'Agents may start again.' },
        { command: 'gc stop', does: 'Ends all sessions.', changes: 'Also unregisters the city.' },
        { command: 'gc start', does: 'Starts it again.', changes: 'Registers the city and starts agents.' },
      ],
    },
    {
      id: 'gas-city.city-gone',
      kind: 'error',
      title: 'A city is off or missing from the list',
      text: {
        manager: 'A city that was stopped disappears from the list until somebody starts it. Its work list is still there. Ask the developer who runs the city to start it.',
        developer: `Check these in order:

1. **It was stopped.** \`gc stop\` unregisters a city. Run \`gc start\` in its folder.
2. **The supervisor is not running.** That is the one background program for all cities. \`gc supervisor status\` tells you, and \`gc start\` starts it.
3. **It is still starting.** A new city can need a few minutes.

If it stays that way, run the doctor. It takes about 20 seconds.`,
      },
      keywords: ['offline', 'not running', 'supervisor', 'no city', 'stopped', 'unreachable'],
      related: ['gas-city.stop', 'gas-city.dolt-identity'],
      commands: [
        { command: 'gc cities', does: 'Lists the registered cities.', changes: null },
        { command: 'gc supervisor status', does: 'Says whether it runs.', changes: null },
        { command: 'gc doctor', does: 'Looks for problems.', changes: null },
      ],
      source: { label: 'Troubleshooting', url: `${DOCS}/getting-started/troubleshooting` },
    },
    {
      id: 'gas-city.dolt-identity',
      kind: 'error',
      title: '“Startup is blocked by Dolt author identity”',
      text: {
        manager: 'The database that Gas City uses does not know who it works for. A developer can fix that in a minute.',
        developer: 'Dolt, the database behind Beads, needs an author name and email of its own. Set `user.name` and `user.email` with `dolt config --global --add`, then start the city again. The official page has a command that copies them from Git.',
      },
      keywords: ['startup is blocked by dolt author identity', 'user.name', 'user.email'],
      related: ['gas-city.city-gone'],
      source: { label: 'Troubleshooting', url: `${DOCS}/getting-started/troubleshooting` },
    },
  ],
  terms: GLOSSARY.filter(term => !ELSEWHERE.includes(term.id)) as readonly HelpTerm[],
} as const satisfies ProductHelp
