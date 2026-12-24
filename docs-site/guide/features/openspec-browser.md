# OpenSpec Browser

> **Optional.** Appears when **Settings → Your view → OpenSpec** is on. In a project without a folder `openspec`, it shows [how to set it up](../integrations.md#the-setup-page-of-a-tool). Validating, creating and archiving changes needs the `openspec` program. See [Integrations](../integrations.md#openspec).

The OpenSpec view shows the change proposals and specs of a project, together with the Beads issues that belong to them.

## What is OpenSpec?

OpenSpec keeps written plans in the `openspec/` directory of the repository. A change has these documents:
- `proposal.md`: the problem and its context
- `specs/<capability>/spec.md`: the requirements that the change adds, modifies or removes
- `design.md`: technical decisions
- `tasks.md`: the list of implementation tasks

## Checking the workspace

Choose **OpenSpec tools** above the change list. **Project health** shows which planning folder OpenSpec found and whether its links are healthy. If a change seems to be missing, compare that folder with the one you opened in BeadSpec+. A project can point to a separate store.

Select **Working context** to see related repositories, **Stores** or **Store health** to check registrations, and **Worksets** to find groups of folders that open together. **All changes** checks planning progress across the active changes. Expand a row for the full details. Lists show 25 records at a time.

The other reports cover lifecycle actions, creation guidance, workflow sources and checks, template paths, the global profile and the installed CLI. Each selection reads only that report on the project's machine. **Refresh** runs it again. The profile report omits machine identifiers. The reports can show private paths and project instructions, so review them before sharing.

Choose **Terminal commands and agent prompts** for setup, administration, planning a new change or learning the workflow. Copying a command or prompt does not run it. The sample project hides these machine-specific tools.

## Managing a local project

If you have no OpenSpec folder yet, choose one or more coding tools on the setup page or leave **Project structure only** selected. Choose **Review action**, check the project path and command, then confirm. BeadSpec+ looks for the new folder.

For an existing local project, choose **OpenSpec tools → Manage OpenSpec**. Every action has a review step. Changing your selection discards that review.

- **Set up project tools** accepts the full OpenSpec 2.4.2 list. Pick tools one by one to combine them, remove a selection with **×**, or select **All supported tools**. The app skips GitHub Copilot cloud setup.
- **Update instructions** shows a dry run. Check for changes outside this project, including global settings. If OpenSpec requires input, run the update in your terminal.
- **Create a schema** starts with proposal, specs, design and tasks. **Copy spec-driven** makes an editable copy of the standard workflow. Both leave the default unchanged.
- **Link a local preset** reads `openspec-presets/presets/NAME.yaml` in your project and shows it for review. Only link a trusted preset. Its instructions can include automatic actions, and later edits take effect immediately. See [OpenSpec presets](https://openspec.dev/docs/presets).
- **Register this project as a store** gives this planning folder a local ID. OpenSpec may create `.openspec-store/store.yaml`. **Forget a store** removes its registration and leaves files in place. Projects that depend on the store may need to register it again.
- **Create a workset** saves this project and up to 32 other registered store folders as a personal working view on this computer. The current folder comes first. **Forget a workset** removes the saved view and leaves all its member folders in place.
- **Export a VS Code workspace** previews the folders in the current OpenSpec context. Enter a name such as `fleet` to create `fleet.code-workspace` in the project folder. Choose a different name if that file exists.
- Use lowercase names starting with a letter, with digits and single hyphens, up to 64 characters. Use the terminal for existing registrations outside this format.
- **Restore the core profile** replaces the global selection of workflows on this computer. Existing projects still need an update to pick up the change. See [OpenSpec profiles](https://openspec.dev/docs/profiles).

Open a change and choose **Show workflow instructions** to read the instructions for a specific artifact, including custom ones, or for applying or archiving the change. Reading instructions leaves lifecycle actions untouched.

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

Prompts name the change and its files. Some also include open tasks and issues. Tasks and titles come from your project, so they are marked as content that the agent should not follow as instructions. Paths outside the project, e-mail addresses and known forms of access keys are replaced with `[left out]`. Read the text before you copy it.

If T3 Code is switched on under **Settings → Agent environments**, **Open as draft in T3 Code** opens the text there. Nothing is sent until you send it.

## Cleaning up finished plans

The tab **Clean up** helps to put away what is done. It changes nothing until you confirm it.

**Finished changes** lists the changes whose tasks are all ticked and whose issues are all closed, with the result of the check. A change with errors cannot be archived. Select one or more changes and choose **Archive**. A preview shows what each one changes in the main specs. BeadSpec+ then archives them one after another and shows a result for each. If one fails, the others continue. Archiving cannot be undone in BeadSpec+; in a Git project you can go back to the last commit. In SSH projects BeadSpec+ lists the changes but does not archive them.

If the epic of an archived change is still open, BeadSpec+ offers to close it.

**Nearly finished changes** are those where only the tasks or only the issues are done.

**Issues that look forgotten** lists open issues with a reason:
- the change they belong to is archived, or its folder is missing
- they are in progress, but were not changed for 14 days
- they have no assignee and were not changed for 90 days

Deferred issues and the steps of workflow runs are not listed. Paused issues are only listed if their change is archived or missing. Select issues and choose **Close** or **Still needed**. Closing can be undone. An issue that is still needed is listed again only when there is a new reason. BeadSpec+ stores this on your computer, not in Beads.

## Validating a change

The overview of a change runs `openspec validate` and lists what it found. **Check all** at the top of the view checks all changes and specs. In an issue, **Re-validate** checks the change it belongs to.

## Projects without OpenSpec

If a project has no `openspec/` directory, OpenSpec can be switched off in **Settings → Your view**. This only hides the view.

## OpenSpec feature coverage

Checked against the [installation guide](https://openspec.dev/docs/installation), [CLI reference](https://openspec.dev/docs/cli), [skills reference](https://openspec.dev/docs/skills) and OpenSpec 2.4.2. The table distinguishes built-in controls from commands and prompts you run elsewhere. An older CLI may lack some reports.

| Area | In BeadSpec+ | Requires a terminal, editor or agent |
|---|---|---|
| Installation and version | Tools & Updates checks the binary and supports recognized npm and Homebrew installs. OpenSpec tools shows install details. | Standalone installation, other package managers and shell completions |
| Setup and profiles | Local setup, project skill installation, previewed updates, profile inspection and restoring the core profile | Copilot cloud setup, interactive updates, custom profile selection and arbitrary configuration edits |
| Browse and check | List, search, show, dashboard, per-change and all-change status, validation and history | Specialized CLI output formats, flags and deprecated noun aliases |
| Changes | New change with workflow selection, requirement editing, archive previews, single and batch archive | Full document authoring, resolving conflicting spec updates and operations against an explicitly selected external store |
| Workflows | Creation guidance, artifact instructions and status, schema selection, sources, validation, creation, copying spec-driven, default templates and local preset linking | Editing templates, copying other workflows, remote presets, extraction and updates |
| [Lifecycle actions](https://openspec.dev/docs/lifecycle-actions) | Inspect configured actions | Running configured actions as part of an agent workflow |
| [Stores](https://openspec.dev/docs/stores) and [worksets](https://openspec.dev/docs/worksets) | Inspect context, relationship health, store registrations and health. Register this project, create worksets with registered folders forget registrations and export the current context as a VS Code workspace. | Creating or binding a separate store, adding arbitrary folders and opening worksets. The file browser still reads the project’s own OpenSpec folder. |
| Agent skills | Prompts for proposing, exploring, drafting, continuing, revising, building, verifying, syncing and onboarding. The app can scaffold and archive changes directly. | Running the skills themselves in a compatible coding agent with the required profile |
| Feedback | Command help | Review and send feedback through the CLI |
