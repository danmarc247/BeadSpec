import { aboutTool, GAPS, toolFacts } from '../../toolFacts'
import { wordingFor, type HelpAudience, type ProductHelp } from '../types'

const GUIDE = 'https://boardthatpowder.github.io/BeadSpec/guide'

const together = (audience: HelpAudience) => [
  'Each tool keeps its own data and knows little about the others.',
  ...GAPS.filter(({ id }) => ['one-way', 'plan-edit', 'merge'].includes(id))
    .map(({ title, text }) => `**${wordingFor(title, audience)}.** ${wordingFor(text, audience)}`),
].join('\n\n')

export const BEADSPEC_HELP = {
  id: 'beadspec',
  name: 'BeadSpec',
  summary: toolFacts('beadspec').summary,
  module: null,
  checked: { version: null, date: '2026-12-23' },
  licence: 'MIT or Apache-2.0',
  source: { label: 'BeadSpec guide', url: `${GUIDE}/quick-start` },
  topics: [
    {
      id: 'beadspec.what',
      kind: 'explain',
      title: 'What does BeadSpec do?',
      text: aboutTool('beadspec'),
      keywords: ['start', 'overview', 'introduction', 'about'],
      related: ['beads.what', 'openspec.what', 'gas-city.what', 'gitnexus.what', 'beadspec.modules'],
    },
    {
      id: 'beadspec.together',
      kind: 'explain',
      title: 'What does not happen by itself?',
      text: { manager: together('manager'), developer: together('developer') },
      keywords: ['work together', 'workflow', 'sync', 'overview', 'tick', 'import', 'steps'],
      related: ['beadspec.what', 'beads.what', 'openspec.what', 'gas-city.what', 'gitnexus.what'],
    },
    {
      id: 'beadspec.issues',
      kind: 'explain',
      title: 'The issue list',
      text: {
        manager: `**All** lists the work of the project. Choose an issue to read it on the right. Use the filters above the list to see less, for example only what is blocked.

At first the list shows open work and work in progress. To see closed issues too, change the status filter.`,
        developer: `**All** lists the issues of the project. One click opens a preview tab, and Enter keeps it. You can search, filter, group and split the work area.

At first the list shows the statuses open and in progress. If an issue seems to be missing, look at the filters.`,
      },
      keywords: ['all', 'list', 'filter', 'search', 'missing issue', 'closed issues', 'tabs', 'preview', 'group'],
      related: ['beadspec.find-ready', 'beads.blocked', 'beadspec.focus'],
      shortcuts: ['focusSearch', 'previewNext', 'previewPrevious', 'pinFocused', 'quickStatus', 'goBack'],
      source: { label: 'Task list', url: `${GUIDE}/features/task-list` },
    },
    {
      id: 'beadspec.focus',
      kind: 'explain',
      title: 'Focus: your own issues',
      text: 'Focus shows the issues that are assigned to you. “You” is the name in Settings > Identity, and it has to be spelled as in the issues. If the list is empty although you have work, check that name.',
      keywords: ['mine', 'my work', 'assigned to me', 'actor', 'identity', 'empty', 'your name is not set'],
      related: ['beadspec.issues', 'beads.claim'],
      shortcuts: ['settings'],
    },
    {
      id: 'beadspec.progress',
      kind: 'explain',
      title: 'Progress: how far is the work?',
      text: {
        manager: `Progress counts finished work for each plan. It counts pieces, not hours, so 50% does not mean that half of the time is over.

**Waiting for its turn** is normal: something before it is not finished yet. **Stuck** is not: somebody has to decide or solve something. Look at “stuck” first.

“How this is counted” on the page has all the rules.`,
        developer: `Progress counts issues and ticked tasks for each change, not effort. If \`tasks.md\` and Beads disagree, the lower figure counts, and percentages are rounded down.

“Waiting for its turn” is an ordinary dependency. “Stuck” needs a person. “How this is counted” on the page has all the rules.`,
      },
      keywords: ['percent', 'percentage', 'dashboard', 'report', 'forecast', 'complete', 'stuck', 'waiting for its turn'],
      related: ['openspec.change', 'beads.blocked', 'beads.decision'],
    },
    {
      id: 'beadspec.health',
      kind: 'explain',
      title: 'Health: checks and connection',
      text: {
        manager: 'Health runs checks on the work list and shows how BeadSpec is connected to it. You need this page only when something looks wrong. A failed check is a hint for a developer.',
        developer: `Health runs the checks of \`bd\` on the project and shows how BeadSpec reads and writes. The checks run when you open the page. None of them repairs anything by itself.

Doctor needs a project that uses a Dolt server. For a project with an embedded database Beads does not offer it.`,
      },
      keywords: ['doctor', 'preflight', 'lint', 'stale', 'orphans', 'diagnostics', 'checks'],
      related: ['beadspec.connection', 'beads.formulas'],
      commands: [
        { command: 'bd preflight', does: 'Shows what to check before a pull request.', changes: null },
        { command: 'bd doctor', does: 'Checks the Beads installation.', changes: null },
        { command: 'bd lint', does: 'Finds issues with missing sections.', changes: null },
        { command: 'bd stale', does: 'Finds issues nobody touched for a while.', changes: null },
        { command: 'bd orphans', does: 'Finds issues named in commits that are still open.', changes: null },
      ],
    },
    {
      id: 'beadspec.activity',
      kind: 'explain',
      title: 'Activity: what happened lately',
      text: 'Activity shows events of the project as they happen: new and changed issues, plans and agents. It keeps the last seven days, and at most 5,000 events. For the whole history of one issue, open the issue and its Activity tab.',
      keywords: ['feed', 'timeline', 'events', 'history', 'recent'],
      related: ['beadspec.live', 'beadspec.not-updating'],
    },
    {
      id: 'beadspec.memory',
      kind: 'explain',
      title: 'Memory: notes that agents keep',
      text: {
        manager: 'Memory shows notes that coding agents saved with a tool called Ruflo. It appears only when that tool is installed. It is mostly useful for developers.',
        developer: 'Memory shows what agents saved with Ruflo, grouped by the parts of each key. It appears only when Ruflo is installed and switched on in Settings > Integrations.',
      },
      keywords: ['ruflo', 'agentdb', 'notes', 'namespace'],
      related: ['beadspec.modules'],
    },
    {
      id: 'beadspec.live',
      kind: 'explain',
      title: 'Live mode',
      text: 'With Live mode on, BeadSpec looks for changes by itself, so you do not have to press Refresh. You choose how often in the small menu next to the switch. It pauses while the window is hidden and catches up when you come back.',
      keywords: ['refresh', 'auto', 'automatic', 'update', 'sync', 'interval'],
      related: ['beadspec.not-updating'],
      shortcuts: ['refresh'],
    },
    {
      id: 'beadspec.modules',
      kind: 'task',
      title: 'Show or hide parts of BeadSpec',
      text: {
        manager: `Open Settings > Modules & Workspace Mode. **PM Mode** hides everything about code. The switches below it turn single parts on or off.

Switching something off only hides it. No data is lost, and you can switch it on again at any time.`,
        developer: `Open Settings > Modules & Workspace Mode. **Developer** shows everything, **PM Mode** hides the views about Git and code. The switches turn single modules on or off.

Switching a module off only hides it. Its tool stays installed and its files stay as they are. This help follows the mode you chose last: PM Mode uses wording for project managers, also after you switch single modules.`,
      },
      keywords: ['settings', 'pm mode', 'developer mode', 'preset', 'switch off', 'hide', 'missing view', 'module'],
      related: ['beadspec.tools', 'beadspec.what'],
      shortcuts: ['settings'],
    },
    {
      id: 'beadspec.answer-decision',
      kind: 'task',
      title: 'Answer a decision',
      text: `1. Choose **decisions** at the top of the window. It is there only when something waits for you.
2. Read the question. **View issue** shows all the details.
3. Write your answer and send it.

Sending an answer closes the issue. To ask something back, comment on the issue instead.`,
      keywords: ['human', 'question', 'respond', 'approve', 'reply'],
      related: ['beads.decision', 'gas-city.mail'],
      source: { label: 'Human decisions', url: `${GUIDE}/features/human-queue` },
    },
    {
      id: 'beadspec.find-ready',
      kind: 'task',
      title: 'Find out what can start next',
      text: {
        manager: `1. Open **Ready**. It lists the issues that wait for nothing.
2. Look at the priority first: P0 is the most urgent.
3. Choose an issue without an owner, or talk to its owner.

If the list is empty, everything is taken or blocked. Then **Progress** shows what is stuck.`,
        developer: `1. Open **Ready**. It lists the issues without an open blocker.
2. Pick by priority, P0 first.
3. Open the issue and set its status to “in progress”, or claim it with \`bd\`.`,
      },
      keywords: ['next', 'ready', 'start', 'pick work', 'plan the week'],
      related: ['beads.ready', 'beads.claim'],
      commands: [{ command: 'bd update <id> --claim', does: 'Takes an issue.', changes: 'Sets owner and status.' }],
    },
    {
      id: 'beadspec.capture',
      kind: 'task',
      title: 'Write down an issue quickly',
      text: 'Quick Capture opens a small window from any program. Type a title and press Enter. The issue goes to the project that is open in BeadSpec. You can change the key combination in Settings > Quick Capture, for example when another program uses it.',
      keywords: ['new issue', 'create', 'quick capture', 'add', 'global shortcut'],
      related: ['beadspec.issues', 'beads.what'],
      source: { label: 'Quick Capture', url: `${GUIDE}/features/quick-capture` },
    },
    {
      id: 'beadspec.palette',
      kind: 'task',
      title: 'Jump to anything with the keyboard',
      text: 'The command palette finds issues, views and actions by a few letters. Open it, type, choose with the arrow keys and press Enter. All keys are listed under Keyboard shortcuts in this help.',
      keywords: ['search', 'command palette', 'find', 'keyboard', 'go to'],
      related: ['beadspec.issues'],
      shortcuts: ['palette', 'help', 'focusSearch'],
    },
    {
      id: 'beadspec.setup',
      kind: 'task',
      title: 'Go through the setup again',
      text: {
        manager: `The setup asks a few things, one page each: how you work, how the work moves, which project you follow, whether anything is missing, and what you want to see.

You can skip it at any time. It goes on where you stopped. It also is in Settings > Modules & Workspace Mode, and in the command palette as **Set up BeadSpec**.`,
        developer: `The setup goes through your view, how the tools fit together, project, tools and optional parts, one page each. Nothing is installed or changed before you have seen the command.

You can skip it at any time. It goes on where you stopped. It also is in Settings > Modules & Workspace Mode, and in the command palette as **Set up BeadSpec**.`,
      },
      keywords: ['onboarding', 'first start', 'wizard', 'welcome', 'role', 'begin'],
      related: ['beadspec.projects', 'beadspec.modules', 'beadspec.tools'],
      opens: 'setup',
      source: { label: 'Quick start', url: `${GUIDE}/quick-start` },
    },
    {
      id: 'beadspec.projects',
      kind: 'task',
      title: 'Add a project, also in WSL or over SSH',
      text: {
        manager: `Choose the project button at the top left. Projects that BeadSpec knows are in the list. For another one, choose **Add project**.

- **This computer**: choose its folder.
- **SSH**: a developer gives you the host and the folder.

BeadSpec looks into the folder first and tells you what it found. If something is in the way, it says what to do next.`,
        developer: `Choose the project button at the top left, then **Add project**.

- **This computer**: choose a folder, or paste any address, such as \`ssh://host/srv/project\`.
- **WSL**: choose the distribution, then the folder.
- **SSH**: a name from your SSH settings or \`user@host\`, then the folder. **Test connection** lists the projects there.
- **Gas City**: a city of this computer, or one of its rigs.

BeadSpec checks the folder before it opens it, and offers to set up Beads in an empty one. The tools run where the project is.`,
      },
      keywords: ['switch project', 'open project', 'folder', 'windows', 'linux', 'wsl', 'ssh', 'remote', 'path', 'rig', 'environment'],
      related: ['beadspec.ssh', 'beadspec.tools', 'beadspec.setup'],
      opens: 'add-project',
      source: { label: 'Projects and environments', url: `${GUIDE}/features/projects` },
    },
    {
      id: 'beadspec.tools',
      kind: 'task',
      title: 'Install or update a tool',
      text: `1. Open Settings > Tools & Updates. It lists the tools and whether they are installed where the project is.
2. Choose **Install** or **Update**. BeadSpec shows the exact command first.
3. Choose **Run this command**. Nothing happens before that.

**Check for updates** asks GitHub and npm for the newest versions. BeadSpec never does that by itself.`,
      keywords: ['install', 'update', 'upgrade', 'uninstall', 'version', 'homebrew', 'npm', 'winget'],
      related: ['beadspec.bd-missing', 'beadspec.install-denied'],
    },
    {
      id: 'beadspec.bd-missing',
      kind: 'error',
      title: '“bd CLI not found”',
      text: {
        manager: 'BeadSpec cannot find Beads, the tool behind the work list. Open Settings > Tools & Updates: it shows whether Beads is installed and offers to install it.',
        developer: `BeadSpec cannot find \`bd\`, or it is older than 1.3.

1. Settings > Tools & Updates shows what BeadSpec found, and can install it.
2. If \`bd\` works in a terminal but not here, enter its full path in Settings > Binary Paths.
3. For a WSL project, install it inside WSL. A copy in Windows is not used.`,
      },
      keywords: ['bd cli not found on path', 'not installed', 'command not found', 'setup'],
      related: ['beadspec.tools', 'beadspec.connection'],
      source: { label: 'Troubleshooting', url: `${GUIDE}/troubleshooting` },
    },
    {
      id: 'beadspec.connection',
      kind: 'error',
      title: 'The project does not open',
      text: {
        manager: 'Open Health: it shows the reason. Try to choose the project again at the top left. If that does not help, show the message to a developer. Your data is not lost.',
        developer: `Open Health and read the connection reason. Then check in this order:

1. Is \`bd\` 1.3 or newer installed where the project is?
2. Does \`bd list\` work in the project folder? If not, the message there says more.
3. Was \`bd\` updated lately? Then the database may need a migration.

Choose the project again when it is fixed.`,
      },
      keywords: ['connection failed', 'cannot connect', 'project not connected', 'recovery', 'dolt'],
      related: ['beadspec.bd-missing', 'beads.old-database', 'beadspec.health'],
      commands: [{ command: 'bd list', does: 'Lists the issues, or says what is wrong.', changes: null }],
      source: { label: 'Troubleshooting', url: `${GUIDE}/troubleshooting` },
    },
    {
      id: 'beadspec.ssh',
      kind: 'error',
      title: 'The SSH connection does not work',
      text: {
        manager: `BeadSpec uses the SSH access that is set up on your computer. The message under **Test connection** says what is in the way.

If it says that SSH has not met the computer before, or that the computer looks different, show the message to the person who runs that computer. Do not confirm anything that you cannot check.`,
        developer: `BeadSpec runs your own \`ssh\` with your keys and settings. It never asks for a password and never accepts a host key.

- **Not met before**: run the command shown, compare the fingerprint, answer yes only if it is right, then test again.
- **Looks different**: the host key changed. Ask who runs the host before you remove the old key.
- **Did not let you in**: load your key into the SSH agent, or name it in your SSH settings.

In Windows, BeadSpec uses the OpenSSH of Windows, not the one inside WSL.`,
      },
      keywords: ['host key', 'known_hosts', 'verification failed', 'permission denied', 'publickey', 'password', 'fingerprint', 'connection refused', 'timed out'],
      related: ['beadspec.projects', 'beadspec.connection'],
      source: { label: 'Projects and environments', url: `${GUIDE}/features/projects` },
    },
    {
      id: 'beadspec.not-updating',
      kind: 'error',
      title: 'Changes do not appear',
      text: {
        manager: 'Press Refresh at the top, or switch on Live mode. If something still looks old, the change was perhaps made on another computer and not shared yet.',
        developer: `1. Refresh, or switch on Live mode.
2. Look at Health: if it offers **Enable live updates**, the project has no event journal yet. Switching it on changes the project settings.
3. Changes from another computer arrive only after \`bd dolt pull\`.`,
      },
      keywords: ['old', 'stale', 'outdated', 'refresh', 'sync', 'not updating', 'journal'],
      related: ['beadspec.live', 'beadspec.health'],
      shortcuts: ['refresh'],
      commands: [{ command: 'bd dolt pull', does: 'Gets the issues of others.', changes: 'Updates your database.' }],
    },
    {
      id: 'beadspec.install-denied',
      kind: 'error',
      title: 'An installation fails with “permission denied”',
      text: {
        manager: 'The computer does not allow this installation. Send the shown message to the person who looks after your computer.',
        developer: `\`EACCES\` from npm means that its global folder belongs to the administrator. Do not use \`sudo\`. Better choices:

- a Node.js that is installed for your user, for example with a version manager
- a global folder of your own for npm, with its \`bin\` folder on your PATH

Then try again. Afterwards BeadSpec looks again whether the tool is there.`,
      },
      keywords: ['eacces', 'permission denied', 'npm error', 'exit code 243', 'sudo', 'operation was rejected'],
      related: ['beadspec.tools'],
      source: { label: 'npm: permission errors', url: 'https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally' },
    },
  ],
  terms: [
    { id: 'module', term: 'Module', also: ['switch', 'preset'], meaning: 'A part of BeadSpec that you can hide, such as OpenSpec or Gas City.' },
    { id: 'view', term: 'View', also: ['page', 'tab'], meaning: 'One of the pages in the bar at the top, such as Ready or Progress.' },
    { id: 'live-mode', term: 'Live mode', also: ['auto refresh'], meaning: 'BeadSpec looks for changes by itself while the window is visible.' },
  ],
} as const satisfies ProductHelp
