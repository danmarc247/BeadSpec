// Own words, checked against `openspec` 2.4.2. OpenSpec is under the MIT licence; nothing is copied from it.
import { aboutTool, TOOL_SITES, toolFacts } from '../../toolFacts'
import type { ProductHelp } from '../types'

const DOCS = 'https://github.com/Fission-AI/OpenSpec/blob/main/docs'

export const OPENSPEC_HELP = {
  id: 'openspec',
  name: 'OpenSpec',
  summary: toolFacts('openspec').summary,
  module: 'openspec',
  checked: { version: '2.4.2', date: '2026-12-23' },
  licence: 'MIT',
  source: TOOL_SITES.openspec,
  topics: [
    {
      id: 'openspec.what',
      kind: 'explain',
      title: 'What is OpenSpec?',
      text: aboutTool('openspec'),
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

Open a change to see where it stands and what the next step is. “Complete” means that all tasks are ticked. The result may not have been tested.`,
        developer: `A change is a folder in \`openspec/changes/\`. \`proposal.md\` says why, \`design.md\` how, \`tasks.md\` lists the steps, and \`specs/\` holds the requirements it adds, changes or removes.

The status of a change only counts the ticks in \`tasks.md\`. A custom workflow can name other task files. All of them are then counted, and imported to Beads.`,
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
        manager: 'A spec is the lasting description of one part of the product: everything that was promised and finished. Plans are closed, and the specs stay. They describe how the product is supposed to work.',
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

Your marks are kept in BeadSpec+, to help you keep track. They are not an official approval, and they are not stored in OpenSpec. If the text changes after you accepted it, BeadSpec+ tells you.`,
        developer: `1. Open **OpenSpec**, then the change, then **Requirements**.
2. Compare each requirement with the current spec.
3. Accept it, comment on it, or edit it.

Accepted marks and comments belong to BeadSpec+. OpenSpec has no command to approve a change, so agree in your team where an approval is recorded. A merged pull request works well.`,
      },
      keywords: ['accept', 'approve', 'approval', 'comment', 'sign off'],
      related: ['openspec.requirement', 'openspec.validate'],
    },
    {
      id: 'openspec.store',
      kind: 'explain',
      title: 'What is a store?',
      text: {
        manager: `A store is a separate folder with changes and specs that several projects share. If a project uses one, BeadSpec+ shows the plans from there, and the name of the store is above the list.

Under **OpenSpec tools**, **Stores and worksets**, you can work in another store and return to the files of the project. New changes and edits go to the store that is named in the dialog.`,
        developer: `A store is a separate OpenSpec folder, registered on this computer under a name. A project uses it when \`openspec/config.yaml\` has the key \`store\` and the project has no changes or specs of its own.

BeadSpec+ asks OpenSpec which folder applies. Under **OpenSpec tools**, **Stores and worksets**, you can choose another registered store for this project. This is what \`--store\` does on the command line, and it does not change the project. A workset is a saved group of folders that open together in an editor.`,
      },
      keywords: ['stores', 'shared', 'workset', 'worksets', 'several projects', 'register', '--store', 'editor'],
      related: ['openspec.change', 'openspec.spec'],
      commands: [
        { command: 'openspec store list', does: 'Lists the stores on this computer.', changes: null },
        { command: 'openspec list --store <id>', does: 'Lists the changes in a store.', changes: null },
        { command: 'openspec workset list', does: 'Lists the worksets.', changes: null },
      ],
      source: { label: 'OpenSpec commands', url: `${DOCS}/cli.md` },
    },
    {
      id: 'openspec.validate',
      kind: 'explain',
      title: 'What does “valid” mean?',
      text: {
        manager: 'The check looks at the form of a plan, for example whether every requirement has an example. It does not check whether the plan is sensible, built or agreed. A valid plan still has to be read.',
        developer: 'The check looks at form only: sections, SHALL or MUST, and scenarios. It does not check whether the code meets a requirement or whether the change was agreed. “Validate” in BeadSpec+ runs the same check and changes nothing.',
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
        manager: `When a plan is agreed, its tasks can become issues that people take one by one. Open the plan and choose **Import to Beads** under “Linked issues”. BeadSpec+ does not ask whether the plan was agreed, so make sure of that first.

A preview shows which issues will be created. You can leave out tasks and set which issue waits for which. You can also undo the import, as long as the new issues are not changed.

The tasks in the plan and the issues are two lists. If their numbers differ, ask why.`,
        developer: `Open the change and choose **Import to Beads** under “Linked issues”. The preview has an epic for the change and one issue for each open numbered task, with the label \`openspec:<change>\`. Leave out tasks, or change which issue waits for which, before you create them.

You can import again after the tasks changed. Tasks with an issue do not get a second one. Issues that differ from their task are listed, and stay as they are unless you decide otherwise. **Undo the import** works as long as the issues are not changed.

From then on there are two lists, \`tasks.md\` and Beads. Give an issue that you add later the same label, so that it is counted with the change.`,
      },
      keywords: ['import', 'tasks', 'epic', 'create issues', 'preview', 'dependencies', 'order', 'undo', 'rename'],
      related: ['beads.epic', 'openspec.change', 'openspec.differences'],
    },
    {
      id: 'openspec.differences',
      kind: 'explain',
      title: 'When tasks and issues differ',
      text: {
        manager: `A plan has two lists that say what is done: its tasks, which are ticked, and the issues, which are closed. Sometimes they disagree. A task is ticked while its issue is still open, for example.

BeadSpec+ shows both, and you decide which is right. Ask the person who did the work. If it is done, choose **Close issue**; you can undo that. If it is not done, the tick has to be removed in the plan.`,
        developer: `BeadSpec+ ticks a task in \`tasks.md\` when all its issues are closed, except in SSH projects. It never removes a tick, because it may have been set on purpose by a person or an agent.

A tick on a task whose issue is still open is therefore shown in the overview of the change and in the issue. **Close issue** closes it like anywhere else, with undo. If the work is not done, remove the tick in \`tasks.md\` yourself.

BeadSpec+ also lists tasks that were rewritten, removed or that fit several issues. These have to be corrected by hand.`,
      },
      keywords: ['drift', 'mismatch', 'ticked', 'checkbox', 'tasks.md', 'sync', 'disagree', 'out of sync'],
      related: ['openspec.import', 'openspec.change'],
    },
    {
      id: 'openspec.archive',
      kind: 'task',
      title: 'Finish and archive a change',
      text: {
        manager: `When everything in a plan is done, it is closed (OpenSpec calls this archived): its promises become part of the specs, and the plan moves to the archive. BeadSpec+ shows a preview first.

The tab **Clean up** in the OpenSpec view lists all finished plans, so that several can be closed one after another.

If OpenSpec refuses, the dialog names the reason and offers the next step.

Closing a plan is not a release. The plan is finished, but users may not have the result yet.`,
        developer: `Open the change and choose **Preview archive**. BeadSpec+ shows what will change in the specs before it runs anything. **Clean up** lists all finished changes and archives several one after another, each with its own result.

Archiving merges the requirements into \`openspec/specs/\` and moves the folder to \`openspec/changes/archive/\`. Both are plain files, so check the diff and commit it.

If OpenSpec refuses, the dialog names the reason. It leads to what has to be corrected, offers a prompt for an agent, and can archive without the checks or without changing the specs.`,
      },
      keywords: ['done', 'complete', 'close', 'finish', 'merge', 'clean up', 'several'],
      related: ['openspec.spec', 'openspec.validate', 'openspec.forgotten', 'openspec.prune', 'openspec.actions'],
      commands: [{ command: 'openspec archive <change>', does: 'Finishes a change.', changes: 'Moves its folder and edits the specs.' }],
    },
    {
      id: 'openspec.forgotten',
      kind: 'explain',
      title: 'Issues that look forgotten',
      text: {
        manager: `Some issues stay open although the work is done or was given up. **Clean up** in the OpenSpec view lists open issues that look like this, each with the reason.

A long time without a change does not mean that an issue is unimportant. Ask the person who worked on it. Then close the issue, or choose **Still needed**. It is listed again only when there is a new reason.

BeadSpec+ closes nothing without asking you, and you can undo it.`,
        developer: `**Clean up** in the OpenSpec view lists open issues with one of these signs:

- The change in its label \`openspec:<change>\` is archived, or its folder is missing.
- It is in progress, but was not changed for 14 days.
- It has no assignee and was not changed for 90 days.

Deferred issues and workflow steps are left out. Paused ones are listed only for the first sign. **Still needed** hides an issue until there is a new reason. This is stored in BeadSpec+ on this computer, not in Beads. Closing asks first and can be undone.`,
      },
      keywords: ['stale', 'old', 'clean up', 'orphan', 'abandoned', 'forgotten', 'unused'],
      related: ['openspec.archive', 'openspec.differences'],
    },
    {
      id: 'openspec.actions',
      kind: 'explain',
      title: 'Presets and lifecycle actions',
      text: {
        manager: `A project can give coding agents fixed instructions for certain steps, for example to run the tests before a plan is closed. OpenSpec calls them lifecycle actions. The page of a plan lists them under **Actions for agents**.

BeadSpec+ does not run them. When you create or close a plan here, the dialog names the actions that are left out. Teams can share such settings between projects in a preset.`,
        developer: `A lifecycle action is an instruction for an agent, bound to a step such as \`change.archive.before\`. A preset is a shared collection of workflow, context, rules and actions that a project links in \`openspec/config.yaml\`.

Both have a page in **OpenSpec tools**. **Lifecycle actions** has a form, and OpenSpec checks the result before it is saved. **Presets** links Git repositories and folders, and updates them.

Neither OpenSpec nor BeadSpec+ runs actions. Dialogs that create or archive a change name the ones that are left out.`,
      },
      keywords: ['preset', 'hook', 'lifecycle', 'automation', 'share', 'config.yaml'],
      related: ['openspec.archive', 'openspec.new'],
      commands: [
        { command: 'openspec lifecycle actions', does: 'Lists the actions.', changes: null },
        { command: 'openspec preset update', does: 'Updates all linked presets.', changes: 'Edits `openspec/config.yaml`.' },
      ],
      source: { label: 'Lifecycle actions', url: 'https://openspec.dev/docs/lifecycle-actions' },
    },
    {
      id: 'openspec.prune',
      kind: 'task',
      title: 'Delete old archived changes',
      text: {
        manager: `Finished plans stay in the archive. **Clean up** in the OpenSpec view lists them, the oldest first, and can show only those older than 30 days, 90 days or a year. Select plans and choose **Delete**. A dialog names them before anything is deleted.

The specs and the issues stay. The reasons, designs and tasks of the deleted plans are gone, and BeadSpec+ cannot undo it.`,
        developer: `**Clean up** in the OpenSpec view lists the folders in \`openspec/changes/archive/\`, the oldest first. The age is taken from the date in the name. Select folders and choose **Delete**; a dialog names them first.

The requirements are in \`openspec/specs/\` already and stay there. BeadSpec+ cannot undo the deletion, but a folder that was committed can be restored from Git. OpenSpec has no command for this.`,
      },
      keywords: ['prune', 'remove', 'archive', 'old', 'clean up', 'space'],
      related: ['openspec.archive', 'openspec.spec'],
    },
    {
      id: 'openspec.new',
      kind: 'task',
      title: 'Start a new change',
      text: {
        manager: 'Choose **New change** in the OpenSpec view and give it a short name that says what gets better. Then write down why it is needed. A developer can add the design and the tasks. **Let an agent write the documents** shows a text with your idea for a coding agent.',
        developer: 'Choose **New change** in the OpenSpec view, or run the command. The name is lower case with hyphens, such as `add-berth-reservations`. If the project links presets, the dialog shows which one is used. In a project without OpenSpec, the view shows how to set it up. `openspec init` also offers to install instruction files for coding agents.',
      },
      keywords: ['create', 'proposal', 'init', 'propose'],
      related: ['openspec.change', 'openspec.requirement', 'openspec.setup'],
      commands: [
        { command: 'openspec new change <name>', does: 'Starts a change.', changes: 'Adds a folder in `openspec/changes/`.' },
        { command: 'openspec init', does: 'Sets up OpenSpec here.', changes: 'Adds `openspec/` and the agent files you choose.' },
      ],
      source: { label: 'Getting started', url: `${DOCS}/getting-started.md` },
    },
    {
      id: 'openspec.setup',
      kind: 'task',
      title: 'Install and set up OpenSpec',
      text: {
        manager: `**Settings → Tools & Updates** installs OpenSpec. If npm or Homebrew is missing, BeadSpec+ offers the installer of OpenSpec, which needs no other program.

A project without plans then shows a form. It asks which coding agents get instructions, whether for this project or for all your projects, and in which language the plans are written. Files of older versions that the setup deletes are listed first.

OpenSpec can report to its makers how often it is used. When BeadSpec+ runs it, nothing is reported.`,
        developer: `**Settings → Tools & Updates** installs OpenSpec with npm, Homebrew, pnpm, Bun or Yarn, or with the installer of OpenSpec. That one needs no Node.js and puts the program into \`~/.local/bin\`, on Windows into \`%LOCALAPPDATA%\\Programs\\openspec\`. Choose the way under **Install with**.

**OpenSpec tools → Setup and coding agents** lists the agents with instructions and sets up more, for the project or in \`~/.agents/skills\` for all projects. In the project, \`openspec init\` deletes files of older versions without asking. BeadSpec+ lists them first. **Global settings** shows and changes the workflows and all other settings.

BeadSpec+ runs OpenSpec with \`DO_NOT_TRACK=1\`, so these runs send no usage statistics. The setting for your own terminal stays as it is.`,
      },
      keywords: ['install', 'skills', 'profile', 'workflows', 'language', 'settings', 'npm', 'node', 'telemetry', 'statistics', 'privacy', 'init', 'tools'],
      related: ['openspec.what', 'openspec.new'],
      source: { label: 'Installation', url: 'https://openspec.dev/docs/installation' },
    },
    {
      id: 'openspec.documents',
      kind: 'task',
      title: 'Write the documents of a change',
      text: {
        manager: `The overview of a plan lists its documents under **Documents**, also the missing ones. **Create from template** starts a missing one with headings to fill in, and **Edit** changes an existing one.

**Edit details** shows the goal and other settings of the plan.`,
        developer: `The overview of a change lists the documents of its workflow under **Documents**. **Create from template** starts a missing one, **New delta spec** adds requirements for one spec, and **Edit** opens the whole file. If the file changes on disk meanwhile, it is not overwritten.

**Edit details** is a form for \`.openspec.yaml\`: goal, workflow, preset, affected areas, initiative and the specs that the change retires.`,
      },
      keywords: ['proposal.md', 'design.md', 'template', 'delta spec', '.openspec.yaml', 'metadata', 'goal', 'edit'],
      related: ['openspec.change', 'openspec.workflow', 'openspec.requirement'],
      commands: [{ command: 'openspec instructions <document> --change <change>', does: 'Prints the template and the instructions for one document.', changes: null }],
    },
    {
      id: 'openspec.workflow',
      kind: 'task',
      title: 'Change the workflow or the project configuration',
      text: {
        manager: 'A workflow says which documents every plan needs. It is set for the whole project, so agree on a change with the team. A developer can edit it under **OpenSpec tools**.',
        developer: `**OpenSpec tools → Workflows and templates** lists all workflows with their documents and templates. Create one, or copy an existing one. Then edit \`schema.yaml\` and the templates. **Project configuration** sets the workflow for new changes, the context, and the rules for each document in \`openspec/config.yaml\`.

OpenSpec checks these files in a copy first. A file with errors is not saved.`,
      },
      keywords: ['schema', 'schema.yaml', 'config.yaml', 'template', 'context', 'rules', 'custom', 'fork'],
      related: ['openspec.documents', 'openspec.new'],
      commands: [
        { command: 'openspec schemas', does: 'Lists the workflows.', changes: null },
        { command: 'openspec schema validate <name>', does: 'Checks a workflow of the project.', changes: null },
      ],
    },
    {
      id: 'openspec.invalid',
      kind: 'error',
      title: 'The check finds problems',
      text: {
        manager: 'The plan has a gap in its form, for example a requirement without an example. Open the plan: the problem is listed under “Checks”, often with a button that shows the place. The author of the plan can fix it.',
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
    { id: 'scenario', term: 'Scenario', also: ['example'], meaning: 'An example that shows what a requirement means.' },
    { id: 'spec', term: 'Spec', also: ['specification'], meaning: 'The lasting description of one part of the product. Finished changes update it.' },
    { id: 'archive', term: 'Archive', also: ['finish'], meaning: 'To finish a change: its requirements go into the specs and its folder moves to the archive.' },
  ],
} as const satisfies ProductHelp
