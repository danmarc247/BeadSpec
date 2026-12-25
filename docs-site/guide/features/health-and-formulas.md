# Health & Formulas

The **Health** view has five tabs: **Checks**, **Worker findings**, **Formulas**, **Sessions** and **Reviews**.

The lists in the last four tabs have a search, filters and an order. See [Search and filters](./views.md#search-and-filters).

## Checks

BeadSpec+ runs these checks when you open the tab, and again with **Check again**. Each one says in a sentence what it found, and lists the issues it is about. Click an issue to open it.

| Check | Command | What it tells you |
|---|---|---|
| Installation and database | `bd doctor` | Problems and suggestions for the Beads setup of this project |
| Complete descriptions | `bd lint` | Issues without a section that Beads recommends, such as acceptance criteria |
| Forgotten issues | `bd stale` | Issues that have not changed for 30 days or more |
| Finished, but still open | `bd orphans` | Open issues that a commit mentions |
| Before a pull request | `bd preflight` | A checklist to work through. BeadSpec+ does not check its items |

![Checks with a sentence for each result](../../public/screenshots/health-checks.webp)

The last two are left out when **Git & PR / Code views** is off in Settings.

A blue mark is a suggestion and does not mean an error. Red means a problem, or a check that could not run. A grey question mark means that `bd` gave no clear answer. `bd doctor` does this for projects that keep their database in their own folder.

**What bd … answered** under each check shows the original output. The IDs of issues of this project are links in it.

**Beads connection**, below the checks, says how fast changes by others show up, and can turn on live updates for the project.

### Close merged orphans

When **Git & PR / Code views** is enabled and `bd orphans` reports open issues referenced by merged commits, the **Merged orphans** panel lets you review each issue, select which ones to close, and confirm **Close selected orphans** in one step (disabled in view-only mode).

### When `bd` is not found

The tab says so instead of showing results. **Open tools** leads to **Settings → Tools & Updates**, where you can install Beads. If it is installed in an unusual place, set the path in **Settings → Binary Paths → bd**.

## Sessions

Lists what Ruflo saved about recent runs of coding agents. Click a session to see when and how it was saved, and what it noted down. The original data is under **Technical details**.

## Formulas

The Formulas tab lists the `bd` workflow formulas available for the connected project (`bd formula list`). A formula is a reusable template that creates issues for a workflow.

**To start a formula:**
1. Find the formula in the list and click **Start**
2. Fill in the values. Each one shows its description, and a default is filled in already. BeadSpec+ checks required values, choices, whole numbers and patterns while you type
3. Read the preview. It lists the issues that `bd` would create, and changes with the values
4. Click **Create … issues**

The new issues get the labels of the current branch, worktree and repository. **Open it** shows the issue that holds the run. In **Issues**, [the run is one row](./task-list.md#workflow-runs).

Values that you typed are kept when you close the dialog, until the formula is started. If no answer comes back from `bd`, the dialog says that the issues may exist. Look for them before you start the formula again.

Two kinds of formulas have no **Start** button: expansions and aspects. They change the steps of other formulas. A formula can also recommend temporary issues (`bd mol wisp`). BeadSpec+ says so, and creates permanent ones.

Click **Refresh** to reload the list after formulas were added elsewhere.
