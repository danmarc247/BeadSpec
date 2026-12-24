# Tools & Updates

**Settings → Tools & Updates** lists the programs that BeadSpec+ works with, their installed and newest versions, and the commands that install, update or remove them. It also shows new versions of BeadSpec+.

![Tools & Updates with several updates](../../public/screenshots/tools-updates.webp)

The tools are searched where the open project lives: on this computer, in WSL or on an SSH host. The badge above the list names the place.

## What is listed

| Group | Tools |
|---|---|
| Tools that BeadSpec+ shows | Beads, OpenSpec, Gas City, GitNexus |
| Helper programs | Dolt, Ruflo, GitHub CLI |
| Coding agents | Claude Code, Codex, OpenCode, Antigravity, Pi |
| Agent environments | Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev, Orca |

Only the command-line programs are listed. Desktop apps of the same tools install their own updates.

Paradev is not started to read its version, because its command can change files. Its version is shown only for copies from Homebrew.

The command of Orca is `orca-ide` on Linux and `orca` on macOS and Windows. Other programs are called `orca` too, such as the screen reader of GNOME. BeadSpec+ recognises Orca by its folder and does not start the others. Orca is updated in Orca itself.

## How a copy was installed

An update has to use the same installer as the copy that is there. BeadSpec+ reads the installer from the real location of the program, behind all links, and on Linux also from the package database.

| Installed with | Update | Go back to the old version |
|---|---|---|
| npm, Bun, pnpm, Yarn 1 | Button | Yes |
| Homebrew, winget, Scoop | Button | No |
| The tool's own installer, if it has an update command that asks no questions | Button | No |
| apt, dnf | Command to copy, because it needs an administrator password | No |
| Nix, mise, asdf, Chocolatey, unknown | Link to the instructions | No |

If there is no button, the reason is shown, with the official command if there is one.

Linux distributions have their own package of GitHub CLI, often in an older version. Such a copy is not compared with the newest release, because apt and dnf cannot install that release. New versions are shown for copies from the repository of GitHub CLI.

The [setup page of a tool](../integrations.md#the-setup-page-of-a-tool) uses the same commands.

## Install, update or remove one tool

1. Choose the button next to the tool. The command is shown, with the place where it runs and what to consider.
2. Choose **Run this command**.
3. The program is checked again afterwards. The result is **Done** only if the new version is there.

If the command would be a different one by then, or the tool was started in the meantime, nothing is run.

## Update several tools

**Update all…** appears when two or more updates are available. It lists each update with the old and the new version, the command, notes and the release notes.

These updates have a warning and are not selected at first:

- The tool is running, or it is not known whether it is running. This matters for coding agents, agent environments, Gas City and Dolt servers.
- The first number of the version changes.
- The version of Beads is newer than the one BeadSpec+ was tested with.

The selected updates run one after another. If one fails, the next one still runs. **Stop** ends the running command and starts no further update. Each entry shows its own result.

## Go back

After an update of a copy from npm, Bun, pnpm or Yarn, **Go back to** installs the version that was there before. The other installers cannot install a chosen older version. This is stated before the update.

## Check for new versions

**Check for updates** requests the newest versions once.

**Check for new versions automatically** is off at first. It can be turned on here or during the setup. BeadSpec+ then checks:

- at most once a day for each installed tool
- only where the open project lives. An SSH host is contacted only while one of its projects is open
- only the version. Nothing is installed

New versions are counted next to **Tools & Updates** and listed once under the bell. If a site cannot be reached or refuses the request, the last known version stays and the check is repeated after an hour, without a message.

The versions come from the npm registry, formulae.brew.sh and GitHub, depending on the installer. The request contains the name of the package and the version of BeadSpec+, and no data about you or your projects.

## BeadSpec+ itself

The page shows the installed version of BeadSpec+ and, for a new release, its changes. How the update works depends on the installed copy:

| Installed copy | Update |
|---|---|
| Windows, `.exe` | In BeadSpec+ |
| macOS, from the `.dmg` | In BeadSpec+ |
| Linux, AppImage | In BeadSpec+ |
| `.deb`, `.rpm` | Download the file, then run the command that is shown |
| Homebrew | Run the command that is shown |
| Windows, `.msi`, or built from source | Download page |

Releases without signed update files also lead to the download page.

![The download of a new version is ready](../../public/screenshots/app-update.webp)

To update in BeadSpec+:

1. Choose **Download**. The progress is shown, and **Cancel** stops it. BeadSpec+ then checks the signature of the file. A file with a wrong signature is deleted.
2. Choose **Install and restart**. BeadSpec+ closes, and the new version opens.

Nothing is downloaded or installed without these two clicks. The second button stays off while a text is not saved or a command is running. The page lists what is still open. On Windows, sessions of coding agents that use the MCP server of BeadSpec+ have to be ended too.

On macOS, the app must be in a folder such as **Applications**, not on the disk image. macOS may ask for an administrator password. The app is not notarized by Apple, so macOS may also ask again for permissions that it had before.
