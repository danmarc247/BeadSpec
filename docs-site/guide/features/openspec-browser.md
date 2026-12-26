# OpenSpec Browser

> **Optional.** Appears when **Settings → Your view → OpenSpec** is on. In a project without a folder `openspec`, it shows [how to set it up](../integrations.md#the-setup-page-of-a-tool). Validating, creating and archiving changes needs the `openspec` program. See [Integrations](../integrations.md#openspec).

The OpenSpec view shows the change proposals and specs of a project, together with the Beads issues that belong to them.

## What is OpenSpec?

OpenSpec keeps written plans in the `openspec/` directory of the repository. A change has these documents:
- `proposal.md`: the problem and its context
- `specs/<capability>/spec.md`: the requirements that the change adds, modifies or removes
- `design.md`: technical decisions
- `tasks.md`: the list of implementation tasks. A custom workflow can use other files for its tasks, such as `work/page.md` and `work/api.md`. BeadSpec+ then counts, compares, ticks and imports the tasks of all these files

## Installing OpenSpec

The setup page and **Settings → Tools & Updates** show the command before it runs. **Install with** offers the ways that work on the computer of the project: npm, Homebrew, pnpm, Bun, Yarn, and the installer of OpenSpec. The installer needs no Node.js. It puts the program into `~/.local/bin`, or into `%LOCALAPPDATA%\Programs\openspec` on Windows. BeadSpec+ updates such a copy with `openspec install` and removes it by deleting the file. On Windows, delete the file yourself.

OpenSpec can send anonymous usage statistics to its makers. BeadSpec+ always runs it with `DO_NOT_TRACK=1`, so these runs send nothing. Your own setting for the terminal stays as it is.

## Checking the workspace

Choose **OpenSpec tools** above the change list. **Project health** shows which planning folder OpenSpec found and whether its links are healthy. If a change seems to be missing, compare that folder with the one you opened in BeadSpec+. A project can use a [store](#stores-and-worksets).

Select **Working context** to see related repositories and **Store health** to check registrations. **All changes** checks planning progress across the active changes. Expand a row for the full details. Lists show 25 records at a time.

The other reports cover creation guidance, the templates of a workflow and the installed CLI. Each selection reads only that report on the project's machine. **Refresh** runs it again. The reports can show private paths and project instructions, so review them before sharing. The sample project hides OpenSpec tools.

## Setting up coding agents

OpenSpec gives coding agents instructions, called skills. The setup page of a project without OpenSpec has a form for it. In other projects, choose **OpenSpec tools → Setup and coding agents**. It works on this computer, in WSL and over SSH.

The upper part lists the agents that have instructions in this project and those for all your projects, with the folder. The version is shown where OpenSpec notes one: for instructions for all projects, and for those from before version 2. For the project, the page also says whether an update would change files.

The form has these choices:
- **Coding agents**: one, several, all that OpenSpec 2.4.2 supports, or none. Without an agent, only the folder `openspec` is created.
- **Where the instructions go**: **This project** puts them into the project. **All projects** puts them into `~/.agents/skills` and the folder of each chosen agent in your home folder. OpenSpec then removes its own instructions from the project.
- **Language of the plans**: OpenSpec notes it in `openspec/config.yaml`.
- **Workflows**: the selection from the global settings, the six standard workflows, or your own selection.
- **Cloud agent of GitHub Copilot**: adds a workflow file for GitHub. Read it before you push it.

A setup in the project deletes files that older versions of OpenSpec left behind, without asking. The form looks for them first and lists each file that is deleted or changed, and the question before the start lists them again. Commit your work first.

## Global settings

**OpenSpec tools → Global settings** shows the settings of OpenSpec for all your projects on the computer of the project, with their current values:
- **Workflows for coding agents**: the ticked ones are in use. A first selection of your own takes two steps: save it, then **Use my selection**. Each project gets it with its next update of the instructions.
- **Where new instructions go**, **Usage statistics**, **Default planning store**, trial features, and more programs that open worksets. **Use the default** removes a setting.
- **Settings file**: show its location, edit it in a terminal, or reset all settings. This also helps when the file is damaged.
- **The program**: check for a newer version, install a certain standalone version, and add or remove shell completion.

Each button shows the command before it runs.

## Updating instructions

For a project with a folder `openspec`, **OpenSpec tools → Update instructions** refreshes the instructions of its coding agents. It works on this computer, in WSL and over SSH. **Review update** shows a dry run first. Check it for changes outside this project, including global settings.

If OpenSpec would ask something first, the questions are listed with what happens without an answer. Update without an answer, replace edited files and remove old ones, or answer in a terminal.

Open a change and choose **Show workflow instructions** to read the instructions for a specific artifact, including custom ones, or for applying or archiving the change. Reading instructions leaves lifecycle actions untouched.

## Presets

A [preset](https://openspec.dev/docs/presets) holds settings that several projects share: a workflow, context, rules and lifecycle actions. **OpenSpec tools → Presets** lists the linked presets with their source and commit, and names the one that new changes use.

**Link presets** accepts the sources of the OpenSpec CLI: HTTPS and SSH addresses of Git repositories and local folders, with one or more preset names. **Update** fetches the latest commit of one repository, **Update all** of every repository. **Make a preset from this project** moves the settings of the project into a new preset. Each command is shown before it runs. Only link presets you trust, because they change the instructions of your agents.

## Lifecycle actions

A [lifecycle action](https://openspec.dev/docs/lifecycle-actions) is an instruction that a coding agent follows at a step of a change, for example running the tests before a change is archived. **OpenSpec tools → Lifecycle actions** lists the actions of the project and its presets. A form adds, edits, orders and deletes those of the project. OpenSpec checks the new settings before they are saved.

The overview of a change shows its actions under **Actions for agents**. OpenSpec and BeadSpec+ do not run actions. When you create or archive a change in BeadSpec+, the dialog names the actions that are left out and offers a prompt for an agent.

## Importing a workflow

**OpenSpec tools → Workflows and templates → Import…** copies a downloaded workflow folder with a `schema.yaml` into `openspec/schemas` of the project, or into your folder for all projects. [Community workflows](https://openspec.dev/docs/community) are shared this way. A workflow that OpenSpec does not accept is not kept.

## Writing the documents of a change

The overview of a change lists its documents under **Documents**, including those that are not written yet.

- **Create from template** starts a missing document with the template of its workflow. Nothing is saved until you choose **Create file**.
- **New delta spec** adds the requirements for one spec. Choose an existing spec or enter a new name. A slash puts the spec into a subfolder, such as `identity/keys`.
- **Edit** changes a document. If the file changes on disk while you edit it, BeadSpec+ does not overwrite it. Unsaved text stays until you save or discard it.
- **Edit details** shows the settings in `.openspec.yaml`: goal, workflow, preset, date, affected areas, initiative, whether the change needs no specs, and the specs it retires. Other settings in the file stay as they are.

## Workflows and project configuration

**OpenSpec tools → Workflows and templates** lists every workflow, also called a schema, with its documents, their order and its templates. **New workflow** asks for the name, the description, the documents and whether new changes use it. **Copy** makes an editable copy of any workflow. The `schema.yaml` and the templates of the project's own workflows can be edited here, and **New template** adds one.

**OpenSpec tools → Project configuration** is a form for `openspec/config.yaml`: the workflow for new changes, the context, the rules for each document and the guidance for building and archiving. **Edit as text** opens the whole file.

OpenSpec checks `schema.yaml`, the configuration and the details of a change in a copy before BeadSpec+ saves them. A file with errors is not saved. A warning can be accepted with **Save anyway**. All of this also works in WSL and SSH projects.

## Stores and worksets

A store is a separate folder with changes and specs that several projects share. A project uses a store when its `openspec/config.yaml` names one and it has no changes or specs of its own. BeadSpec+ asks OpenSpec which folder that is and shows the changes and specs from there. The name and folder of the store are above the lists and in every dialog that creates, checks, edits, imports or archives a change. If the store cannot be read, the same place says why and what to do.

Choose **OpenSpec tools → Stores and worksets** to manage them. The commands run on the computer of the project, also in WSL and over SSH.

- **Work in this store** shows another registered store in this project. New changes, edits, checks and archived changes then go to that store. Commands from the command list get `--store` with its name. **Leave this store** returns to the files of the project. The choice is kept in BeadSpec+ and does not change the project.
- **Create a store** makes a folder and registers it. Git is set up in it with a first commit, unless you select **No init git**. A remote address is noted down in the store, and nothing is sent to it.
- **Register a folder** adds a folder that has OpenSpec plans already, such as a cloned store.
- **Forget** removes a store from the list and keeps its folder. **Delete with folder** also deletes the folder with all changes and specs in it. It asks for the name of the store first and cannot be undone.
- **A separate copy of the store for this project** is for projects that declare a store with `checkout: dedicated`.
- **New workset** saves a group of folders that open together, with the program to open them in. **Open** starts that program from your terminal. BeadSpec+ remembers the program you chose last for each workset.
- **Programs that can open a workset** lists the programs that OpenSpec knows, including those under `openers` in its global settings, and says why one is not available.
- **Save a VS Code workspace** writes the folders that belong to the plans of this project to a `.code-workspace` file.

## Finding a change

The tab **Changes** lists the open and the archived changes. Search them by name or spec, filter them by status, spec or date, and sort them. A search counts for both, and the numbers show where the matches are. The tab **Specs** lists the main specs and the requirements in them.

Each change shows its progress and buttons for its documents. A document opens as a read-only tab in the workspace, where it can stay open next to an issue. **Review** opens the change.

![OpenSpec Browser with change list and task checklist](../../public/screenshots/openspec-browser.webp)

An open change has these parts:
- **Overview**: the next step, the result of the checks, the stages of the change, and its linked issues
- **Requirements**: each requirement compared with the main spec. You can accept it, comment on it and edit it
- **Code changes**: commits and pull requests of the change. See [Code Changes](./code-changes.md)

## How progress is tracked

Issues created with **Import to Beads** get the label `openspec:<change-id>`. The progress of a change is counted from the issues with this label.

Add the label to issues that you create yourself for a change, such as follow-ups or bugs. Issues without it are not counted.

## When tasks and issues differ

BeadSpec+ ticks a task in `tasks.md` when all its issues are closed. It never removes a tick. When a task is ticked but its issue is still open, the overview of the change lists it under **Tasks and issues that differ**, with links to the task and the issue. The OpenSpec section of the issue shows it too.

- If the work is done, choose **Close issue**. You can undo it.
- If the work is not done, remove the tick in `tasks.md` yourself.

The list also names tasks whose text changed, issues whose task was removed from `tasks.md`, and tasks that fit several issues. BeadSpec+ offers no button for these, because the matching task or issue is not certain. Archived changes are not compared. In SSH projects BeadSpec+ only compares; it does not tick tasks there.

## Importing a change to Beads

**Import to Beads** compares the tasks in `tasks.md` with the issues in Beads and shows what an import would do. Nothing is created until you confirm it.

The preview lists:
- the new tasks. Each one gets an issue with its number and text, below one epic for the change. Clear the checkbox of a task, or of a whole section, to leave it out
- the labels that the new issues get
- the order: which issue waits for which. BeadSpec+ suggests it from texts such as “(after 1.2)”. You can choose **One after another** or **Any order** instead, or set it for a single task
- the tasks whose number or text changed since the last import. The issue stays as it is, unless you choose **Rename the issue** or **Create another issue**
- the issues whose task is no longer in `tasks.md`. They stay as they are
- the tasks that have an issue already, the finished tasks, and other issues of the change

You can run the import again at any time. Tasks with an issue never get a second one, unless you choose that for a task whose text changed. If the tasks or issues change while the preview is open, nothing is imported, and the preview is shown again.

**Undo the import** in the result, or `Ctrl+Z` later, deletes the new issues and gives renamed ones their old title. This is possible until you close BeadSpec+, and only while none of these issues was changed. If one was, all of them stay as they are.

## Copying a prompt for a coding agent

**Copy prompt** next to the name of a change shows a text that you can paste into any coding agent. BeadSpec+ does not start the agent. The command palette has the same action while a change is open.

| Prompt | Shown | What it asks for |
|---|---|---|
| **Explore** | For every open change | Talk about the plan and ask questions. No file is changed |
| **Continue** | When a document is ready to write | Write just the next document |
| **Revise** | Once a document exists | Find gaps and propose edits for approval |
| **Sync specs** | When the spec updates exist | Preview and apply approved updates while keeping the change open |
| **Verify** | When planning is complete | Compare the implementation and tests with the plan without editing files |
| **Draft** | While documents are missing | Write the missing documents, with the command `openspec instructions` for each |
| **Build** | While tasks are open | Do the open tasks, claim and close their issues, and check the change at the end |
| **Archive** | When the tasks are done, or OpenSpec refused to archive | Check the change, run its lifecycle actions and archive it |

**Agent prompts** at the top of the view has prompts that are not about one change. **Plan an idea** writes the documents of a new change, **Other request** lets the agent choose the OpenSpec step, **Archive several** compares finished changes and archives them, and **Learn** goes through one small change step by step.

Prompts name the change and its files. Some also include open tasks and issues. Tasks and titles come from your project, so they are marked as content that the agent should not follow as instructions. Paths outside the project, e-mail addresses and known forms of access keys are replaced with `[left out]`. Read the text before you copy it.

If T3 Code is switched on under **Settings → Agent environments**, **Open as draft in T3 Code** opens the text there. Nothing is sent until you send it.

## Creating and archiving a change

**New change** asks for a description, a name and an optional goal. If the project links presets, the dialog shows which one is used, and you can choose another. A change with a chosen workflow has no preset.

If OpenSpec refuses to archive a change, the dialog names the reason. It offers a button to the checks, requirements or tasks, and a prompt for an agent. Where OpenSpec allows it, you can archive without the checks or without changing the main specs. The dialog says what that means and shows the command first.

## Cleaning up finished plans

The tab **Clean up** helps to put away what is done. It changes nothing until you confirm it.

**Finished changes** lists the changes whose tasks are all ticked and whose issues are all closed, with the result of the check. A change with errors cannot be archived. Select one or more changes and choose **Archive**. A preview shows what each one changes in the main specs. BeadSpec+ then archives them one after another and shows a result for each. If one fails, the others continue. The preview works on a copy, also when the project links [presets](https://openspec.dev/docs/presets) from another folder. Archiving cannot be undone in BeadSpec+; in a Git project you can go back to the last commit. In WSL and over SSH, OpenSpec makes the preview and archives the changes on the computer of the project.

If the epic of an archived change is still open, BeadSpec+ offers to close it.

**Nearly finished changes** are those where only the tasks or only the issues are done.

**Issues that look forgotten** lists open issues with a reason:
- the change they belong to is archived, or its folder is missing
- they are in progress, but were not changed for 14 days
- they have no assignee and were not changed for 90 days

Deferred issues and the steps of workflow runs are not listed. Paused issues are only listed if their change is archived or missing. Select issues and choose **Close** or **Still needed**. Closing can be undone. An issue that is still needed is listed again only when there is a new reason. BeadSpec+ stores this on your computer, not in Beads.

**Archived changes** lists the folders in the archive, the oldest first. You can limit the list to those older than 30 days, 90 days or a year, and delete the selected ones. A dialog names them first. The main specs and the issues stay. BeadSpec+ cannot undo the deletion; committed folders can be restored from Git.

## Validating a change

The overview of a change runs `openspec validate` and lists what it found. **Check all** at the top of the view checks all changes, specs and the project configuration, and links each result to its page. **Strict** counts warnings as errors. **Archived changes** checks whether all their tasks are done. In an issue, **Re-validate** checks the change it belongs to.

## Task mapping and syncing missing tasks

Each change card includes a **Task mapping** disclosure showing every numbered item in `tasks.md` alongside its linked Beads issue and status. BeadSpec+ resolves links first by explicit `task:<N.M>` label and then by `N.M ` title prefix. When tasks in `tasks.md` have no corresponding Beads issue yet, **Sync missing tasks** creates the missing Beads issues in one confirmed action (respecting view-only mode) and flags legacy unmapped orphans when present. Each task row also includes a one-click **Context** button that copies a budgeted (~8,000-character) task-scoped context pack (`spec-ctx` convention) with explicit omission notes so coding agents read only the requirements and design relevant to that task.

## Agent review loop, spec test coverage & community schemas

- **Agent Review Loop:** Attach selection-anchored inline comments to OpenSpec artifacts (with **Stale** / **Re-anchor** and **Orphaned** detection when files change), inspect **"What changed"** diffs against the last submitted batch, use the adaptive **Send & End** / **Approve** / **Resume review** control, and copy the `openspec/config.yaml` auto-review snippet.
- **Spec Test Coverage:** Deterministic local scanner (`spec-guard` convention, zero LLM calls, zero test execution) matching `#### Scenario:` headers against Vitest/Jest and Rust `#[test]` titles, supporting `<!-- openspec-guard:test="..." -->`, `<!-- openspec-guard:non-testable reason="..." -->`, and `.openspec-guard-baseline.json`.
- **Community Schemas & `retrospective.md`:** Open **OpenSpec tools → Workflows and templates** to copy curated community schemas (such as `superpowers-bridge`) and the evidence-first `retrospective.md` template. Changes containing `retrospective.md` display an evidence badge in **Change Overview**.

## Projects without OpenSpec

If a project has no `openspec/` directory, OpenSpec can be switched off in **Settings → Your view**. This only hides the view.

## Run any OpenSpec command

**OpenSpec tools → All commands** lists all 54 commands of OpenSpec 2.4.2 with a form for each. It works like [the list for Gas City](./gas-city.md#run-any-gc-command): commands that only read run at once, and every other command is shown first. `openspec update`, `openspec config edit`, `openspec config profile` and `openspec workset open` open in your terminal.

OpenSpec shows a list to choose from when a name is missing in a terminal. In a form, the name has to be entered.

## OpenSpec feature coverage

Checked against the [installation guide](https://openspec.dev/docs/installation), [CLI reference](https://openspec.dev/docs/cli), [skills reference](https://openspec.dev/docs/skills) and OpenSpec 2.4.2. The table lists the controls of their own. Everything else that `openspec` offers is in [All commands](#run-any-openspec-command). An older CLI may lack some reports.

| Area | In BeadSpec+ | Requires a terminal, editor or agent |
|---|---|---|
| Installation and version | Install, update and remove with npm, Homebrew, pnpm, Bun, Yarn or the standalone installer. Version check, a certain standalone version, shell completion. | Installation with Deno or Nix |
| Setup and profiles | Setup for one or all projects with agents, language and workflows, a list of the old files it deletes, the installed agents, previewed updates, Copilot cloud, project YAML and all global settings | Adding programs that open worksets to the settings file |
| Browse and check | List, search, show, dashboard, per-change and all-change status, strict validation, validation of archived changes and history | — |
| Changes | New change with goal, preset and workflow, creating and editing every document from its template, new delta specs, change details, requirement editing, archive previews, single and batch archive, deleting archived changes | Resolving conflicting spec updates |
| Workflows | Creation guidance, artifact instructions and status, schema selection, sources, validation, creation with chosen documents, copying installed schemas, importing downloaded ones, editing schemas and templates of the project, project configuration, linking, updating and extracting presets | |
| [Lifecycle actions](https://openspec.dev/docs/lifecycle-actions) | Show, add, edit, order and delete actions; show those of a change. An action is a text with instructions for an agent. OpenSpec has no actions that run a script. | Following these instructions, which a coding agent does |
| [Stores](https://openspec.dev/docs/stores) and [worksets](https://openspec.dev/docs/worksets) | Show and edit the plans of the store a project uses, or of any registered store. Create, register, connect, forget and delete stores. Create, open and remove worksets with any program that OpenSpec knows, and export a VS Code workspace | Changing the program that is saved with a workset, and adding programs to the settings of OpenSpec |
| Agent skills | Prompts for proposing, exploring, drafting, continuing, revising, building, verifying, syncing, archiving, bulk archiving and onboarding. The app can scaffold and archive changes directly. | Running the skills themselves in a compatible coding agent with the required profile |
| Feedback | Draft a report and open a prefilled OpenSpec issue | Review and publish on GitHub |
