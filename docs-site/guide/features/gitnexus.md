# GitNexus

> **Optional.** Appears when **Settings → Your view → Git & PR / Code views** is on. In the project manager view it is hidden. Everything else in BeadSpec+ works without GitNexus.

[GitNexus](https://www.npmjs.com/package/gitnexus) indexes a Git repository to map which symbol calls which. BeadSpec+ reads that index for the **Code flows** view, the **Symbol page**, the **Impact** tab of an issue, and symbol links in **Code changes** and issue descriptions.

## Licence

GitNexus is licensed under [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0), which permits free noncommercial use only. Commercial use requires a separate licence from its authors.

BeadSpec+ is licensed under MIT or Apache 2.0, does not bundle GitNexus, and installs it only after you confirm the command.

## Requirements and environments

- **Version:** GitNexus 1.6.5 or newer (checked against 1.6.12).
- **Runtime:** Node.js 22.18, or 24.11 and newer.
- **Disk space:** about 1.9 GB for the `gitnexus` package, plus the project index (5 MB for 12 files and 61 MB for 601 files in testing).
- **Local projects:** supported in any Git repository. Each linked Git worktree requires its own index.
- **WSL projects:** supported when GitNexus is installed inside WSL. A Windows installation is not used.
- **SSH projects:** supported when GitNexus is installed on the remote SSH host. BeadSpec+ runs `gitnexus` over SSH in the remote repository; no source files are uploaded to any third-party service.

## Installing and indexing

Open **Code flows** or the **Impact** tab of an issue. If GitNexus is missing or the repository has no index, the setup page lists each step and shows the command before running it. GitNexus can also be installed and updated in [Tools & Updates](./tools-and-updates.md), or configured with a custom path in [Settings → Binary Paths](./settings.md#binary-paths) (a Linux path is used for WSL projects).

BeadSpec+ creates and updates the index with:

```bash
gitnexus analyze --index-only
```

The `--index-only` option keeps project files unchanged. Running `gitnexus analyze` without `--index-only` edits `AGENTS.md` and `CLAUDE.md` and adds agent instruction files to the repository.

### Where the index is stored

- **In the repository:** `.gitnexus/` holds the index database, including copies of source text. `.git/info/exclude` is updated so Git ignores it. Treat `.gitnexus/` with the same care as the source code.
- **In your home directory:** `.gitnexus` holds the list of indexed projects.
- **Network:** BeadSpec+ uploads no source code. All GitNexus commands run on local files.

### Excluding files

To skip generated code, build outputs, or vendored folders, add a `.gitnexusignore` file to the repository root using `.gitignore` syntax. Files larger than 512 KB are skipped automatically.

### Removing the index or GitNexus

Run `gitnexus clean` in the repository to list what will be removed, and `gitnexus clean --force` to delete `.gitnexus/`. Project source files are left unchanged. To remove the program, use **Uninstall** in [Tools & Updates](./tools-and-updates.md).

## Index status and updates

An index describes the repository at one Git commit. Uncommitted edits are excluded, and new commits make the index out of date until it is updated.

When GitNexus is installed for a local, WSL, or SSH repository, the **GitNexus** button in the top bar shows the current state:

| State | Meaning | Action |
|---|---|---|
| `up to date` | The index matches the checked-out commit | **Update index** |
| `<N> behind` / `out of date` | New commits were made after indexing, or another commit is checked out | **Update index** |
| `needs rebuild` | The index cannot be read, for example after an interrupted write | **Rebuild index** |
| `not indexed` | The repository or worktree has no index | **Index this project** |
| `indexing…` | An indexing run is active in the background | Waits for completion |

Select the button to view when the index was built, its symbol and flow counts, and the update button.

- **Update index** runs `gitnexus analyze --index-only`.
- **Rebuild index** runs `gitnexus analyze --index-only --force` to replace an unreadable index.

One indexing run executes per project at a time, in the background, with a 30-minute timeout.

## Code flows

Open **Code flows** in the navigation bar to browse execution paths through the repository (GitNexus calls a flow a "process"). Each flow is an ordered call chain from an entry function to a final function, grouped by its cluster (a set of closely connected functions).

- Use the search, cluster filter, and sort controls above the list to narrow results. See [Search and filters](./views.md#search-and-filters).
- Select a flow to see its ordered steps with symbol name, file path, line number, and an **Open in editor** button.
- Select **Find issues** to search Git history for Beads issues whose commits changed files in the flow, with the overlapping file count for each issue.
- Select **What is GitNexus?** in the header for the built-in summary of storage, licence, limits, and terms.

## Symbol page

Select any step in **Code flows**, or any symbol in an **Impact** report, to open its symbol page.

The header shows the symbol name, kind (such as function, class, or method), source file and line, and an **Open in editor** button. Below the header, three sections list indexed relationships:

- **Callers:** symbols that call this symbol.
- **Calls:** indexed symbols called by this symbol.
- **Flows:** code flows that include this symbol, with its step number and total step count.

Selecting a caller or callee opens its symbol page. Selecting a flow opens that flow.

GitNexus returns at most 30 references in each direction (callers and calls). When that limit is reached, BeadSpec+ displays a notice that additional references may exist.

## Impact

Open an issue and choose the **Impact** tab to inspect what depends on a symbol before changing it.

- **Changed in this issue:** functions and classes changed in commits linked to the issue appear as quick buttons.
- **Symbol search:** type any function, class, or type name and select **Analyze**.
- **Ambiguous names:** when several symbols share a name, BeadSpec+ lists the candidates with their file path, line number, and impacted count so you can pick one.

An Impact report contains:

- **Risk level:** `Low risk`, `Medium risk`, `High risk`, `Critical risk`, or `Risk unknown`, computed from the number of affected symbols and flows. If part of the analysis failed, a notice states that the reported numbers are a lower bound.
- **Used by:** upstream callers grouped by distance (**Directly**, **Through 1 other symbol**, and deeper). Each depth shows the total count and up to 100 symbols.
- **Affected flows:** entry points and flow counts that pass through the symbol.
- **Affected areas:** clusters affected and the symbol count in each.
- **Uses:** downstream indexed symbols called by the target.

Test files are excluded from Impact results. Select any symbol in the report to open its [Symbol page](#symbol-page).

Impact is also linked from two other places:

- **Code changes:** changed functions and classes listed above a diff link directly to **Impact** and **Code flows**. See [Code Changes](./code-changes.md#from-a-change-to-its-impact).
- **Issue descriptions:** indexed symbol names mentioned in an issue description can be inspected in place to view their kind, file, caller count, and a link to **Impact**.

## Limits

- **"No callers" does not prove unused code:** GitNexus records calls found in static analysis. Dynamic dispatch, functions invoked by name (such as job tables), and cross-language calls can be missed. Search the repository text before deleting code.
- **Commit boundary:** uncommitted edits and commits made after the last index update are omitted until the index is updated.
- **File size:** files larger than 512 KB are skipped during indexing.
- **Count-based risk:** risk levels are based on counts of symbols and flows, without accounting for runtime criticality or user impact.
- **Memory and timeout:** indexing stops after 30 minutes. In testing, 601 files used up to 1.8 GB of memory. If indexing runs out of memory or times out, exclude generated or large folders in `.gitnexusignore`.
