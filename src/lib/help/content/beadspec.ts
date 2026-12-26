import { guideLink } from '../../guideLink'
import { GAPS, toolFacts } from '../../toolFacts'
import { wordingFor, type HelpAudience, type ProductHelp } from '../types'

const together = (audience: HelpAudience) => [
  'Beads stores issues and OpenSpec stores plans. When one changes, check whether you need to update the other.',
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
      text: {
        manager: `Use BeadSpec+ to see what your team plans to do, who is working on it and where a decision is holding things up.

Open **Progress** to check a plan. Select an issue to see who owns it and what it blocks. **Needs you** collects questions and decisions. **Ready** lists work that can start now.

Your team can use Beads on its own. OpenSpec adds written plans, and Gas City lets you follow work assigned to coding agents.`,
        developer: `BeadSpec+ lets you read and edit Beads issues alongside their plans, dependencies and commit history.

Start in **Ready** to pick an unblocked issue. Open it to see the work it blocks. If the project uses OpenSpec, follow the link to the original task. **Needs you** collects questions and decisions from the project.

Beads stores the issues. OpenSpec keeps plans in the repository. BeadSpec+ keeps settings, drafts and review notes on your computer. Gas City and GitNexus are optional.`,
      },
      keywords: ['start', 'overview', 'introduction', 'about'],
      related: ['beadspec.software-factory', 'beads.what', 'openspec.what', 'gas-city.what', 'gitnexus.what', 'beadspec.modules'],
    },
    {
      id: 'beadspec.software-factory',
      kind: 'explain',
      title: 'What is a software factory, and why use one?',
      text: {
        manager: `A **software factory** is a routine a team follows to take a request from a written plan through implementation and review.

Suppose a customer asks for a receipt by email. The team writes down what the receipt should include, creates issues for the work and agrees on how to check the result. A person or a coding agent can then pick up each issue.

Open **Progress** to see how much is done. Check **Needs you** for unanswered questions. A closed issue still needs whatever review your team agreed on.`,
        developer: `A **software factory** is a repeatable process for planning, implementing and checking a change.

For example, write the requirements for an email receipt in OpenSpec. Import its tasks into Beads and record which tasks depend on others. Pick an issue in **Ready** or send it to a Gas City agent. Review the code and run the tests before accepting the change.

The plan and issues give the next person or agent the context to continue. Your team chooses which steps to automate.`,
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
        manager: `Open **All** and choose an issue to read its details. If the sidebar groups your views under **Work**, open that first.

The list initially shows open issues and work in progress. To find a closed issue, include **Closed** in the status filter and clear any other filters.`,
        developer: `Open **All** to search, filter or group issues. If the sidebar shows **Work**, look for **All** there. Select an issue to preview it and press Enter to keep its tab open.

The initial status filter includes open and in-progress issues. Check the filters if a search misses an issue.`,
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
        manager: `A dot marks an issue or plan that changed since you last opened it. The text beside the dot explains the change. Edits you make in BeadSpec+ get no dot.

Open the item to clear its dot. **Mark all as seen** clears every dot, and you can undo it. **Progress** summarizes work added, started or finished since your last visit.`,
        developer: `A dot marks a status change, new comment or text edit since you last opened an issue or plan. Edits from \`bd\` and agents count. Your own edits in BeadSpec+ and changes to priority, labels or assignee do not.

BeadSpec+ stores these marks locally and shares them across worktrees. Open an item to clear its dot, or choose **Mark all as seen**. You can undo that action.`,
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
      text: `**Focus** lists issues assigned to you. If an issue is missing, compare its assignee with **Settings > Your view > Your name**. The spelling must match.`,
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
        manager: `**Progress** counts completed items in each plan. A plan at 50% has half its items done. The remaining items may take more or less time.

Check **Stuck** first. Those items need a decision or a fix. **Waiting for its turn** means an earlier task still needs to finish.

Choose a period from one hour to 30 days to see recent work. Open **How this is counted** for the calculation.`,
        developer: `**Progress** compares closed Beads issues with checked tasks in \`tasks.md\`. When the two disagree, it uses the lower figure and rounds percentages down.

Choose a period from one hour to 30 days. Estimates count active hours, meaning hours in which at least one item finished.

**Waiting for its turn** means an unfinished dependency. **Stuck** needs attention. Open **How this is counted** for details.`,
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
        manager: `Open **Costs** to see how much agents have spent on each plan or issue. Look for work that has stopped progressing but still incurs charges. Compare the estimates with your provider’s bill.`,
        developer: `**Costs** combines Gas City estimates from \`gc costs\` with optional usage data from Claude, Codex and OpenCode. Local logs in \`~/.claude\`, \`~/.codex\` and OpenCode are off by default. The usage reader skips prompt text.

Compare cost per completed issue, spending on blocked work and prompt cache reuse. Check your provider’s bill for actual charges.`,
      },
      keywords: ['cost', 'tokens', 'spend', 'budget', 'efficiency', 'cache', 'quick wins', 'abandoned', 'local logs', 'claude', 'codex', 'opencode'],
      related: ['beadspec.modules', 'gas-city.what', 'beadspec.privacy'],
      source: { label: 'Cost Analysis', url: guideLink('features/cost-analysis') },
    },
    {
      id: 'beadspec.web-companion',
      kind: 'explain',
      title: 'Open BeadSpec+ in a browser',
      text: {
        manager: `Open the private link from the person running BeadSpec+ to view projects in your browser. A reader link lets you inspect issues. Keep the link private because it contains your access key.

With an editor link you can create issues, change their status, priority, assignee or labels, edit text, comment and answer questions in **Needs you**. The host chooses which projects you can edit.

On a phone, tap **More → Search issues and actions**. When you open an issue from a list, use your browser’s **Back** button to return to your place and **Forward** to reopen it.`,
        developer: `Start **Web View** in **Settings > Environments & Web View** or run \`beadspec --server --port 7788 --project /path/to/repo\`. Use \`--projects-in\` to discover projects in a directory. The server listens on \`127.0.0.1\`. For remote access, use SSH port forwarding or Tailscale Serve.

Reader links are read-only. Pair \`--write-project\` with \`--write-token-file\` for a separate editor link. Editors can create and update individual issues, comment and answer questions in **Needs you**. Agent approvals require access to the city root. Keep both links private.

On a narrow screen, **Back** returns to the filtered issue list and **Forward** reopens the detail in the same project. **Disconnect** clears the tab’s token and query cache. Drafts and preferences can remain on the device.`,
      },
      keywords: ['web', 'companion', 'server', 'cli', 'headless', '--write-project', '--write-token-file', '--projects-in', 'editor link', 'reader link', 'tailscale', 'ssh', 'tunnel', 'multi-project', 'loopback', 'browser', 'phone', 'portrait', 'back', '--server'],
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
        manager: `In **Settings > Your view**, choose **For project managers** to hide code views. Use the switches to show only the parts you need. You can also right-click a tab and choose **Hide this tab**.

Hiding a tab leaves your data intact. Restore it in **Your view** or use the command palette to open a hidden view. If you hide **Needs you**, the bell still shows how many items need attention.`,
        developer: `Choose a preset in **Settings > Your view**, then adjust individual tools and tabs. **For project managers** hides Git and code views. Help follows your last preset.

Right-click a tab or press Shift+F10 to hide it. The command palette can reopen individual views and Health tabs. Restore hidden issue tabs or entire modules in **Your view**. Installed tools and files stay in place.

If you hide **Needs you**, the bell still shows the waiting count.`,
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
        manager: `Open **Ready** to see which issues can start. P0 is the highest priority. Check the assignee before picking an issue so two people do not start the same work.

If the list is empty, check the filters and look in **Progress** for blocked work.`,
        developer: `Open **Ready** to find issues with no open blockers. Start with P0, check the assignee and claim an available issue with \`bd\`. You can also set its status to **In progress** in the issue panel.`,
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
      text: `Setup helps you choose a view, open a project, check installed tools and select optional features. You can skip a step and resume later.

Open **Settings > Your view** or search for **Set up BeadSpec+** in the command palette to pick up where you left off. Review each installation command before you run it.`,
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
        manager: `BeadSpec+ sends no usage statistics or crash reports. You can work on a local project offline.

Checking for updates, installing tools, connecting an issue tracker or opening a remote project uses the network. Gas City also connects to services you choose, such as chat channels and pack registries. Coding agents use their own connections.

Remote images open in your browser only when you click them.`,
        developer: `BeadSpec+ sends no usage statistics or crash reports. For commands it launches, it sets variables such as \`DO_NOT_TRACK=1\` to disable supported telemetry. Your terminal settings stay unchanged.

Network activity depends on the features you use. These include updates, tool installation, trackers, SSH, pull requests via \`gh\`, Gas City registries, remote cities and chat services. Coding agents and third-party tools control their own connections.

Remote images open in your browser only when you click them.`,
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
        manager: `Open **Health** and check the connection message. Select the project again in the top left. If it still fails, share the message with the person who manages the project.`,
        developer: `Check the connection message in **Health**.

1. Confirm that \`bd\` 1.3 or later is installed where the project lives.
2. Run \`bd list\` in the project folder and read any error.
3. If you recently updated \`bd\`, check whether the database needs a migration.

After fixing the problem, select the project again.`,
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
