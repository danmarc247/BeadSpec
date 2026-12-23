// Own words, checked against `openspec` 2.4.2. OpenSpec is under the MIT licence; nothing is copied from it.
import type { ProductHelp } from '../types'

const DOCS = 'https://github.com/Fission-AI/OpenSpec/blob/main/docs'

export const OPENSPEC_HELP = {
  id: 'openspec',
  name: 'OpenSpec',
  summary: {
    manager: 'The plans: what should change and why, written down before it is built.',
    developer: 'Agreement before code: proposals, requirements and tasks as Markdown in `openspec/`.',
  },
  module: 'openspec',
  checked: { version: '2.4.2', date: '2026-12-23' },
  licence: 'MIT',
  source: { label: 'OpenSpec on GitHub', url: 'https://github.com/Fission-AI/OpenSpec' },
  topics: [
    {
      id: 'openspec.what',
      kind: 'explain',
      title: 'What is OpenSpec?',
      text: {
        manager: `OpenSpec keeps two things apart:

- **Specs** describe what the product should do today.
- **Changes** are plans for something new. Each one says why, what is included and how you can tell that it works.

When a plan is finished, its promises are added to the specs. Reading a plan early is the cheapest moment to change your mind.`,
        developer: `OpenSpec is a folder layout and a command, \`openspec\`, for agreeing on behaviour before writing code. Everything is Markdown in \`openspec/\`, so you review it like code.

\`specs/\` says what is true now. \`changes/\` holds proposals. Archiving a finished change merges its requirements into the specs.`,
      },
      keywords: ['specification', 'plan', 'spec-driven'],
      related: ['openspec.change', 'openspec.spec', 'openspec.requirement'],
      source: { label: 'OpenSpec concepts', url: `${DOCS}/concepts.md` },
    },
    {
      id: 'openspec.change',
      kind: 'explain',
      title: 'What is a change?',
      text: {
        manager: `A change is one plan. It has a proposal (why, and what is included), the requirements (the promises), sometimes a design, and a list of tasks.

Open a change to see where it stands and what the next step is. “Complete” means that all tasks are ticked, not that somebody tested the result.`,
        developer: `A change is a folder in \`openspec/changes/\`. \`proposal.md\` says why, \`design.md\` how, \`tasks.md\` lists the steps, and \`specs/\` holds the requirements it adds, changes or removes.

The status of a change only counts the ticks in \`tasks.md\`.`,
      },
      keywords: ['proposal', 'plan', 'design', 'tasks.md', 'status', 'draft', 'complete'],
      related: ['openspec.review', 'openspec.requirement', 'openspec.archive', 'openspec.import'],
      commands: [
        { command: 'openspec list', does: 'Lists the changes.', changes: null },
        { command: 'openspec show <change>', does: 'Prints one change.', changes: null },
        { command: 'openspec status --change <change>', does: 'Shows which documents are written.', changes: null },
      ],
    },
    {
      id: 'openspec.requirement',
      kind: 'explain',
      title: 'Requirements and scenarios',
      text: {
        manager: `A requirement is a promise about the product, for example: “The system rejects a reservation that overlaps another one for the same berth.”

A scenario is an example of it: when this happens, then that follows. If you cannot tell from the scenarios whether the promise is kept, ask for a better one.`,
        developer: `A requirement is one testable sentence with SHALL or MUST. Its scenarios are examples, written as WHEN and THEN, and each can become a test.

In a change, requirements work like a diff: they are added, modified, removed or renamed. The check insists on at least one scenario for each.`,
      },
      keywords: ['shall', 'must', 'when', 'then', 'acceptance criteria', 'promise', 'new', 'changed', 'removed'],
      related: ['openspec.review', 'openspec.validate'],
      source: { label: 'OpenSpec concepts', url: `${DOCS}/concepts.md` },
    },
    {
      id: 'openspec.spec',
      kind: 'explain',
      title: 'What is a spec?',
      text: {
        manager: 'A spec is the lasting description of one part of the product: everything that was promised and finished. Plans come and go; the specs stay. Look here when you want to know how something is supposed to work.',
        developer: 'A spec is a file in `openspec/specs/` with the requirements that hold for one part of the product. You do not edit it by hand: archiving a change updates it.',
      },
      keywords: ['specs', 'main spec', 'description'],
      related: ['openspec.change', 'openspec.archive'],
      commands: [{ command: 'openspec list --specs', does: 'Lists the specs.', changes: null }],
    },
    {
      id: 'openspec.review',
      kind: 'task',
      title: 'Review the requirements of a change',
      text: {
        manager: `1. Open **OpenSpec**, then the plan, then **Requirements**.
2. Read one requirement at a time with its examples.
3. Accept it, or write a comment if something is missing or wrong.

Your marks are kept in BeadSpec, to help you keep track. They are no official approval, and OpenSpec does not see them. If the text changes after you accepted it, BeadSpec tells you.`,
        developer: `1. Open **OpenSpec**, then the change, then **Requirements**.
2. Compare each requirement with the current spec.
3. Accept it, comment on it, or edit it.

Accepted marks and comments belong to BeadSpec. OpenSpec has no command to approve a change, so agree in your team where an approval is recorded. A merged pull request works well.`,
      },
      keywords: ['accept', 'approve', 'approval', 'comment', 'sign off'],
      related: ['openspec.requirement', 'openspec.validate'],
    },
    {
      id: 'openspec.validate',
      kind: 'explain',
      title: 'What does “valid” tell you?',
      text: {
        manager: 'The check looks at the form of a plan, for example whether every requirement has an example. It cannot tell whether the plan is sensible, built or agreed. A valid plan still needs a reader.',
        developer: 'The check looks at form only: sections, SHALL or MUST, and scenarios. It does not know whether the code meets a requirement or whether anybody agreed. “Validate” in BeadSpec runs the same check and changes nothing.',
      },
      keywords: ['check', 'validation', 'invalid', 'errors', 'passes'],
      related: ['openspec.invalid', 'openspec.review'],
      commands: [
        { command: 'openspec validate <change>', does: 'Checks one change.', changes: null },
        { command: 'openspec validate --all', does: 'Checks everything.', changes: null },
      ],
      source: { label: 'OpenSpec commands', url: `${DOCS}/cli.md` },
    },
    {
      id: 'openspec.import',
      kind: 'task',
      title: 'Turn a change into issues',
      text: {
        manager: `When a plan is agreed, its tasks can become issues that people take one by one. Open the plan and choose **Import to Beads** under “Linked issues”. BeadSpec does not ask whether the plan was agreed, so settle that first.

The tasks in the plan and the issues are two lists. If their numbers differ, ask why.`,
        developer: `Open the change and choose **Import to Beads** under “Linked issues”. BeadSpec makes an epic for the change and one issue for each open numbered task, with the label \`openspec:<change>\`.

From then on there are two lists, \`tasks.md\` and Beads. Give an issue that you add later the same label, so that it is counted with the change.`,
      },
      keywords: ['import', 'tasks', 'epic', 'create issues'],
      related: ['beads.epic', 'openspec.change', 'openspec.differences'],
    },
    {
      id: 'openspec.differences',
      kind: 'explain',
      title: 'When tasks and issues differ',
      text: {
        manager: `A plan has two lists that say what is done: its tasks, which are ticked, and the issues, which are closed. Sometimes they disagree. A task is ticked while its issue is still open, for example.

BeadSpec shows both facts and leaves the choice to you. Ask whoever did the work. If it is done, choose **Close issue**; you can undo that. If it is not, the tick has to go, and somebody has to remove it in the plan.`,
        developer: `BeadSpec ticks a task in \`tasks.md\` when all its issues are closed, except in SSH projects. It never removes a tick, because a person or an agent set it for a reason.

A tick on a task whose issue is still open is therefore shown in the overview of the change and in the issue. **Close issue** closes it like anywhere else, with undo. If the work is not done, remove the tick in \`tasks.md\` yourself.

BeadSpec also lists tasks that were rewritten, removed or that fit several issues. It cannot settle those for you.`,
      },
      keywords: ['drift', 'mismatch', 'ticked', 'checkbox', 'tasks.md', 'sync', 'disagree', 'out of sync'],
      related: ['openspec.import', 'openspec.change'],
    },
    {
      id: 'openspec.archive',
      kind: 'task',
      title: 'Finish and archive a change',
      text: {
        manager: `When everything in a plan is done, it is closed (OpenSpec calls this archived): its promises become part of the specs, and the plan moves out of the way. BeadSpec shows a preview first.

Closing a plan is not a release. It says that the plan is finished, not that users have the result.`,
        developer: `Open the change and choose **Preview archive**. BeadSpec shows what will change in the specs before it runs anything.

Archiving merges the requirements into \`openspec/specs/\` and moves the folder to \`openspec/changes/archive/\`. Both are plain files, so check the diff and commit it.`,
      },
      keywords: ['done', 'complete', 'close', 'finish', 'merge'],
      related: ['openspec.spec', 'openspec.validate'],
      commands: [{ command: 'openspec archive <change>', does: 'Finishes a change.', changes: 'Moves its folder and edits the specs.' }],
    },
    {
      id: 'openspec.new',
      kind: 'task',
      title: 'Start a new change',
      text: {
        manager: 'Choose **New change** in the OpenSpec view and give it a short name that says what gets better. Then write down why it is needed. A developer can add the design and the tasks.',
        developer: 'Choose **New change** in the OpenSpec view, or run the command. The name is lower case with hyphens, such as `add-berth-reservations`. In a project without OpenSpec, run `openspec init` first. It also offers to install instruction files for coding agents.',
      },
      keywords: ['create', 'proposal', 'init', 'propose'],
      related: ['openspec.change', 'openspec.requirement'],
      commands: [
        { command: 'openspec new change <name>', does: 'Starts a change.', changes: 'Adds a folder in `openspec/changes/`.' },
        { command: 'openspec init', does: 'Sets up OpenSpec here.', changes: 'Adds `openspec/` and the agent files you choose.' },
      ],
      source: { label: 'Getting started', url: `${DOCS}/getting-started.md` },
    },
    {
      id: 'openspec.invalid',
      kind: 'error',
      title: 'The check finds problems',
      text: {
        manager: 'The plan has a gap in its form, for example a requirement without an example. Open the plan: the problem is listed under “Checks”, often with a button that shows the place. Whoever wrote the plan can fix it.',
        developer: `Open the change: “Checks” lists each problem, often with a button that shows the place. The usual causes:

- A requirement without a scenario. Add \`#### Scenario:\` with WHEN and THEN.
- A requirement without SHALL or MUST.
- A change without any requirements in \`specs/\`.`,
      },
      keywords: ['must include at least one scenario', 'must have at least one scenario', 'must contain shall or must', 'must have at least one delta', 'validation failed'],
      related: ['openspec.validate', 'openspec.requirement'],
      commands: [{ command: 'openspec validate <change> --strict', does: 'Checks it with the strict rules.', changes: null }],
    },
  ],
  terms: [
    { id: 'change', term: 'Change', also: ['plan', 'proposal'], meaning: { manager: 'One plan, written down before it is built.', developer: 'One proposed improvement: a folder with the reason, the design, the tasks and the requirements it adds or alters.' } },
    { id: 'proposal', term: 'Proposal', also: ['why'], meaning: 'The document that opens a change. It says why, and what is included.' },
    { id: 'requirement', term: 'Requirement', also: ['promise'], meaning: 'One sentence about what the product must do, written so that it can be checked.' },
    { id: 'scenario', term: 'Scenario', also: ['example'], meaning: 'An example that shows exactly what a requirement means.' },
    { id: 'spec', term: 'Spec', also: ['specification'], meaning: 'The lasting description of one part of the product. Finished changes update it.' },
    { id: 'archive', term: 'Archive', also: ['finish'], meaning: 'To finish a change: its requirements go into the specs and it moves out of the way.' },
  ],
} as const satisfies ProductHelp
