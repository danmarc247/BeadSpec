# Code Changes

The **Code changes** tab shows which commits and pull requests belong to an issue or an OpenSpec change, and what they changed. Open it in an issue, or in a change in the OpenSpec view.

BeadSpec+ only reads. It never commits, pushes, comments or changes a pull request.

You can hide this tab and all other Git details with **Git & PR / Code views** in Settings.

## Why something is listed

Each entry shows its reason. Similar titles or dates are not used.

| Reason | Applies to |
|---|---|
| The message, title, description or branch name contains the whole issue ID. `app-1.1` does not match `app-1.10`. | Commits and pull requests |
| It is on, or merges, a branch that the issue has a `branch:` label for. The default branch does not count, because everything is on it. | Commits and pull requests |
| It is the external reference of the issue | Commits and pull requests |
| It changes files in `openspec/changes/<name>`, or names the change as `openspec:<name>` | OpenSpec changes |
| It contains a commit that is listed | Pull requests |

An OpenSpec change also lists what belongs to its issues.

To link a commit, put the issue ID in its message, for example `Refuse double bookings (app-1.1)`.

## Pull requests

Commits come from your local git repository and work offline. Pull requests are optional and need the [GitHub CLI](https://cli.github.com/):

1. Install `gh` on the computer that holds the project. For an SSH or WSL project that is the other computer or the WSL distribution.
2. Sign in there with `gh auth login`.

If `gh` is missing, signed out or offline, the tab says so and still shows the commits. Other hosts than GitHub are not supported.

BeadSpec+ uses the repository of the `origin` remote. If it is a fork, the tab says so and does not show pull requests of the original repository.

BeadSpec+ asks GitHub only when you open the tab. It sends only what it searches for to the GitHub host of your own remote: issue IDs, change names, branch names, commit hashes and the external reference of the issue. An external reference to a commit or to a pull request of another repository is not sent.

## Read a change

Select a commit or pull request to see its files and changed lines. Added lines have a `+` and removed lines a `−`.

| Key | Action |
|---|---|
| `↑` `↓` | Scroll, or go to another file when the file list has the focus |
| `N` / `P` | Next or previous change in the file |
| `Esc` | Back to the list |

Very large changes are cut. BeadSpec+ shows at most 500 files and 2,000 lines per file, says how much is missing, and gives you a command that shows the rest.

Your git settings for external diff programs, text converters and pagers are not used, so opening a change never starts a program from the repository.

## Open a file in your editor

The pencil button next to a file opens it in your editor, at the line of the change. It is also next to the files and requirements in OpenSpec, and next to functions and files in Code flows. The file opens as it is now, so in an older commit the line can have moved.

The first time, BeadSpec+ asks which editor you use. It looks for VS Code, VS Code Insiders, Cursor, Windsurf, VSCodium, Zed, Sublime Text and the editors of JetBrains. You can change your choice in **Settings → Editor**.

For another editor, choose **Another program** and enter its complete path and its arguments. `{file}` and `{line}` are replaced, and a part with spaces goes in double quotes. No shell is involved, so pipes and variables do not work. On Windows the program has to end in `.exe`.

| Project | How the file opens |
|---|---|
| On this computer | In every editor |
| In WSL, from Windows | VS Code opens it in its WSL mode. Others open the Windows path of the file, `\\wsl.localhost\…` |
| On an SSH host | VS Code and Cursor open it in their SSH mode, which needs their SSH extension. If the host has a port of its own, set it in your SSH configuration. Others cannot open it; the message says so and copies the path |

BeadSpec+ opens only files inside the project, its Git repository and its folder `openspec`. A link in the repository that leads anywhere else is refused.

## From a change to its impact

If the project has a [GitNexus](https://www.npmjs.com/package/gitnexus) index, changed functions and classes are listed above the lines. **Impact** shows what uses them, and **Code flows** shows where they are called. Without an index these links are hidden.
