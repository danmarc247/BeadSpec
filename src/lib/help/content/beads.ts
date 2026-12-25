// Own words, checked against `bd` 1.4.1. Beads is under the MIT licence; nothing is copied from it.
import { aboutTool, toolFacts } from '../../toolFacts'
import type { ProductHelp } from '../types'

const DOCS = 'https://beads.gascity.com'

export const BEADS_HELP = {
  id: 'beads',
  name: 'Beads',
  summary: toolFacts('beads').summary,
  module: null,
  checked: { version: '1.4.1', date: '2026-12-23' },
  licence: 'MIT',
  source: { label: 'Beads documentation', url: `${DOCS}/` },
  topics: [
    {
      id: 'beads.what',
      kind: 'explain',
      title: 'What is Beads?',
      text: aboutTool('beads'),
      keywords: ['bd', 'issue tracker', 'ticket', 'dolt', 'database'],
      related: ['beads.ready', 'beads.blocked', 'beads.decision', 'beadspec.what'],
    },
    {
      id: 'beads.ready',
      kind: 'explain',
      title: 'What does “ready” mean?',
      text: {
        manager: `An issue is ready when it is open and no unfinished issue blocks it. Work on it can start today.

An open issue is not always ready, because it may still wait for another one. “Ready” does not say how important an issue is, so you still decide what comes first.`,
        developer: `An issue is ready when it is open and has no active blocker. Beads works this out from the links, so a “next” column is not needed.

Issues that are in progress, blocked or deferred are not ready. Being ready says that an issue can start. It does not say how important it is.`,
      },
      keywords: ['start', 'next', 'available', 'unblocked'],
      related: ['beads.blocked', 'beads.priority', 'beadspec.find-ready'],
      commands: [
        { command: 'bd ready', does: 'Lists what can start.', changes: null },
        { command: 'bd ready --explain', does: 'Gives the reasons.', changes: null },
      ],
      source: { label: 'Issues and dependencies', url: `${DOCS}/core-concepts/issues` },
    },
    {
      id: 'beads.blocked',
      kind: 'explain',
      title: 'What does “blocked” mean?',
      text: {
        manager: `A blocked issue cannot go on yet. There are two reasons:

- It waits for another issue. It becomes ready when that one is closed.
- It was set to blocked by hand, for example because of a supplier. It stays blocked until that is changed by hand.

To unblock it, look at the issues that block it. Start with those that have no owner.`,
        developer: `An issue is blocked in one of two ways:

- **By a link.** It depends on an issue that is not closed. Its own status can still say “open”. It becomes ready when the last blocker closes.
- **By hand.** Its status is set to “blocked”. It stays that way until it is changed by hand.

Open the issue and look at its Dependencies tab to see the chain.`,
      },
      keywords: ['stuck', 'waiting', 'dependency', 'depends', 'blocker'],
      related: ['beads.ready', 'beads.close-refused'],
      commands: [
        { command: 'bd blocked', does: 'Lists blocked issues.', changes: null },
        { command: 'bd dep tree <id>', does: 'Shows what an issue waits for.', changes: null },
        { command: 'bd dep add <id> <blocker>', does: 'Makes one issue wait for another.', changes: 'Adds a link.' },
      ],
      source: { label: 'Dependencies and gates', url: `${DOCS}/core-concepts/dependencies` },
    },
    {
      id: 'beads.priority',
      kind: 'explain',
      title: 'Priorities P0 to P4',
      text: 'P0 is the most urgent and P4 the least. The priority says how important an issue is. It does not change what can start: a P0 issue that waits for a P3 issue is still blocked.',
      keywords: ['urgent', 'important', 'p0', 'p1', 'p2', 'p3', 'p4'],
      related: ['beads.ready'],
    },
    {
      id: 'beads.epic',
      kind: 'explain',
      title: 'What is an epic?',
      text: {
        manager: 'An epic is an issue that groups other issues, for example all the work of one plan. Open it to see how many of its parts are closed.',
        developer: 'An epic is an issue whose type is “epic” and which has child issues. When you import an OpenSpec change, BeadSpec+ makes one epic for the change and one child for each open task.',
      },
      keywords: ['group', 'parent', 'children', 'child'],
      related: ['openspec.import', 'beads.what'],
    },
    {
      id: 'beads.decision',
      kind: 'explain',
      title: 'Decisions that wait for a person',
      text: {
        manager: `Some issues are a question that only a person can answer. **Needs you** lists them. The work that depends on them cannot continue until they are answered.

Your answer is added as a comment. You choose whether it also closes the issue, or whether work on it goes on.`,
        developer: `An issue with the label \`human\` waits for a person. **Needs you** lists them. Agents use this label to ask a question.

An answer is stored as a comment. **Answer and close** also closes the issue, like \`bd human respond\`. **Answer and hand back** removes the label and keeps the issue open.`,
      },
      keywords: ['human', 'question', 'answer', 'needs you', 'approve', 'approval'],
      related: ['beadspec.needs-you', 'beadspec.answer-decision', 'beads.blocked'],
      commands: [
        { command: 'bd human list', does: 'Lists the questions.', changes: null },
        { command: 'bd human respond <id> "<answer>"', does: 'Answers one.', changes: 'Adds a comment and closes the issue.' },
        { command: 'bd human dismiss <id>', does: 'Closes one without an answer.', changes: 'Closes the issue.' },
      ],
    },
    {
      id: 'beads.claim',
      kind: 'explain',
      title: 'Taking and closing work',
      text: {
        manager: `An issue is claimed before the work on it starts. Claiming sets its owner and changes it to “in progress”. This keeps two people, or two agents, from doing the same work.

“Closed” means that the work was reported as finished. It may not have been checked or approved. A closed issue can be opened again.`,
        developer: `Claiming sets the owner and “in progress” in one step, so two workers cannot take the same issue from the same database.

Closing an issue reports the work as finished. It does not replace a review. Beads keeps every version of an issue, and you can reopen one.`,
      },
      keywords: ['assign', 'owner', 'in progress', 'done', 'finish', 'closed', 'reopen', 'history'],
      related: ['beads.close-refused', 'beads.ready'],
      commands: [
        { command: 'bd update <id> --claim', does: 'Takes an issue.', changes: 'Sets owner and status.' },
        { command: 'bd close <id> --reason "<text>"', does: 'Finishes it.', changes: 'Sets it to closed.' },
        { command: 'bd reopen <id>', does: 'Undoes a close.', changes: 'Sets it to open.' },
        { command: 'bd history <id>', does: 'Lists all versions.', changes: null },
      ],
    },
    {
      id: 'beads.formulas',
      kind: 'explain',
      title: 'Formulas: work from a template',
      text: {
        manager: 'A formula is a template for work that is repeated, such as a release. Starting it creates all its issues in the right order. Under Health > Formulas you fill in the values, such as a version, and see the issues before they are created.',
        developer: 'A formula is a workflow template with steps, variables and dependencies. Pouring it creates real issues in your project. Health > Formulas asks for the variables, checks them, and shows a dry run before it pours one.',
      },
      keywords: ['template', 'recipe', 'workflow', 'pour', 'molecule'],
      related: ['beadspec.health', 'gas-city.orders'],
      commands: [
        { command: 'bd formula list', does: 'Lists the formulas.', changes: null },
        { command: 'bd mol pour <formula> --var <name>=<value> --dry-run', does: 'Lists the issues it would create.', changes: null },
        { command: 'bd mol pour <formula>', does: 'Creates its issues.', changes: 'Adds issues to the project.' },
      ],
      source: { label: 'Formulas', url: `${DOCS}/workflows/formulas` },
    },
    {
      id: 'beads.start',
      kind: 'task',
      title: 'Start a project with Beads',
      text: {
        manager: `The work list of a project is set up once. Ask a developer to run \`bd init\` in the project folder. After that, choose the folder with the project button at the top left.`,
        developer: `1. Open a terminal in the project folder.
2. Run \`bd init\`. By default it makes a Git commit with settings, Git hooks and instructions for agents, and sets \`core.hooksPath\`. To try it without that, use the second command below.
3. In BeadSpec+, open the folder with the project button at the top left.

The issues themselves stay out of Git. \`bd dolt push\` shares them when a Dolt remote is set up.`,
      },
      keywords: ['init', 'new project', 'set up', 'setup', 'hooks'],
      related: ['beadspec.projects', 'beads.what'],
      commands: [
        { command: 'bd init', does: 'Sets up Beads here.', changes: 'Adds `.beads/`, hooks and agent files, and makes a commit.' },
        { command: 'bd init --stealth --skip-agents', does: 'Sets it up for you only.', changes: 'Adds `.beads/`, without a commit.' },
        { command: 'bd dolt push', does: 'Shares the issues.', changes: 'Sends them to the Dolt remote.' },
        { command: 'bd dolt pull', does: 'Gets the issues of others.', changes: 'Updates your database.' },
      ],
      source: { label: 'Quick start', url: `${DOCS}/getting-started/quickstart` },
    },
    {
      id: 'beads.dolt-sync',
      kind: 'explain',
      title: 'What is Dolt and how does syncing work?',
      text: {
        manager: `Dolt is the local notebook that stores every issue, comment and change history for a project. Your edits are saved on your computer straight away.

Syncing only matters when a team shares one remote copy. **Pull** downloads updates that other people made. **Push** sends your saved updates out so teammates can see them. BeadSpec+ always asks before it pulls or pushes.`,
        developer: `Dolt is a version-controlled SQL database (like Git, but for structured issue tables) inside \`.beads/\`. Keeping issues in Dolt instead of Git lets you switch code branches without clobbering task state.

Working solo on one machine requires no sync — edits save locally right away. When a Dolt remote is configured across machines or teammates, \`bd dolt pull\` fetches their updates and \`bd dolt push\` publishes yours. BeadSpec+ never syncs silently; it always previews the command and asks first.`,
      },
      keywords: ['dolt', 'sync', 'pull', 'push', 'remote', 'database', 'share', 'team'],
      related: ['beads.what', 'beads.start', 'beadspec.not-updating'],
      commands: [
        { command: 'bd dolt pull', does: 'Downloads teammates’ latest issue updates into your local database.', changes: 'Updates your local Dolt database.' },
        { command: 'bd dolt push', does: 'Shares your local issue changes with the configured Dolt remote.', changes: 'Sends commits to the Dolt remote.' },
      ],
    },
    {
      id: 'beads.close-refused',
      kind: 'error',
      title: 'An issue cannot be closed',
      text: {
        manager: `The message says “blocked by open issues” and names them. Beads refuses to close an issue while another one that it waits for is still open.

Close the named issues first. If the link is wrong, ask a developer to remove it.`,
        developer: `The message is “cannot close blocked issue” or “blocked by open issues” with their ids. An issue that depends on an open one cannot be closed.

Close the blockers first, or remove the link if it is wrong. \`--force\` closes it anyway.`,
      },
      keywords: ['cannot close blocked issue', 'blocked by open issues', 'refuses', 'close fails'],
      related: ['beads.blocked', 'beads.claim'],
      commands: [
        { command: 'bd show <id>', does: 'Shows the issue and its links.', changes: null },
        { command: 'bd close <id> --force', does: 'Closes it in spite of blockers.', changes: 'Sets it to closed.' },
      ],
    },
    {
      id: 'beads.old-database',
      kind: 'error',
      title: 'The database is from an older version',
      text: {
        manager: 'After an update, Beads may refuse to open a project until its database has been converted. The conversion cannot be undone, so ask the developer who is responsible for the project.',
        developer: `A newer \`bd\` does not change an old database without your consent. Until then it refuses to work, also for reading.

Make a copy of the project first. Then run the command below. The conversion cannot be undone, and older \`bd\` versions cannot open the result. If several people share the database, only one of them should run it.`,
      },
      keywords: ['schema', 'migration', 'migrate', 'upgrade', 'refuses', 'pending'],
      related: ['beadspec.connection'],
      commands: [{ command: 'bd migrate schema', does: 'Converts the database.', changes: 'Cannot be undone.' }],
      source: { label: 'Upgrading Beads', url: `${DOCS}/getting-started/upgrading` },
    },
  ],
  terms: [
    { id: 'bead', term: 'Issue', also: ['bead', 'task', 'ticket', 'item'], meaning: 'One piece of work with a state, a priority and links to the work it waits for. Beads calls it a bead.' },
    { id: 'ready', term: 'Ready', also: ['available'], meaning: 'Open, and not waiting for any unfinished issue. Work can start.' },
    { id: 'blocked', term: 'Blocked', also: ['stuck', 'waiting'], meaning: 'Cannot go on yet, because of another issue or because it was set to blocked by hand.' },
    { id: 'claim', term: 'Claim', also: ['take', 'assign', 'in progress'], meaning: 'To take an issue: you become its owner and it goes to “in progress”, in one step.' },
    { id: 'epic', term: 'Epic', also: ['group', 'parent'], meaning: 'An issue that groups other issues.' },
    { id: 'dolt', term: 'Dolt', also: ['dolt sync', 'remote database'], meaning: { manager: 'The local database that keeps a project’s issues and history, and can pull or push updates with teammates.', developer: 'Version-controlled SQL database (Git for tables) inside .beads/ that stores issues separately from code branches and syncs via bd dolt pull and push.' } },
    { id: 'decision', term: 'Decision', also: ['human', 'question'], meaning: { manager: 'An issue that waits for an answer from a person.', developer: 'An issue with the label `human`. It waits for an answer from a person.' } },
    { id: 'priority', term: 'Priority', also: ['P0', 'P4', 'urgent'], meaning: 'How important an issue is, from P0 (most urgent) to P4 (least).' },
    { id: 'label', term: 'Label', also: ['tag'], meaning: { manager: 'A word attached to an issue, used to group and find issues.', developer: 'A word attached to an issue. BeadSpec+ splits it at the first colon, so `openspec:add-login` belongs to the group “openspec”.' } },
  ],
} as const satisfies ProductHelp
