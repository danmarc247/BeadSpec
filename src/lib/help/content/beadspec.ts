import { guideLink } from '../../guideLink'
import { aboutTool, GAPS, toolFacts } from '../../toolFacts'
import { wordingFor, type HelpAudience, type ProductHelp } from '../types'

const together = (audience: HelpAudience) => [
  'Each tool keeps its own data and has few links to the others.',
  ...GAPS.filter(({ id }) => ['one-way', 'plan-edit', 'merge'].includes(id))
    .map(({ title, text }) => `**${wordingFor(title, audience)}.** ${wordingFor(text, audience)}`),
].join('\n\n')

export const BEADSPEC_HELP = {
  id: 'beadspec',
  name: 'BeadSpec+',
  summary: toolFacts('beadspec').summary,
  module: null,
  checked: { version: null, date: '2026-12-23' },
  licence: 'MIT or Apache-2.0',
  source: { label: 'BeadSpec+ guide', url: guideLink('quick-start') },
  topics: [
    {
      id: 'beadspec.what',
      kind: 'explain',
      title: 'What does BeadSpec+ do?',
      text: aboutTool('beadspec'),
      keywords: ['start', 'overview', 'introduction', 'about'],
      related: ['beadspec.software-factory', 'beads.what', 'openspec.what', 'gas-city.what', 'gitnexus.what', 'beadspec.modules'],
    },
    {
      id: 'beadspec.software-factory',
      kind: 'explain',
      title: 'What is a software factory, and why use one?',
      text: {
        manager: `A **software factory** is a repeatable way of building software where written plans, a shared list of work items, AI workers, and human checks work in order instead of in scattered chat threads.

**Why teams need one.** Once several people or AI workers change the same product at once, ad-hoc prompts lose context between sessions, repeat mistakes, and hide what waits for a decision. Putting plans, dependencies, and status in shared project files keeps work steady, inspectable, and resumable.

**How BeadSpec+ supports it.** BeadSpec+ puts the whole line in one window: agreed plans in **Plans**, ordered work in **All** and **Ready**, human checkpoints in **Needs you**, delivery speed in **Progress**, AI worker teams in **Agent teams**, and token spend in **Costs**.`,
        developer: `A **software factory** is a repeatable engineering pipeline where written specs, a durable task graph, autonomous coding agents, and verification checks work together in plain repository files instead of ephemeral chat threads.

**Why you need one.** Once coding agents produce more changes than one person can hold in memory, ad-hoc chats drop context across sessions, drift from requirements, and obscure what blocks what. Keeping specs, issues, agent handoffs, and checks versioned in the repository makes multi-agent delivery inspectable and resumable.

**How BeadSpec+ supports it.** BeadSpec+ is the control plane over open, independent tools: **OpenSpec** for plans and requirements, **Beads** for the dependency graph, **Gas City** for agent teams, and **GitNexus** for code impact — plus **Needs you**, **Progress**, and **Costs** so you steer the factory without juggling terminals.`,
      },
      keywords: ['software factory', 'factory', 'pipeline', 'why', 'agents', 'workflow', 'spec-driven', 'autonomous'],
      related: ['beadspec.what', 'beadspec.together', 'openspec.what', 'beads.what', 'gas-city.what', 'gitnexus.what'],
      source: { label: 'Software Factories', url: guideLink('software-factories') },
    },
    {
      id: 'beadspec.together',
      kind: 'explain',
      title: 'What does not happen automatically?',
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
      source: { label: 'Task list', url: guideLink('features/task-list') },
    },
    {
      id: 'beadspec.changed',
      kind: 'explain',
      title: 'The dots: what changed since you last looked',
      text: {
        manager: `A dot at an item or a plan means that others changed it since you last opened it. The words next to the dot say what: the status it had, new comments, or changed text. Your own changes in BeadSpec+ have no dot.

Open the item, and the dot goes away. **Mark all as seen** removes all dots, and can be undone. **Progress** has a line with everything that was finished, started and added since your last visit.`,
        developer: `A dot at an issue or a change means that its status, its comments or its text changed since you last opened it. Priority, labels and assignee are not marked. Changes made in this app are not marked, those by \`bd\` and by agents are.

Worktrees of a repository share the marks. They are kept in the data folder of BeadSpec+ and not in the project. **Mark all as seen** removes all of them, and can be undone.`,
      },
      keywords: ['dot', 'new', 'unread', 'unseen', 'changed', 'mark all as seen', 'last visit', 'away'],
      related: ['beadspec.progress', 'beadspec.needs-you'],
      source: { label: 'Task list', url: guideLink('features/task-list') },
    },
    {
      id: 'beadspec.needs-you',
      kind: 'explain',
      title: 'Needs you: what waits for a person',
      text: {
        manager: `**Needs you** lists what cannot go on, or cannot be finished, without a person. The number next to its name says how many items there are.

- **Answer** and **Decide**: a person or an agent has a question. Work continues after your answer.
- **Repair**: something is stuck or failed.
- **Close**: the work looks finished, but is still open.

Items that block the most other work come first. **Put off until** hides an issue for everybody until a time or day you choose. After that, work on it can go on, and it is listed here again.`,
        developer: `**Needs you** collects questions (label \`human\`), replies to your comments, stuck and finished issues, finished plans, and what waits in Gas City. Only the modules that are switched on are asked.

It is sorted by what to do, then by how many issues wait for it. **Put off until** defers an issue with \`bd\`, so it is not listed as ready work before that time. After it, \`bd\` opens the issue again. BeadSpec+ keeps the time on this computer and lists the issue here until you decide about it, or until it is started, blocked or closed.

Closing, reopening and putting off can be undone like every other change. A sent answer, comment or permission cannot be taken back.`,
      },
      keywords: ['inbox', 'waiting', 'stuck', 'decisions', 'questions', 'put off', 'defer', 'later', 'replies', 'permission'],
      related: ['beadspec.answer-decision', 'beads.decision', 'beads.blocked', 'gas-city.mail'],
      shortcuts: ['previewNext', 'previewPrevious'],
      source: { label: 'Needs you', url: guideLink('features/needs-you') },
    },
    {
      id: 'beadspec.focus',
      kind: 'explain',
      title: 'Focus: your own issues',
      text: 'Focus shows the issues that are assigned to you. “You” is **Your name** in Settings > Your view, and it has to be spelled as in the issues. If the list is empty although you have work, check that name.',
      keywords: ['mine', 'my work', 'assigned to me', 'actor', 'identity', 'empty', 'your name is not set'],
      related: ['beadspec.issues', 'beads.claim'],
      shortcuts: ['settings'],
    },
    {
      id: 'beadspec.board',
      kind: 'explain',
      title: 'Board: issues in columns',
      text: {
        manager: `The board shows the same items as the list, as cards in columns. **Columns** above the board chooses what they stand for: status, assignee, priority or plan. The search and the filters are those of the list.

Drag a card to another column to change the item. **Closed** closes it, and **Deferred** asks until when. Every move can be undone.

At first the tab is hidden for project managers, because agents move the cards every few minutes and **Progress** answers most questions sooner. Settings > Your view shows and hides it.`,
        developer: `The board shows the same issues as the list, as cards in columns by status, assignee, priority or plan. Search, filters, menus and keys are those of the list, and all issues that are ticked move together.

Drag a card, press Shift with Left or Right, or use its menu. Closing asks for the same things as in the list, and Deferred asks until when. The statuses Hooked and Pinned are set by Beads and its agents, so no card can be moved there.

By plan, a move replaces the label \`openspec:…\` of the issue.`,
      },
      keywords: ['kanban', 'cards', 'columns', 'swimlanes', 'drag', 'move', 'by assignee', 'by priority', 'by plan'],
      related: ['beadspec.issues', 'beadspec.progress'],
      shortcuts: ['columnLeft', 'columnRight', 'moveLeft', 'moveRight', 'quickStatus'],
      source: { label: 'Views', url: guideLink('features/views') },
    },
    {
      id: 'beadspec.progress',
      kind: 'explain',
      title: 'Progress: how far is the work?',
      text: {
        manager: `Progress counts finished work for each plan. It counts pieces, not hours, so 50% does not mean that half of the time is over. Choose a period from 1 hour to 30 days to see what was finished in it.

**Waiting for its turn** means that earlier work is not finished yet. This is normal. **Stuck** means that a person has to decide or solve something. Look at “stuck” first.

“How this is counted” on the page has all the rules.`,
        developer: `Progress counts issues and ticked tasks for each change, not effort. If \`tasks.md\` and Beads disagree, the lower figure counts, and percentages are rounded down. The period goes from 1 hour to 30 days, and the estimate is in active hours: hours in which something was finished.

“Waiting for its turn” is an ordinary dependency. “Stuck” needs a person. “How this is counted” on the page has all the rules.`,
      },
      keywords: ['percent', 'percentage', 'dashboard', 'report', 'forecast', 'estimate', 'pace', 'active hour', 'complete', 'stuck', 'waiting for its turn'],
      related: ['openspec.change', 'beads.blocked', 'beads.decision'],
    },
    {
      id: 'beadspec.health',
      kind: 'explain',
      title: 'Health: checks and connection',
      text: {
        manager: 'Health runs checks on the work list and shows how BeadSpec+ is connected to it. You need this page only when something looks wrong. A failed check is a hint for a developer.',
        developer: `Health runs the checks of \`bd\` on the project and shows how BeadSpec+ reads and writes. The checks run when you open the page. None of them repairs anything automatically.

Doctor needs a project that uses a Dolt server. For a project with an embedded database Beads does not offer it.`,
      },
      keywords: ['doctor', 'preflight', 'lint', 'stale', 'orphans', 'diagnostics', 'checks'],
      related: ['beadspec.connection', 'beads.formulas'],
      commands: [
        { command: 'bd preflight', does: 'Shows what to check before a pull request.', changes: null },
        { command: 'bd doctor', does: 'Checks the Beads installation.', changes: null },
        { command: 'bd lint', does: 'Finds issues with missing sections.', changes: null },
        { command: 'bd stale', does: 'Finds issues that have not changed for a while.', changes: null },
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
      id: 'beadspec.tracker',
      kind: 'explain',
      title: 'Issues in Linear, Jira, GitHub or GitLab',
      text: `Shows which bead belongs to which issue in the tracker of your team, what is missing on either side, and what differs. It is optional: switch on **Issue tracker** in Settings > Task source. Projects without a tracker lose nothing.

BeadSpec+ reads by default and contacts the tracker when you select **Read**. To synchronize changes, **Sync…** previews the exact \`bd\` \`--dry-run\` plan first and runs Pull, Push, or Two-way sync only after you confirm.

These can be connected:
- Linear
- Jira Cloud and Jira Data Center
- GitHub.com, GitHub with data residency (ghe.com) and GitHub Enterprise Server
- GitLab.com, GitLab Dedicated and self-managed GitLab

The guide has the steps for each: creating the token, the address to enter, keeping the token, copying issues, and the causes of errors such as 401, 403, 404 or a refused certificate.`,
      keywords: ['linear', 'jira', 'github', 'gitlab', 'mapping', 'external', 'token', 'sync', 'connect', 'integration', 'self-hosted', 'self-managed', 'enterprise', 'data center', 'on premises', '401', '403', '404', 'certificate', 'proxy', 'sso', 'api key'],
      opens: 'tracker-guide',
      source: { label: 'Connect an issue tracker', url: guideLink('features/connect-issue-tracker') },
    },
    {
      id: 'beadspec.past-sessions',
      kind: 'explain',
      title: 'Past sessions: what agents said and tried',
      text: {
        manager: `Searches the earlier sessions of coding agents, for example to find out why something was decided. It is optional and off at first. The switch is in Settings > Coding agents.

It uses CASS, a separate program. A guide explains what CASS reads and which licence it has. The licence excludes some companies, among them OpenAI and Anthropic. A developer usually does the setup.

Sessions can contain private texts and passwords. BeadSpec+ shows them only after a search and does not store them.`,
        developer: `Searches the earlier sessions of coding agents with CASS, a separate program. It is optional and off at first: switch on **Search past sessions** in Settings > Coding agents. A guide explains what CASS reads, its licence and how to install it. The licence excludes some companies, among them OpenAI and Anthropic.

The search uses the index of CASS as it is, and never updates it unless you choose **Read all sessions**. Issues and plans have a section **Past sessions**, which searches for their name when you open it. A result links to the issues and commits it names.

Sessions can contain private texts and secrets. BeadSpec+ does not store them, does not log them and does not offer them over MCP.`,
      },
      keywords: ['cass', 'session', 'transcript', 'conversation', 'chat', 'history', 'claude', 'codex', 'search', 'index', 'secret', 'licence'],
      related: ['beadspec.memory', 'beadspec.modules'],
      opens: 'session-search',
      source: { label: 'Past sessions', url: guideLink('features/past-sessions') },
    },
    {
      id: 'beadspec.memory',
      kind: 'explain',
      title: 'Memory: notes that agents keep',
      text: {
        manager: 'Memory shows notes that coding agents saved for this project with Ruflo (ruvnet/ruflo, formerly Claude Flow) or another compatible shared memory provider set in Settings. Other tools share the name Ruflo and are unrelated. It is completely optional, independent of Gas City, and appears only when installed. It is mostly useful for developers.',
        developer: 'Memory shows what agents saved with **Ruflo** (`ruvnet/ruflo`, formerly Claude Flow), `claude-flow`, or any compatible memory CLI/adapter configured in **Settings > Binary Paths > ruflo**. Other tools share the name Ruflo and are unrelated. It is completely optional and independent of Gas City.\n\nThe key of a note is in its details. Without a provider, the view shows how to install Ruflo. You can switch it off in Settings > Your view. A project inside WSL uses the provider inside WSL (or a Linux path in Binary Paths). SSH projects are not supported.\n\n**Home folder** shows notes that BeadSpec+ 0.3 and older kept there.',
      },
      keywords: ['ruflo', 'claude flow', 'ruvnet', 'agentdb', 'notes', 'namespace'],
      related: ['beadspec.modules'],
      source: { label: 'Ruflo (ruvnet/ruflo) on GitHub', url: 'https://github.com/ruvnet/ruflo' },
    },
    {
      id: 'beadspec.costs',
      kind: 'explain',
      title: 'Cost analysis: spend and token efficiency',
      text: {
        manager: 'Cost analysis combines recorded AI spend across plans and work items so you can spot expensive stalled plans, quick wins that cost very little, and open work with spend already invested.',
        developer: 'Cost analysis combines Gas City run costs (`gc costs`) and optional local coding-agent token logs (`~/.claude`, `~/.codex`, OpenCode — off by default, never reading prompt text). Use the question lenses to find pricey abandoned or stalled OpenSpec changes, token-efficient closed quick wins, open or blocked items with high burn, and prompt cache reuse.',
      },
      keywords: ['cost', 'tokens', 'spend', 'budget', 'efficiency', 'cache', 'quick wins', 'abandoned', 'local logs', 'claude', 'codex', 'opencode'],
      related: ['beadspec.modules', 'gas-city.what', 'beadspec.privacy'],
      source: { label: 'Cost Analysis', url: guideLink('features/cost-analysis') },
    },
    {
      id: 'beadspec.web-companion',
      kind: 'explain',
      title: 'Web View companion & headless --server mode',
      text: {
        manager: 'Lets you observe one or more projects in a browser on this computer, or privately over Tailscale Serve or SSH. Reader links show work without changing it. An editor link can also let you answer questions and update issue text for projects selected by the host.',
        developer: 'Start the strictly loopback (`127.0.0.1`) HTTP/SSE companion server from **Settings > Environments & Web View**, or run headless with `beadspec --server --port 7788 --project /path/to/repo`. Reader links cannot write. The headless server can grant a separate editor token for specific projects. Editors can create, edit and triage individual issues, comment, and answer questions in Needs you. Agent approvals require the city root itself.',
      },
      keywords: ['web', 'companion', 'server', 'cli', 'headless', 'tailscale', 'ssh', 'tunnel', 'multi-project', 'loopback', 'browser'],
      related: ['beadspec.projects', 'beadspec.privacy'],
      source: { label: 'Web View & CLI Server', url: guideLink('features/web-companion') },
    },
    {
      id: 'beadspec.live',
      kind: 'explain',
      title: 'Live mode',
      text: 'With Live mode on, BeadSpec+ looks for changes automatically, so you do not have to press Refresh. You choose how often in the small menu next to the switch. It pauses while the window is hidden and catches up when you come back.',
      keywords: ['refresh', 'auto', 'automatic', 'update', 'sync', 'interval'],
      related: ['beadspec.not-updating', 'beadspec.notifications'],
      shortcuts: ['refresh'],
    },
    {
      id: 'beadspec.notifications',
      kind: 'explain',
      title: 'Messages about finished work',
      text: `While Live mode is on, a short message tells you when other people or agents finish an issue or a plan. Several at once become one message. What you close yourself in this window is not reported.

The bell at the top keeps the list. Its number counts new messages, and closing the list marks them as read. If the bell is crossed out, Live mode or the messages are switched off. Open it to see which.

Choose in Settings > Notifications whether you hear about issues, plans or nothing. Messages appear only inside BeadSpec+. The list also names new versions of tools, if the automatic check in Settings > Tools & Updates is on.`,
      keywords: ['notification', 'bell', 'toast', 'alert', 'finished', 'closed', 'done', 'mute', 'silent', 'crossed out', 'unread'],
      related: ['beadspec.live', 'beadspec.activity', 'beadspec.answer-decision'],
      shortcuts: ['settings'],
      source: { label: 'Notifications', url: guideLink('features/notifications') },
    },
    {
      id: 'beadspec.coding-agents',
      kind: 'task',
      title: 'Let a coding agent use BeadSpec+',
      text: {
        manager: `Your team's coding agents can read the issues and plans you see here, and update them.

1. Open Settings > Coding agents.
2. Choose **Install** next to an agent.
3. Read the change, and agree to it.

Agents are told to leave your decisions to you.`,
        developer: `Settings > Coding agents sets up Claude Code, Codex, OpenCode, Antigravity and Pi. Each gets a skill and the MCP server \`beadspec-mcp\`, for your whole user account.

You see the exact change first. What you wrote or edited yourself stays, unless you choose to replace it. **Remove** takes out only what BeadSpec+ wrote.

An agent that you start with another settings folder needs a setup of its own.`,
      },
      keywords: ['claude code', 'codex', 'opencode', 'antigravity', 'pi', 'mcp', 'skill', 'agent', 't3 code', 'paseo', 'set up'],
      related: ['beadspec.agent-environments', 'beadspec.modules'],
      shortcuts: ['settings'],
      source: { label: 'Coding agents', url: guideLink('coding-agents') },
    },
    {
      id: 'beadspec.agent-environments',
      kind: 'explain',
      title: 'Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev and Orca',
      text: {
        manager: `These programs run coding agents, often several at once. You don't need any of them to use BeadSpec+.

If your team uses one, open Settings > Agent environments. Its page lists what works together with BeadSpec+, and what does not.

Switch on **I use this**, and an issue gets a button **Open in**. It opens that program. Paradev cannot be opened from BeadSpec+, so you copy the text for the agent instead. BeadSpec+ does not start an agent for you.

These programs often say “idle” for an agent. It means that the agent is waiting. Its work may not be finished.`,
        developer: `Settings > Agent environments has a page for each: how it works with BeadSpec+, the setup steps, and a table for Beads, OpenSpec, GitNexus, Gas City and BeadSpec+'s MCP server. The statements come from docs and source code, not from live tests.

MCP servers and skills belong to the coding agent inside the program. For most, one setup under Coding agents is enough. OpenChamber is different: set up OpenCode there.

For an issue, Orca creates a worktree without an agent. Paradev cannot be opened from BeadSpec+, so copy the prompt. The other programs open a draft, the project folder or a session.

**I use this** is off at first. It lets BeadSpec+ look for the program, without starting it, and adds **Open in** to issues. You see the text before it leaves BeadSpec+, and the description is never part of it.`,
      },
      keywords: ['t3 code', 'paseo', 'herdr', 'rex', 'paradev', 'superset', 'openchamber', 'orca', 'open in', 'environment', 'idle', 'worktree app'],
      related: ['beadspec.coding-agents'],
      shortcuts: ['settings'],
      source: { label: 'Agent environments', url: guideLink('agent-environments') },
    },
    {
      id: 'beadspec.modules',
      kind: 'task',
      title: 'Show or hide parts and tabs',
      text: {
        manager: `Open Settings > Your view. **For project managers** hides everything about code. The switches below it turn single parts and tabs on or off. You can also right-click a tab and choose **Hide this tab**.

Switching something off only hides it. No data is lost, and you can switch it on again there at any time. The command palette still opens a hidden view or a hidden tab of Health. If you hide **Needs you**, the bell at the top shows how many items wait.`,
        developer: `Open Settings > Your view. **For developers** shows everything, **For project managers** hides the views about Git and code. The switches turn single modules and tabs on or off, also the tabs in an issue and in Health. You can also hide a tab where it is: right-click it, or press Shift+F10 on it.

Switching a module off only hides it, with its tabs. The command palette still opens a view or a tab of Health that you hid alone. Hidden tabs of an issue are switched on again in Settings > Your view. If you hide **Needs you**, the bell at the top shows how many items wait. Its tool stays installed and its files stay as they are. This help follows the role you chose last: a project manager reads plain wording, also after you switch single modules.`,
      },
      keywords: ['settings', 'pm mode', 'developer mode', 'preset', 'switch off', 'hide', 'missing view', 'module', 'tab', 'tabs', 'navigation'],
      related: ['beadspec.tools', 'beadspec.what'],
      shortcuts: ['settings'],
    },
    {
      id: 'beadspec.answer-decision',
      kind: 'task',
      title: 'Answer a decision',
      text: `1. Open **Needs you**. The number next to its name says how many items wait.
2. Read the question and choose an option, or write your own answer.
3. **Answer and close** settles the question. **Answer and hand back** keeps the issue open, so that work on it goes on.

To decide later, choose **Put off until**. To ask something back, open the issue and write a comment.`,
      keywords: ['human', 'question', 'respond', 'approve', 'reply'],
      related: ['beadspec.needs-you', 'beads.decision', 'gas-city.mail'],
      source: { label: 'Needs you', url: guideLink('features/needs-you') },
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
      text: 'While BeadSpec+ runs, Quick Capture opens a small window from any program. Type a title and press Enter. The issue goes to the project that is open in BeadSpec+. You can change the key combination in Settings > Quick Capture, for example when another program uses it.',
      keywords: ['new issue', 'create', 'quick capture', 'add', 'global shortcut'],
      related: ['beadspec.issues', 'beads.what'],
      source: { label: 'Quick Capture', url: guideLink('features/quick-capture') },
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

You can skip it at any time. It continues where you stopped. You can also open it in Settings > Your view, and in the command palette as **Set up BeadSpec+**.`,
        developer: `The setup goes through your view, how the tools fit together, project, tools and optional parts, one page each. Nothing is installed or changed before you have seen the command.

You can skip it at any time. It continues where you stopped. You can also open it in Settings > Your view, and in the command palette as **Set up BeadSpec+**.`,
      },
      keywords: ['onboarding', 'first start', 'wizard', 'welcome', 'role', 'begin'],
      related: ['beadspec.projects', 'beadspec.modules', 'beadspec.tools'],
      opens: 'setup',
      source: { label: 'Quick start', url: guideLink('quick-start') },
    },
    {
      id: 'beadspec.projects',
      kind: 'task',
      title: 'Add a project, also in WSL or over SSH',
      text: {
        manager: `Choose the project button at the top left. Projects that were opened before are in the list. For another one, choose **Add project**.

- **This computer**: choose its folder.
- **SSH**: a developer gives you the host and the folder.

BeadSpec+ looks into the folder first and tells you what it found. If there is a problem, it says what to do next.`,
        developer: `Choose the project button at the top left, then **Add project**.

- **This computer**: choose a folder, or paste any address, such as \`ssh://host/srv/project\`.
- **WSL**: choose the distribution, then the folder.
- **SSH**: a name from your SSH settings or \`user@host\`, then the folder. **Test connection** lists the projects there.
- **Gas City**: a city of this computer, or one of its rigs.

BeadSpec+ checks the folder before it opens it, and offers to set up Beads in an empty one. The tools run where the project is.`,
      },
      keywords: ['switch project', 'open project', 'folder', 'windows', 'linux', 'wsl', 'ssh', 'remote', 'path', 'rig', 'environment'],
      related: ['beadspec.ssh', 'beadspec.tools', 'beadspec.setup'],
      opens: 'add-project',
      source: { label: 'Projects and environments', url: guideLink('features/projects') },
    },
    {
      id: 'beadspec.tools',
      kind: 'task',
      title: 'Install or update a tool',
      text: `1. Open Settings > Tools & Updates. It lists the tools and whether they are installed where the project is.
2. Choose **Install** or **Update**. BeadSpec+ shows the exact command first.
3. Choose **Run this command**. Nothing happens before that.

A tab whose tool is missing has the same button, together with what the tool is for, all the steps and what it changes. Choose **Look again** there after a step in a terminal.

**Check for updates** requests the newest versions. **Update all…** runs several updates one after another. Entries with a warning, such as a coding agent that is running, are not selected at first.

If there is no button, the reason is shown, with the official command if there is one.`,
      keywords: ['install', 'update', 'upgrade', 'uninstall', 'version', 'homebrew', 'npm', 'winget'],
      related: ['beadspec.new-versions', 'beadspec.bd-missing', 'beadspec.install-denied'],
      source: { label: 'Tools & Updates', url: guideLink('features/tools-and-updates') },
    },
    {
      id: 'beadspec.new-versions',
      kind: 'task',
      title: 'Hear about new versions',
      text: `1. Open Settings > Tools & Updates.
2. Turn on **Check for new versions automatically**. It is off at first.

The newest versions are then requested at most once a day, for the tools that are installed where the open project is, and for BeadSpec+. Nothing is installed. New versions are counted next to Tools & Updates and listed once under the bell.

For BeadSpec+ itself the page shows what is new. **Download** gets the new version and checks its signature, and **Install and restart** installs it. Copies from other installers get a command or the download page.`,
      keywords: ['automatic', 'daily', 'check', 'new version', 'release', 'update beadspec', 'download', 'changelog'],
      related: ['beadspec.tools', 'beadspec.notifications'],
      source: { label: 'Tools & Updates', url: guideLink('features/tools-and-updates') },
    },
    {
      id: 'beadspec.privacy',
      kind: 'explain',
      title: 'Privacy: what BeadSpec+ sends',
      text: {
        manager: `BeadSpec+ sends no usage statistics and no crash reports. In its default state it opens no connection to the internet.

These parts use a connection after you choose them:

- checking for new versions, downloading a BeadSpec+ update and installing a tool
- an issue tracker that you connect
- Gas City packs, remote cities and chat connections
- projects on another computer

Remote pictures are not loaded. A click opens them in your browser.

Coding agents have connections of their own.`,
        developer: `BeadSpec+ sends no usage statistics and no crash reports. In its default state it opens no connection to the internet.

These parts use a connection after you choose them: version checks, downloading a BeadSpec+ update, tool installs, an issue tracker, Gas City pack registries, remote cities and Slack/Discord/GitHub services, pull requests in **Code changes** (through \`gh\`), and SSH projects.

Beads, Dolt, OpenSpec, Gas City and other tools send usage statistics by default. BeadSpec+ switches this off for each command it starts, with variables such as \`DO_NOT_TRACK=1\`. Your own settings stay unchanged, so commands in your own terminal still send them.

Remote pictures are not loaded. A click opens them in your browser.`,
      },
      keywords: ['telemetry', 'tracking', 'analytics', 'statistics', 'metrics', 'data', 'internet', 'network', 'offline', 'connection', 'crash report', 'do_not_track'],
      related: ['beadspec.new-versions', 'beadspec.tracker', 'beadspec.coding-agents'],
      source: { label: 'Privacy', url: guideLink('privacy') },
    },
    {
      id: 'beadspec.bd-missing',
      kind: 'error',
      title: '“bd CLI not found”',
      text: {
        manager: 'BeadSpec+ cannot find Beads, the tool behind the work list. Open Settings > Tools & Updates: it shows whether Beads is installed and offers to install it.',
        developer: `BeadSpec+ cannot find \`bd\`, or it is older than 1.3.

1. Settings > Tools & Updates shows what BeadSpec+ found, and can install it.
2. If \`bd\` works in a terminal but not here, enter its full path in Settings > Binary Paths.
3. For a WSL project, install it inside WSL. A copy in Windows is not used.`,
      },
      keywords: ['bd cli not found on path', 'not installed', 'command not found', 'setup'],
      related: ['beadspec.tools', 'beadspec.connection'],
      source: { label: 'Troubleshooting', url: guideLink('troubleshooting') },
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
      keywords: ['connection failed', 'cannot connect', 'project not connected', 'dolt'],
      related: ['beadspec.bd-missing', 'beads.old-database', 'beadspec.health'],
      commands: [{ command: 'bd list', does: 'Lists the issues, or says what is wrong.', changes: null }],
      source: { label: 'Troubleshooting', url: guideLink('troubleshooting') },
    },
    {
      id: 'beadspec.ssh',
      kind: 'error',
      title: 'The SSH connection does not work',
      text: {
        manager: `BeadSpec+ uses the SSH access that is set up on your computer. The message under **Test connection** describes the problem.

If it says that the SSH key of the computer is not confirmed yet, or that it has changed, show the message to the person who is responsible for that computer. Do not confirm anything that you cannot check.`,
        developer: `BeadSpec+ runs your own \`ssh\` with your keys and settings. It never asks for a password and never accepts a host key.

- **Key not confirmed yet**: run the command shown, compare the fingerprint, answer yes only if it is right, then test again.
- **Key has changed**: ask who runs the host before you remove the old key.
- **Sign-in refused**: load your key into the SSH agent, or name it in your SSH settings.

In Windows, BeadSpec+ uses the OpenSSH of Windows, not the one inside WSL.`,
      },
      keywords: ['host key', 'known_hosts', 'verification failed', 'permission denied', 'publickey', 'password', 'fingerprint', 'connection refused', 'timed out'],
      related: ['beadspec.projects', 'beadspec.connection'],
      source: { label: 'Projects and environments', url: guideLink('features/projects') },
    },
    {
      id: 'beadspec.not-updating',
      kind: 'error',
      title: 'Changes do not appear',
      text: {
        manager: 'Press Refresh at the top, or switch on Live mode. If something still looks old, the change may have been made on another computer and not shared yet.',
        developer: `1. Refresh, or switch on Live mode.
2. Look at Health: if it offers **Turn on live updates**, the project has no event journal yet. Switching it on changes the project settings.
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
        manager: 'The computer does not allow this installation. Send the shown message to the person who is responsible for your computer.',
        developer: `\`EACCES\` from npm means that its global folder belongs to the administrator. Do not use \`sudo\`. Better choices:

- a Node.js that is installed for your user, for example with a version manager
- a global folder of your own for npm, with its \`bin\` folder on your PATH

Then try again. Afterwards BeadSpec+ looks again whether the tool is there.`,
      },
      keywords: ['eacces', 'permission denied', 'npm error', 'exit code 243', 'sudo', 'operation was rejected'],
      related: ['beadspec.tools'],
      source: { label: 'npm: permission errors', url: 'https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally' },
    },
  ],
  terms: [
    { id: 'module', term: 'Module', also: ['switch', 'preset'], meaning: 'A part of BeadSpec+ that you can hide, such as OpenSpec or Gas City.' },
    { id: 'view', term: 'View', also: ['page', 'tab'], meaning: 'One of the pages in the bar at the top, such as Ready or Progress.' },
    { id: 'live-mode', term: 'Live mode', also: ['auto refresh'], meaning: 'BeadSpec+ looks for changes automatically while the window is visible.' },
  ],
} as const satisfies ProductHelp
