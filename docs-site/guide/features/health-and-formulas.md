# Health & Formulas

The **Health** view has five tabs: **Checks**, **Worker findings**, **Formulas**, **Sessions** and **Reviews**.

## Checks

BeadSpec runs these checks when you open the tab, and again with **Check again**. Each one says in a sentence what it found, and lists the issues it is about. Click an issue to open it.

| Check | Command | What it tells you |
|---|---|---|
| Installation and database | `bd doctor` | Problems and suggestions for the Beads setup of this project |
| Complete descriptions | `bd lint` | Issues without a section that Beads recommends, such as acceptance criteria |
| Forgotten issues | `bd stale` | Issues that have not changed for 30 days or more |
| Finished, but still open | `bd orphans` | Open issues that a commit mentions |
| Before a pull request | `bd preflight` | A checklist to work through. BeadSpec does not check its items |

![Checks with a sentence for each result](../../public/screenshots/health-checks.webp)

The last two are left out when **Git & PR / Code views** is off in Settings.

A blue mark is a suggestion and does not mean an error. Red means a problem, or a check that could not run. A grey question mark means that `bd` gave no clear answer. `bd doctor` does this for projects that keep their database in their own folder.

**What bd … answered** under each check shows the original output. The IDs of issues of this project are links in it.

**Beads connection**, below the checks, says how fast changes by others show up, and can turn on live updates for the project.

### When `bd` is not found

The tab says so instead of showing results. **Open tools** leads to **Settings → Tools & Updates**, where you can install Beads. If it is installed in an unusual place, set the path in **Settings → Binary Paths → bd**.

## Sessions

Lists what Ruflo saved about recent runs of coding agents. Click a session to see when and how it was saved, and what it noted down. The original data is under **Technical details**.

## Formulas

The Formulas tab lists the `bd` workflow formulas available for the connected project (`bd formula list`). A formula is a reusable template that creates issues for a workflow.

**To pour a formula:**
1. Find the formula you want in the list
2. Click **Pour**
3. Confirm in the dialog that appears
4. Output from `bd mol pour <name>` is shown inline after execution

If the pour fails, the error output is shown in red. If it succeeds, the project has the issues that the formula created, and their IDs in the output are links to them.

Click **Refresh** to reload the list after formulas were added elsewhere.
