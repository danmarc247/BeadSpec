# Harbor sample project

A small fictional project for the browser demo, the documentation screenshots, integration tests and test data mode. Everything in it is invented. Keep it that way: no real names, paths or issues.

| Path | Content |
|---|---|
| `issues.jsonl` | Issues with labels, dependencies and comments, in the format of `bd import`. One issue per line |
| `files/` | The files of the project, including `openspec/`. Copy them as they are |
| `project.json` | Name, issue prefix, author, and the times that belong to the files |
| `trackers.json` | Issues in Linear, Jira, GitHub and GitLab, and the beads they belong to. See `docs/developers/tracker-mocks.md` |

Large projects are not stored here. `test-data/seed.ts` generates extra issues and changes.

`upgrade-postgres` fails OpenSpec validation on purpose: its requirement has no scenario. `offline-tablets` has only a proposal.

## Dates

All times are relative to `referenceTime` in `project.json` (`2026-01-01T00:00:00Z`). To make the project look recent, add the distance between `referenceTime` and now to:

- `created_at`, `updated_at`, `closed_at` and `comments[].created_at` in `issues.jsonl`
- every time in `trackers.json`
- `changeTimes` in `project.json`, which are the modification times of the files in each change

`shiftTime` in `test-data/seed.ts` does this. The dates in the names of archived changes stay as they are.

## Turn it into a project

Tested with bd 1.4.2. `bun run test-data` runs these steps, see `scripts/test-data/create.ts`.

Name the project folder `harbor`. BeadSpec+ filters issues by the labels `repo:harbor` and `worktree:harbor`, which come from the folder name.

1. Remove every environment variable that starts with `BEADS_`, `BD_` or `GIT_`. `BEADS_DIR` would make bd write to another project.
2. Set `DO_NOT_TRACK=1` and `BD_NON_INTERACTIVE=1`. The first one turns off the usage metrics of bd, and with them the files it would add to `~/.beads` and `~/.config/bd`.
3. Create the folder with its own Git repository, before any bd command. Without one, bd uses the workspace of a parent folder.

   ```bash
   git init --template= -b main harbor
   cd harbor
   git config user.name maya
   git config user.email maya@harbor.example
   git config core.autocrlf false
   git config core.hooksPath .git/hooks
   git config commit.gpgsign false
   ```

   `--template=` and `core.hooksPath` keep hooks from the user's Git configuration out. bd needs a name and an email address to commit its files, and skips the commit without them.
4. Copy the content of `files/` and commit it.
5. Create the workspace:

   ```bash
   bd init --prefix harbor --role maintainer --non-interactive --skip-agents --skip-hooks --quiet
   bd context --json
   ```

   `--skip-agents` leaves out `AGENTS.md`, `.claude`, `.codex` and similar files. `--skip-hooks` leaves the Git hooks alone.
   Continue only if `beads_dir` in the output is inside the new folder.
6. Import the issues. bd reads `issues.jsonl`, with shifted times, from standard input:

   ```bash
   bd import -
   ```

With these settings bd still creates `~/.dolt/config_global.json` if it does not exist. Set `HOME` (`USERPROFILE` on Windows) to another folder to avoid that as well.

For a Dolt server instead of the embedded database, add `--server` to `bd init`. This needs `dolt` on the PATH. bd then starts a server for this project; stop it with `bd dolt stop` before you delete the folder.
