// Own words, checked against `bd` 1.4.1. Beads is under the MIT licence; nothing is copied from it.
import type { ProductHelp } from '../types'

const DOCS = 'https://beads.gascity.com'

export const BEADS_HELP = {
  id: 'beads',
  name: 'Beads',
  summary: {
    manager: 'The work list: who has what, and what waits for what.',
    developer: 'A work list that lives with the project. Its command is `bd`.',
  },
  module: null,
  checked: { version: '1.4.1', date: '2026-12-23' },
  licence: 'MIT',
  source: { label: 'Beads documentation', url: `${DOCS}/` },
  topics: [
    {
      id: 'beads.what',
      kind: 'explain',
      title: 'What is Beads?',
      text: {
        manager: `Beads keeps the work list of a project. Each piece of work is an issue with a state, a priority and an owner. Beads itself calls it a bead.

What makes it useful is the links: Beads knows which issue waits for which, so it can say what can start now. People and AI agents use the same list.`,
        developer: `Beads is an issue tracker that lives with the project. The data is in a Dolt database in \`.beads/\`, which Git ignores. You, your scripts and coding agents all use the same command, \`bd\`.

An issue, or bead, has links to the issues it waits for. From these Beads works out what is ready to start.`,
      },
      keywords: ['bd', 'issue tracker', 'ticket', 'dolt', 'database'],
      related: ['beads.ready', 'beads.blocked', 'beads.decision', 'beadspec.what'],
    },
    {
      id: 'beads.ready',
      kind: 'explain',
      title: 'What does “ready” mean?',
      text: {
        manager: `An issue is ready when it is open and no unfinished issue blocks it. Work on it can start today.

“Open” alone does not mean that: an open issue may still wait for another one. Ready is about order, not importance, so you still decide what comes first.`,
        developer: `An issue is ready when it is open and has no active blocker. Beads works this out from the links, so nobody has to keep a “next” column.

Issues that are in progress, blocked or deferred are not ready. The order says what can start, not what matters most.`,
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

- It waits for another issue. It is freed by itself when that one closes.
- Someone set it to blocked by hand, for example because of a supplier. It stays blocked until a person changes it.

To get things moving, look at what blocks it, and first at a blocker that has no owner.`,
        developer: `An issue is blocked in one of two ways:

- **By a link.** It depends on an issue that is not closed. Its own status can still say “open”. It becomes ready when the last blocker closes.
- **By hand.** Its status is set to “blocked”. It stays that way until someone changes it.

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
      text: 'P0 is the most urgent and P4 the least. The priority says how much something matters. It does not change what can start: a P0 issue that waits for a P3 issue is still blocked.',
      keywords: ['urgent', 'important', 'p0', 'p1', 'p2', 'p3', 'p4'],
      related: ['beads.ready'],
    },
    {
      id: 'beads.epic',
      kind: 'explain',
      title: 'What is an epic?',
      text: {
        manager: 'An epic is an issue that groups other issues, for example all the work of one plan. Open it to see how many of its parts are closed.',
        developer: 'An epic is an issue whose type is “epic” and which has child issues. When you import an OpenSpec change, BeadSpec makes one epic for the change and one child for each open task.',
      },
      keywords: ['group', 'parent', 'children', 'child'],
      related: ['openspec.import', 'beads.what'],
    },
    {
      id: 'beads.decision',
      kind: 'explain',
      title: 'Decisions that wait for a person',
      text: {
        manager: `Some issues are a question that only a person can answer. They are counted as “decisions” at the top of the window. Until somebody answers, the work behind them stands still.

Answering adds your text as a comment **and closes the issue**. If you only want to discuss it, open the issue and write a comment instead.`,
        developer: `An issue with the label \`human\` waits for a person. BeadSpec counts them as “decisions” at the top of the window. Agents use this to ask instead of guessing.

An answer is stored as a comment **and closes the issue**. To discuss without closing, write a normal comment.`,
      },
      keywords: ['human', 'question', 'answer', 'needs you', 'approve', 'approval'],
      related: ['beadspec.answer-decision', 'beads.blocked'],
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
        manager: `Whoever starts an issue claims it: they become its owner and it goes to “in progress”. That way two people, or two agents, do not do the same work.

Closed means that whoever did the work says it is finished. It does not mean that somebody checked or approved it. A closed issue can be opened again.`,
        developer: `Claiming sets the owner and “in progress” in one step, so two workers cannot take the same issue from the same database.

Closing an issue means “finished, says whoever did it”. It is no review. Beads keeps every version of an issue, and you can reopen one.`,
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
        manager: 'A formula is a recipe for work that comes back, such as a release. Using it creates all its issues in the right order. You find formulas under Health.',
        developer: 'A formula is a workflow template with steps, variables and dependencies. Pouring it creates real issues in your project. Health > Formulas lists them and asks before it pours one.',
      },
      keywords: ['template', 'recipe', 'workflow', 'pour', 'molecule'],
      related: ['beadspec.health', 'gas-city.orders'],
      commands: [
        { command: 'bd formula list', does: 'Lists the formulas.', changes: null },
        { command: 'bd mol pour <formula>', does: 'Creates its issues.', changes: 'Adds issues to the project.' },
      ],
      source: { label: 'Formulas', url: `${DOCS}/workflows/formulas` },
    },
    {
      id: 'beads.start',
      kind: 'task',
      title: 'Start a project with Beads',
      text: {
        manager: `A project gets its work list once, in a terminal. Ask a developer to run \`bd init\` in the project folder. After that, choose the folder with the project button at the top left.`,
        developer: `1. Open a terminal in the project folder.
2. Run \`bd init\`. By default it makes a Git commit with settings, Git hooks and instructions for agents, and sets \`core.hooksPath\`. To try it without that, use the second command below.
3. In BeadSpec, open the folder with the project button at the top left.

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
      id: 'beads.close-refused',
      kind: 'error',
      title: 'An issue cannot be closed',
      text: {
        manager: `The message says “blocked by open issues” and names them. Beads refuses to close an issue while another one that it waits for is still open.

Close the named issues first. If the link is wrong, ask a developer to remove it.`,
        developer: `The message is “cannot close blocked issue” or “blocked by open issues” with their ids. An issue that depends on an open one cannot be closed.

Close the blockers first, or remove the link if it is wrong. \`--force\` closes it anyway. This is a guard, not a lock.`,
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
        manager: 'After an update, Beads may refuse to open a project until its database has been converted. The conversion cannot be undone, so ask the developer who looks after the project.',
        developer: `A newer \`bd\` does not change an old database without your consent. Until then it refuses to work, also for reading.

Make a copy of the project first. Then run the command below. It goes one way: older \`bd\` versions cannot open the result. If several people share the database, only one of them should run it.`,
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
    { id: 'blocked', term: 'Blocked', also: ['stuck', 'waiting'], meaning: 'Cannot go on yet, because of another issue or because someone set it so by hand.' },
    { id: 'claim', term: 'Claim', also: ['take', 'assign', 'in progress'], meaning: 'To take an issue: you become its owner and it goes to “in progress”, in one step.' },
    { id: 'epic', term: 'Epic', also: ['group', 'parent'], meaning: 'An issue that groups other issues.' },
    { id: 'decision', term: 'Decision', also: ['human', 'question'], meaning: { manager: 'An issue that waits for an answer from a person.', developer: 'An issue with the label `human`. It waits for an answer from a person.' } },
    { id: 'priority', term: 'Priority', also: ['P0', 'P4', 'urgent'], meaning: 'How much an issue matters, from P0 (most urgent) to P4 (least).' },
    { id: 'label', term: 'Label', also: ['tag'], meaning: { manager: 'A word attached to an issue, to find it again.', developer: 'A word attached to an issue. BeadSpec splits it at the first colon, so `openspec:add-login` belongs to the group “openspec”.' } },
  ],
} as const satisfies ProductHelp
