# OpenSpec Browser

> **Optional.** Appears when **Settings → Your view → OpenSpec** is on. In a project without a folder `openspec`, it shows [how to set it up](/guide/integrations#the-setup-page-of-a-tool). Validating, creating and archiving changes needs the `openspec` program. See [Integrations](/guide/integrations#openspec).

The OpenSpec view shows the change proposals and specs of a project, together with the Beads issues that belong to them.

## What is OpenSpec?

OpenSpec keeps written plans in the `openspec/` directory of the repository. A change has these documents:
- `proposal.md`: the problem and its context
- `specs/<capability>/spec.md`: the requirements that the change adds, modifies or removes
- `design.md`: technical decisions
- `tasks.md`: the list of implementation tasks

## Finding a change

The tab **Changes** lists the open and the archived changes. Search them by name, or filter open changes by status. The tab **Specs** lists the main specs and the requirements in them.

Each change shows its progress and buttons for its documents. A document opens as a read-only tab in the workspace, where it can stay open next to an issue. **Review** opens the change.

![OpenSpec Browser with change list and task checklist](/screenshots/openspec-browser.webp)

An open change has these parts:
- **Overview**: the next step, the result of the checks, the stages of the change, and its linked issues
- **Requirements**: each requirement compared with the main spec. You can accept it, comment on it and edit it
- **Code changes**: commits and pull requests of the change. See [Code Changes](/guide/features/code-changes)

## How progress is tracked

Issues created with **Import to Beads** get the label `openspec:<change-id>`. The progress of a change is counted from the issues with this label.

Add the label to issues that you create yourself for a change, such as follow-ups or bugs. Issues without it are not counted.

## When tasks and issues differ

BeadSpec ticks a task in `tasks.md` when all its issues are closed. It never removes a tick. When a task is ticked but its issue is still open, the overview of the change lists it under **Tasks and issues that differ**, with links to the task and the issue. The OpenSpec section of the issue shows it too.

- If the work is done, choose **Close issue**. You can undo it.
- If the work is not done, remove the tick in `tasks.md` yourself.

The list also names tasks whose text changed, issues whose task was removed from `tasks.md`, and tasks that fit several issues. BeadSpec offers no button for these, because the matching task or issue is not certain. Archived changes are not compared. In SSH projects BeadSpec only compares; it does not tick tasks there.

## Importing a change to Beads

**Import to Beads** creates one epic for the change and an issue for each unchecked numbered task in `tasks.md`. If the import is run again, tasks that already have an issue are skipped.

## Validating a change

The overview of a change runs `openspec validate` and lists what it found. **Check all** at the top of the view checks all changes and specs. In an issue, **Re-validate** checks the change it belongs to.

## Projects without OpenSpec

If a project has no `openspec/` directory, OpenSpec can be switched off in **Settings → Your view**. This only hides the view.
