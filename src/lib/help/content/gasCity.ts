// Own words, checked against `gc` 1.5.3. Gas City is under the MIT licence; nothing is copied from it.
import { GLOSSARY } from '../gasCityGlossary'
import { guideLink } from '../../guideLink'
import { toolFacts } from '../../toolFacts'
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
      text: {
        manager: `Gas City assigns issues to coding agents and tracks their work. A **city** is a team of agents and the projects they work on. Each project keeps its own issue list.

Start in **Overview** to see who is working. If an issue stalls, check **Mail** for questions and **Agents** for the last activity.

Agents can keep working after you close BeadSpec+. Agree on spending limits and who will review the results before sending work.`,
        developer: `Gas City runs coding agents against Beads issues. A **city** is a folder with the team’s configuration. Each project you add is a **rig** with its own Beads database.

Choose **Send to Gas City** on an issue. Follow the run in **Agents**, check **Mail** for questions and use **Convoys** to track a group of issues. Gas City records sessions, mail and convoys in Beads.

A background service can keep agents running after you close BeadSpec+. Set spending limits with your model provider and include a review step in your workflow.`,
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
        manager: `An **agent** is an AI worker with a name and instructions. A **session** is one run of that agent. If the run stops, the issue stays in the project so another session can continue.

An idle agent may simply be waiting for work. Check **Mail** for questions before starting another session in **Agents**. Each run can incur charges on your model account.`,
        developer: `An **agent** defines instructions and a coding tool. A **session** runs those instructions in a terminal. A **pool** can run several sessions at once.

In **Agents**, start a session from an agent or a provider. **Open its terminal** attaches to the running session. **Start over** begins a fresh conversation. The issue stays in Beads if a session ends.

Create an agent paused to review its instructions before it accepts work.`,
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
        manager: `Gas City calls each project in a city a **rig**. One city can manage several projects. Open a rig in BeadSpec+ to see its own issue list.`,
        developer: `A **rig** is a project folder registered with a city. It keeps its own Beads database.

Adding a rig sets up Beads if needed, edits \`.gitignore\` and may create a commit. Removing the rig leaves those files in place.

**Change this rig** lets you edit the main branch, issue prefix, folder or database. A change can restart the rig’s agents.`,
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
      text: `A **convoy** tracks a group of issues together. For example, a convoy for a new sign-in page might show one of three issues complete.

Gas City creates a convoy when you send work to an agent. To track existing issues without starting an agent, choose **Create convoy**. A convoy usually closes when all its issues close.`,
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
      text: `A **formula** lists the steps an agent should follow. Choose **Send to Gas City** on an issue, select an agent and choose a formula.

To run a formula on its own, open **Formulas** and choose **Preview and start**. Review the steps before starting the run. Your model provider may charge for it.`,
      related: ['gas-city.sling', 'gas-city.cost'],
    },
    {
      id: 'gas-city.waits',
      kind: 'explain',
      title: 'Why is a session waiting?',
      text: `Open **Waits & loops** to see whether a session is waiting on an issue or a timer. **Continue now** ends the wait early. **Cancel wait** removes it.

A loop repeats a formula until a check passes. If it needs your approval, accept the result or request another attempt. When a loop stops, check the reason before retrying.`,
      related: ['gas-city.formulas'],
    },
    {
      id: 'gas-city.health',
      kind: 'task',
      title: 'Check the city and its services',
      text: `Open **Health** and start with **Readiness**. Then choose the check that fits the problem.

- **Providers** shows installed coding tools and sign-in status. **Sign in** opens your terminal. **Change defaults** sets the model and permissions for new sessions.
- **Services** lists background processes and their addresses. Check or restart a service here.
- **Doctor** works even when the city is stopped. Review its advice before confirming a repair.
- **Trace** explains scheduling decisions. You can record more detail for one agent for a limited time.`,
      keywords: ['doctor', 'repair', 'trace', 'log', 'storage', 'diagnose', 'service'],
      related: ['gas-city.agents', 'gas-city.sandbox'],
    },
    {
      id: 'gas-city.commands',
      kind: 'task',
      title: 'Run any command of Gas City',
      text: `Open **All commands**, search for a command and fill in its options. Read-only commands run immediately. For commands that can change something, review the command and its effects before confirming.

Interactive commands open in your terminal. You can also open other commands there. Installed packs can add commands to the list.`,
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
        manager: `An **order** starts work on a schedule or when an event occurs. For example, an order could ask an agent to check for overdue issues each morning. Scheduled agents can incur charges even when nobody is watching.`,
        developer: `An **order** runs a script or starts a formula on a schedule or after an event. Formulas can use paid model calls while unattended. Choose **Run now** to supply the order’s arguments and start it manually.`,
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
        manager: `A **pack** adds features to a city, such as a team of agents or a Slack connection. Open **Packs** to see what each pack adds and what starts automatically. Agents in a pack use your existing model account.`,
        developer: `A **pack** defines agents, formulas, orders, commands, skills or services in \`pack.toml\`. Add one from a registry, Git repository or local folder. For a private repository, add an access entry first.

Review the commands in **Packs** before installing. Git imports use a fixed commit. Scripts run with your permissions and no sandbox. BeadSpec+ tests changes in a copy of the city and lets you undo them.

For the GitHub pack, follow the remaining steps on its page to configure services, the GitHub App and repositories.`,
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
        manager: `**Mail** contains messages between people and agents in this city. Messages addressed to **human** are for you. If an agent stops making progress, check whether it needs your answer.

Open a message and choose **Send reply** after typing your answer. Use **Write a message** to start a conversation if your access allows it.`,
        developer: `Gas City delivers messages for you to the \`human\` inbox. Open **Mail** to read them. If you have write access, type an answer and choose **Send reply**, or choose **Write a message** to contact an agent.

In a terminal, use \`gc mail inbox\` to check unread messages and \`gc mail send\` to start a conversation.`,
      },
      keywords: ['Send reply', 'Write a message', 'message', 'inbox', 'human', 'question', 'waiting', 'quiet'],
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
        manager: `Agents use your model provider’s account. The cost estimate omits calls with unknown prices. Check the provider’s bill for the actual charges.

Before starting agents, set a spending limit with the provider and decide what commands agents may run. The optional daily cap in BeadSpec+ can pause new work, but running sessions can still cost money.`,
        developer: `Gas City estimates costs from list prices and omits calls with unknown prices. Set a spending limit with your provider. \`max_active_sessions\` limits concurrency. The optional daily cap can pause new work while BeadSpec+ is monitoring the city.

Check permissions before starting an agent. The built-in Claude and Codex setting \`permission_mode = "unrestricted"\` allows commands without approval. For Codex it also disables the sandbox. Agents may change files outside your repository.`,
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
        manager: `A closed issue means the agent reported that it finished. Check whether the agreed review took place and whether the result meets the requirements before you report the work as complete.`,
        developer: `An agent can implement a change and close the issue itself. Read the diff and run the tests before accepting the result. To include a separate review on every run, choose a formula with a review step.`,
      },
      keywords: ['review', 'approved', 'quality', 'finished', 'done'],
      related: ['beads.claim', 'gas-city.convoys'],
    },
    {
      id: 'gas-city.start',
      kind: 'task',
      title: 'Set up a first city',
      text: {
        manager: `Before creating a city, agree on a budget, what files agents may change and who will review their work. Starting the city installs a background service, so agents can keep working after you close BeadSpec+.

Open **Gas City** for setup instructions. Try one small issue first.`,
        developer: `1. Install \`gc\` in **Settings > Tools & Updates**.
2. Open **Gas City** and choose **Create a city**. Select a new folder for the city, a template and a coding tool. Use **Add an existing city** if you already have a city folder.
3. Add your project under **Rigs**.
4. Choose a model your account can access. Check permissions and spending limits.
5. Preview one small issue with a dry run before sending it to an agent.

Starting the city installs a background service. The first start can take a few minutes.`,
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
        manager: `Choose a ready issue and describe how to check the result. In its menu, select **Send to Gas City**. Choose an agent, review the selected issues and any costs, then send the work.

Open **Convoys** to follow progress. Gas City calls this handoff a “sling”.`,
        developer: `Choose **Send to Gas City** from an issue menu or an OpenSpec change. Select an agent or pool, optionally choose a formula and check the issues. Expand **Commands** to see the equivalent terminal commands before sending.

In a terminal, preview with \`gc sling\` and \`--dry-run\`. Remove the flag to send the issue. Track the result in **Convoys**.`,
      },
      keywords: ['Send to Gas City', 'assign', 'dispatch', 'delegate', 'give work'],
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
        manager: `Pause a city to prevent new sessions. Current sessions can keep working. Stop the city to end those sessions too. Both actions preserve the project’s issues.`,
        developer: `\`gc suspend\` prevents new sessions until you run \`gc resume\`. Active sessions can continue. \`gc stop\` ends sessions and unregisters the city. Run \`gc start\` in the city folder to register it again. The Beads database stays in place.`,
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
        manager: `A stopped city disappears from the list. Its issues stay in Beads. Check **Computer** to see whether the background service is running, or ask the person who manages the city to restart it.`,
        developer: `1. If someone ran \`gc stop\`, the city is no longer registered. Choose **Add an existing city** in **Computer** or run \`gc start\` in the city folder.
2. Check the supervisor status and log in **Computer**. Start the supervisor if it stopped.
3. Allow a few minutes for a new city to start.

If the problem persists, run **Health > Doctor**.`,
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
