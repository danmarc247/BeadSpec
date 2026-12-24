// Own words, checked against `gc` 1.5.3. Gas City is under the MIT licence; nothing is copied from it.
import { GLOSSARY } from '../../../components/gas-city/about/glossary'
import { guideLink } from '../../guideLink'
import { aboutTool, toolFacts } from '../../toolFacts'
import type { HelpTerm, ProductHelp } from '../types'

const DOCS = 'https://docs.gascity.com'

/** Explained by Beads already. */
const ELSEWHERE: readonly string[] = ['bead', 'claim']

export const GAS_CITY_HELP = {
  id: 'gas-city',
  name: 'Gas City',
  summary: toolFacts('gas-city').summary,
  module: 'gascity',
  checked: { version: '1.5.3', date: '2026-12-23' },
  licence: 'MIT',
  source: { label: 'Gas City documentation', url: `${DOCS}/` },
  topics: [
    {
      id: 'gas-city.what',
      kind: 'explain',
      title: 'What is Gas City?',
      text: aboutTool('gas-city'),
      keywords: ['gc', 'agents', 'ai', 'orchestration', 'city', 'crew'],
      related: ['gas-city.agents', 'gas-city.cost', 'gas-city.closed', 'gas-city.start'],
      source: { label: 'How Gas City works', url: `${DOCS}/getting-started/how-gas-city-works` },
    },
    {
      id: 'gas-city.agents',
      kind: 'explain',
      title: 'Agents and sessions',
      text: {
        manager: `An agent is an AI worker with a name and instructions. A session is one run of that worker. When a session ends, the issue stays in the list. If a session breaks off, another one can take over.

An idle agent has nothing to do at the moment. This is normal.

In Agents, you can start a session yourself. It uses your account at the model provider and can cost money.`,
        developer: `An agent is a description: a name, instructions and the coding tool it uses. A session is that agent running in its own terminal. A pool is an agent that may have several sessions.

If a session dies, its issue stays open and another session can take it.

Start a session in Agents, from an agent or from a provider alone. In a session, Open its terminal attaches your terminal, and Start over in the menu gives it an empty conversation. An agent that you create paused takes no work until you resume it, so you can read its finished instructions first.`,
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
        manager: 'A rig is a project that the crew works on. One city can look after several. Every rig keeps its own work list, so you can open it in BeadSpec+ like any other project.',
        developer: `A rig is a project folder that was added to a city. It keeps its own Beads database.

Adding one changes the project: it sets up Beads if needed, edits \`.gitignore\` and may make a commit. Removing the rig leaves those files.

Change this rig sets another main branch, prefix, folder or database, and can restart all its agents.`,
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
        manager: 'A convoy is a group of issues that is followed together, such as “1 of 3 done”. Gas City makes one whenever work is handed to an agent. It usually closes when all its issues are closed. Create convoy makes one without starting an agent.',
        developer: 'A convoy is a group of issues whose progress is followed together. `gc sling` makes one for you. It usually closes when all its issues are closed. Create convoy makes one without starting an agent.',
      },
      keywords: ['batch', 'group', 'progress'],
      related: ['gas-city.sling', 'gas-city.closed'],
      commands: [
        { command: 'gc convoy list', does: 'Lists the convoys.', changes: null },
        { command: 'gc convoy status <id>', does: 'Shows the issues in one.', changes: null },
      ],
    },
    {
      id: 'gas-city.formulas',
      kind: 'task',
      title: 'How is a formula started?',
      text: 'A formula is a set of steps an agent follows. In the issue menu, choose Send to Gas City, select an agent and choose the formula. To start one without an issue, choose Preview and start in Formulas: the steps are shown before an agent gets them. Agents that work can cost money.',
      related: ['gas-city.sling', 'gas-city.cost'],
    },
    {
      id: 'gas-city.waits',
      kind: 'explain',
      title: 'Why is a session waiting?',
      text: 'A session can wait for another issue or a reminder. Session waits shows what it waits for. Continue now ends the wait early, Cancel wait removes it. A loop repeats a formula until a check passes. If the check needs your approval, you can accept the result or request another iteration. An ended loop shows why it ended and can be retried.',
      related: ['gas-city.formulas'],
    },
    {
      id: 'gas-city.health',
      kind: 'task',
      title: 'Check the city and its services',
      text: 'Start with City health, then check Readiness for individual problems. Providers shows which coding tools are installed and signed in. Sign in opens the sign-in of a tool in your terminal, and Change defaults sets the model and the permission mode for new sessions. Services shows background processes with their address, and lets you check or restart one. Doctor also works while a city is off. It lists each problem with its advice and can repair some of them, after a question. Trace shows what the city decided about its agents and why, and can record more about one agent for a set time.',
      keywords: ['doctor', 'repair', 'trace', 'log', 'storage', 'diagnose', 'service'],
      related: ['gas-city.agents', 'gas-city.sandbox'],
    },
    {
      id: 'gas-city.commands',
      kind: 'task',
      title: 'Run any command of Gas City',
      text: 'All commands lists everything that gc can do, with a form for each command. Search for a word, choose a command and fill in what it needs. A command that only reads runs at once. For every other one you first see the exact command and what it can change. Commands that ask questions open in your terminal, and any other command can be opened there too. Packs can add commands of their own, such as gc dolt sync. They are read from your city.',
      keywords: ['terminal', 'cli', 'flag', 'option', 'command line'],
      related: ['gas-city.health', 'gas-city.contexts'],
    },
    {
      id: 'gas-city.contexts',
      kind: 'explain',
      title: 'Use a saved remote city',
      text: 'A context points to a city on another computer. Under Remote cities you can add a context, make it the default for folders without a city, and remove it. Choose the kind of sign-in first, and never write a token into a command. Check status contacts the city. If the city needs a credential command, the program is shown and must be confirmed each time. Leave the certificate check on, except for tests in a network you control.',
      keywords: ['context', 'certificate', 'tls', 'credential', 'remote'],
      related: ['gas-city.what'],
    },
    {
      id: 'gas-city.orders',
      kind: 'explain',
      title: 'What is an order?',
      text: {
        manager: 'An order starts work without a person: every few minutes, at a set time or when something happens. That is useful for routine checks. It also means that agents can work, and cost money, while they are not watched.',
        developer: 'An order is a rule that starts work on a schedule or after an event. It either runs a formula, which agents carry out, or a plain script. An order with a formula can spend tokens while they are not watched. Run now asks for the arguments that the order declares.',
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
      id: 'gas-city.packs',
      kind: 'explain',
      title: 'What is a pack?',
      text: {
        manager: 'A pack is a ready-made addition to a city, for example a team of agents with a fixed way of working, or a connection to Slack. The Packs tab lists what there is, what each one adds and whether it starts something automatically. Agents of a pack use the same paid account as the others.',
        developer: 'A pack is a folder with a pack.toml: agents, formulas, orders, commands, skills and background services. The city imports it from a Git repository at a fixed commit. Its scripts run with your rights, without a sandbox. The Packs tab reads the files at that commit and lists every command that can run, before you add it. Changes are tried in a copy of the city first and can be undone. For the GitHub pack, its page also has the steps after that: services, GitHub App and repositories. Packs from your own registries, from any repository address and from a folder can be added too. For a private repository, add an access entry first.',
      },
      keywords: ['pack', 'plugin', 'extension', 'registry', 'import', 'add', 'install', 'slack', 'discord', 'github', 'private', 'token', 'publish'],
      related: ['gas-city.orders', 'gas-city.agents', 'gas-city.sandbox', 'gas-city.cost'],
      commands: [
        { command: 'gc import status', does: 'Lists the packs of a city and their versions.', changes: null },
        { command: 'gc import check', does: 'Checks whether their files are complete and unchanged.', changes: null },
      ],
      source: { label: 'Registry of packs', url: 'https://registry.gascity.com' },
    },
    {
      id: 'gas-city.settings',
      kind: 'explain',
      title: 'Settings of a city',
      text: {
        manager: 'The Settings tab shows where the agents of a city run, where its data is kept and which file or pack each value comes from. A change is a job for a developer. BeadSpec+ tries it in a copy, shows the difference and can undo it.',
        developer: 'The Settings tab shows and changes the values in city.toml and pack.toml: the runtime of the sessions, the event log, the storage and the patches. Gas City checks a change in a copy before it is saved. A change of the storage moves no data. With a separate store, the city starts again only after gc storage migrate.',
      },
      keywords: ['settings', 'configuration', 'city.toml', 'runtime', 'tmux', 'kubernetes', 'storage', 'events', 'patch', 'origin', 'provenance'],
      related: ['gas-city.packs', 'gas-city.agents'],
      commands: [
        { command: 'gc config show --validate', does: 'Checks the settings of a city.', changes: null },
        { command: 'gc config explain', does: 'Shows each value of the agents and its origin.', changes: null },
        { command: 'gc storage status', does: 'Shows where the data of a city is kept.', changes: null },
      ],
      source: { label: 'Settings of a city', url: `${DOCS}/reference/config` },
    },
    {
      id: 'gas-city.mail',
      kind: 'explain',
      title: 'Mail from agents',
      text: {
        manager: 'Agents and people write to each other inside Gas City. This is separate from email. Mail to “human” is for you. An agent that asked you something usually cannot go on until you answer, so check the mail when no work is being finished.',
        developer: 'Mail is a message inside Gas City. Your address is `human`. An agent that waits for an answer makes no progress, so check for unread mail. BeadSpec+ shows mail; to send some, use the command.',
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
      id: 'gas-city.chat',
      kind: 'task',
      title: 'Chat with agents in Slack or Discord',
      text: {
        manager: `People can write to the agents of a city from Slack or Discord, and agents can answer there. This helps when others need answers and do not use BeadSpec+. If you work alone at this computer, you do not need it.

Switch it on in Settings > Your view, under Gas City. The city then has a tab Chat with a setup in steps. A developer should do the part with the tokens.

Everyone in a connected channel can give work to its agent. Start with a private channel.`,
        developer: `Switch it on in Settings > Your view, under Gas City. The tab Chat then sets up the pack Slack Channel. It uses Socket Mode, so the computer needs no public address. For Discord it adds the pack \`discord\`, which has no licence, and saves one or more bots, their limits and the connected channels. Its bot tokens are in \`.gc/services/discord/secrets\` of the city.

**External conversations** lists the conversations that other adapters have registered, with their messages, participants and routes.

The tokens of Slack are in \`~/.gc/secrets.env\`. The background service of Gas City gets them, too. Agents run as the same user and can read both.

Only a \`[[named_session]]\` can receive messages. A mention goes to the default agent, and a connected channel has its own.

If the city is started from a terminal, the service can lose the tokens. The tab then offers to set it up again.`,
      },
      keywords: ['slack', 'discord', 'message', 'bot', 'channel', 'token', 'mention', 'socket mode', 'phone'],
      related: ['gas-city.mail', 'gas-city.agents', 'gas-city.cost'],
      source: { label: 'Chat from Slack and Discord', url: guideLink('features/gas-city-chat') },
    },
    {
      id: 'gas-city.cost',
      kind: 'explain',
      title: 'What agents cost, and what they may do',
      text: {
        manager: `Your own accounts with the AI companies pay for the agents. The amount that BeadSpec+ shows is an estimate, not a bill: calls without a known price are left out.

Ask the person who set up the city for two things: a spending limit with the AI company, and a decision on what agents may do. Without that decision they run commands on that computer without asking.`,
        developer: `Your own model accounts pay. The figure in Gas City is an estimate from list prices and leaves out calls without a known price. Set a limit with your model provider before the first run. \`max_active_sessions\` limits sessions, not money.

The built-in setting for Claude and Codex is \`permission_mode = "unrestricted"\`: the agent runs commands without asking, and Codex also without its sandbox. Git can bring back your project, but not the rest of your computer.`,
      },
      keywords: ['money', 'price', 'budget', 'tokens', 'permissions', 'safety', 'limit', 'bill'],
      related: ['gas-city.sandbox', 'gas-city.orders', 'gas-city.stop'],
      commands: [{ command: 'gc costs', does: 'Shows the estimate per run.', changes: null }],
      source: { label: 'Trust boundaries', url: `${DOCS}/reference/trust-boundaries` },
    },
    {
      id: 'gas-city.sandbox',
      kind: 'explain',
      title: 'Codex agents and the sandbox',
      text: {
        manager: `A sandbox limits what an agent can change on the computer. Gas City starts Codex without one, unless it is set up differently.

With the sandbox, agents may be unable to read their tasks or save their work. A developer can allow only that. Ask which of the two your city uses.`,
        developer: `Gas City starts Codex without a sandbox. \`permission_mode = "auto-edit"\` under \`[providers.codex.option_defaults]\` in \`city.toml\` keeps it on. In our run, workers then could not open the Beads database or commit.

Four rules in \`~/.codex/rules/default.rules\` changed that, one for each of gc, bd, \`git add\` and \`git commit\`, such as \`prefix_rule(pattern=["gc"], decision="allow")\`.

These commands then run outside the sandbox. gc and bd can start other programs, and a commit runs the Git hooks of the project. The sandbox therefore no longer protects against a harmful agent. A rule only helps if every part of a chained command has one.

Seen with Codex 0.180 on Linux.`,
      },
      keywords: ['codex', 'sandbox', 'rules', 'permission', 'safety', 'read-only', 'index.lock', 'unrestricted'],
      related: ['gas-city.cost', 'gas-city.not-starting'],
      source: { label: 'Trust boundaries', url: `${DOCS}/reference/trust-boundaries` },
    },
    {
      id: 'gas-city.closed',
      kind: 'explain',
      title: 'An agent closed an issue. Is it done?',
      text: {
        manager: 'Not necessarily. “Closed” means that the agent reported the work as finished. Unless your team set up a review step, it has not been checked. Ask who checks the work of agents before you report it as done.',
        developer: 'Not necessarily. “Closed” means that the agent reported the work as finished. In the simplest workflow the same agent reads the task, does it and closes the issue. Read the diff and run the tests, as for a colleague. A formula can contain a review step, but you have to choose such a formula.',
      },
      keywords: ['review', 'approved', 'quality', 'finished', 'done'],
      related: ['beads.claim', 'gas-city.convoys'],
    },
    {
      id: 'gas-city.start',
      kind: 'task',
      title: 'Set up a first city',
      text: {
        manager: 'Setting up a city is a job for a developer, because agents get access to the code. The Gas City view shows the steps. Agree on a budget first, and tell people that a background service stays on that computer.',
        developer: `1. Install \`gc\` in Settings > Tools & Updates.
2. Choose **Create a city** in the Gas City view. It asks for a new folder, a template and the coding tool. The city lives in that folder, not in your project.
3. Add your project in the tab Rigs of the city.
4. Set a model that your account can use. An agent with another one starts, but does nothing.
5. Start with one agent, one small issue and a dry run.

Starting a city also installs a background service that starts with your computer. **Add an existing city** is for the folder of a city that is not on the list. A new city can take a few minutes until everything answers.`,
      },
      keywords: ['install', 'init', 'begin', 'setup', 'new city'],
      related: ['gas-city.service', 'gas-city.cost', 'gas-city.sandbox', 'gas-city.sling', 'gas-city.rigs'],
      commands: [
        { command: 'gc init <folder>', does: 'Makes a city.', changes: 'Creates the folder, installs the background service and starts the city.' },
        { command: 'gc status', does: 'Shows how the city is.', changes: null },
      ],
      source: { label: 'Quick start', url: `${DOCS}/getting-started/quickstart` },
    },
    {
      id: 'gas-city.sling',
      kind: 'task',
      title: 'Hand an issue to an agent',
      text: {
        manager: 'Gas City calls this “sling”. BeadSpec+ shows the result, but the hand-over itself is a command that a developer runs. Choose issues that are ready and clearly described: an agent does what the text says.',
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
      id: 'gas-city.service',
      kind: 'task',
      title: 'The background service, and how to remove it',
      text: {
        manager: `Starting a city installs a service that keeps running in the background, also after the computer restarts. Agents therefore continue to work unattended. The tab Computer shows whether it runs. If you do not use Gas City any more, ask a developer to remove the service there.

The same tab lists the sign-ins of hosted services and shows whether Gas City reports how it is used.`,
        developer: `\`gc init\`, \`gc register\` and \`gc start\` install and enable a service. On Linux it is the systemd user unit \`gascity-supervisor\`, and it keeps running after you log out. On macOS it is a launchd service.

The tab **Computer** starts, stops, installs and uninstalls it and shows its log. Stopping or uninstalling it ends the agents of every city. If uninstalling is refused because the service does not answer, start it and try again.

The tab also lists all cities, the sign-ins of hosted services and the setting for usage reports. The sign-in itself takes place in your terminal and browser.

On Linux, services of your user may still run after you log out. \`loginctl disable-linger\` ends that, for all of them.`,
      },
      keywords: ['account', 'login', 'sign in', 'telemetry', 'metrics', 'log', 'systemd', 'launchd', 'autostart', 'uninstall', 'remove', 'daemon', 'linger', 'supervisor', 'boot'],
      related: ['gas-city.stop', 'gas-city.city-gone'],
      commands: [
        { command: 'gc supervisor status', does: 'Says whether it runs.', changes: null },
        { command: 'gc stop', does: 'Ends all sessions of a city.', changes: 'Also unregisters the city.' },
        { command: 'gc supervisor uninstall', does: 'Removes the service.', changes: 'Agents of all cities on this computer stop.' },
      ],
    },
    {
      id: 'gas-city.not-starting',
      kind: 'error',
      title: 'An agent does not start on its task',
      text: {
        manager: `The task was given to an agent, but it never begins, or the agent starts again and again. **Needs you** and the Gas City view show this with the likely causes.

A developer has to look at it. Until then the agent may cost money without getting anything done, so you can ask to pause the city.`,
        developer: `Gas City calls such an agent active or idle. Look at its session first. Possible causes:

1. **The model is not available** for your account, or the tool is not signed in.
2. **It asks something in its terminal**, such as “Hooks need review” in Codex. Gas City does not report that.
3. **The Codex sandbox** keeps \`bd\` from opening the database. The agent is then told that there is no work.
4. **\`.git\` is read-only** in that sandbox. The agent claims the task, but writes “BLOCKED” each time it is started.`,
      },
      keywords: ['stuck', 'idle', 'not picked up', 'no_work', 'hooks need review', 'blocked: cannot commit', 'model', 'restart', 'loop'],
      related: ['gas-city.sandbox', 'gas-city.agents', 'gas-city.stop'],
      commands: [
        { command: 'gc session list', does: 'Lists the sessions.', changes: null },
        { command: 'gc session peek <id>', does: 'Shows what a session printed last.', changes: null },
        { command: 'gc session attach <id>', does: 'Opens the session, so that you can answer.', changes: 'Continues the session if it had stopped.' },
      ],
    },
    {
      id: 'gas-city.city-gone',
      kind: 'error',
      title: 'A city is off or missing from the list',
      text: {
        manager: 'A city that was stopped disappears from the list until it is started. Its work list is still there. Ask the developer who runs the city to start it.',
        developer: `Check these in order:

1. **It was stopped.** \`gc stop\` unregisters a city. Choose **Add an existing city** in the tab Computer, or run \`gc start\` in its folder.
2. **The supervisor is not running.** It is the background program that runs all cities. The tab Computer shows its state and its log, and can start it.
3. **It is still starting.** A new city can need a few minutes.

If it stays that way, open **Health → Doctor**. It takes about 20 seconds.`,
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
        manager: 'The database that Gas City uses has no author name and email set. A developer can set them with two commands.',
        developer: 'Dolt, the database behind Beads, needs an author name and email of its own. Set `user.name` and `user.email` with `dolt config --global --add`, then start the city again. The official page has a command that copies them from Git.',
      },
      keywords: ['startup is blocked by dolt author identity', 'user.name', 'user.email'],
      related: ['gas-city.city-gone'],
      source: { label: 'Troubleshooting', url: `${DOCS}/getting-started/troubleshooting` },
    },
  ],
  terms: GLOSSARY.filter(term => !ELSEWHERE.includes(term.id)) as readonly HelpTerm[],
} as const satisfies ProductHelp
