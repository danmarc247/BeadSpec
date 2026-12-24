# Agent environments

Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev and Orca are programs that run coding agents, often several at once. They are optional. If you use one, BeadSpec+ shows what works with it, and can open your work in some of them.

Open **Settings → Agent environments** and choose a program. Its page says:

1. what it does
2. what it stores, and where
3. how it works with your tools
4. what works, or works with limits: Beads, OpenSpec, GitNexus, Gas City, BeadSpec+'s MCP server and projects inside WSL
5. what does not work
6. what has not been tested
7. how to set it up, with the exact commands, and which add-ons by other people exist

The page shows which version was checked, and when. The statements come from the documentation and source code of each program, with links. **They were not tried in a running copy**, and newer versions can differ.

## What each one stores

Issues and plans always stay in your project. The programs keep their own data:

| Program | What it stores, and where |
|---|---|
| Herdr in the terminal | Its layout, in `~/.config/herdr/session.json` |
| Herdr desktop app | Its settings, in `~/.config/herdr-app`. Its core keeps the terminals, in `~/.local/state/herdr-core` on Linux and macOS |
| OpenChamber | Settings, sign-ins, project settings and its own plans, in `~/.config/openchamber`. Its docs do not say where conversations are kept |
| T3 Code | Threads and settings, in `~/.t3/userdata` |
| Paseo | Agents and conversations, in `~/.paseo/paseo.db` |
| Rex | Sessions with their history, in `~/.local/state/rex` (Linux), `~/Library/Application Support/rex` (macOS) or `%LocalAppData%\rex` (Windows) |
| Paradev | Projects and workspaces, in `host.db` below `~/.paradev/host`, and worktrees in `~/.paradev/worktrees` |
| Orca | Projects and settings, in `~/.config/orca` (Linux), `~/Library/Application Support/orca` (macOS) or `%APPDATA%\orca` (Windows), and worktrees in `~/orca/workspaces` |

## One setup in the coding agent

MCP servers and skills belong to the coding agent inside the program, for example Claude Code or Codex. Set them up once under [Settings → Coding agents](./coding-agents.md). The exceptions:

| Program | What to know |
|---|---|
| OpenChamber | Set up OpenCode, even if you use Claude in OpenChamber. It ignores the MCP servers and hooks of your Claude Code. |
| T3 Code, Paseo | If you gave them a separate settings folder for an agent, set up the agent for that folder too. |
| Herdr, Rex | Set up the agent on the computer where it runs. The Windows app of Herdr can run agents inside WSL. |
| Paradev | With several Claude or Codex accounts, set up the default one. |
| Orca | For projects inside WSL, on an SSH host or on an Orca server, set up the agent there. |

## Gas City: two different questions

The page keeps them apart. **Gas City runs its agents in this tool** means that the agents of a city work inside the program. **This tool shows and controls Gas City** means that you can look at a city from there.

## Herdr is two programs

Herdr in the terminal and the Herdr desktop app do not share agents, and add-ons for one do not work in the other. The page asks which one you use.

## Look for a program

**Look for …** searches on this computer and, for a project in WSL or on an SSH host, there too. It never starts the program or its server, and it changes nothing. For Paradev it only looks at files. Another program with the same name, such as one of the many called `rex`, is reported as not recognised.

On Linux, Orca's command is `orca-ide`, and `orca` is usually the screen reader of GNOME. BeadSpec+ never starts a program called `orca` that is not part of the Orca app.

## Open your work

Switch on **I use this**. It is off for each program at first. Issues then have a button **Open in**:

| Program | What it opens |
|---|---|
| T3 Code | A draft that names the issue. You send it yourself. The link (`t3code://`) is not in the documentation of T3 Code, so an update could change it. |
| Paseo | The project folder. Copy the prompt and paste it there. |
| Herdr | A new workspace for the project folder, each time you click. |
| Rex | The project folder, on macOS and Windows. |
| OpenChamber | The OpenCode session of an issue, if its assignee is one (`opencode:ses_…`). |
| Paradev | Nothing. It has no way to open a folder from outside. Copy the prompt. |
| Orca | For an issue, a new worktree with the ID of the issue as its name, each time you click. No agent starts, and the setup script of the project does not run. For a project, a new window. Needs the command of Orca (in Orca, **Settings → General → Orca CLI**). |

You see the whole text first. It has the ID and title of the issue, and never its description. Only projects on this computer can be opened, not those in WSL or on an SSH host.

## Add-ons by other people

Each page lists add-ons with author, licence, last activity, and whether they change your data. BeadSpec+ did not test them and does not install them. Read their page before you do. Those for Orca are community plugins that nobody at Orca has reviewed. An add-on without a licence may not be changed or shared.

## Not finished yet

BeadSpec+ does not show whether an agent is working in one of these programs. When one of them shows "idle", the agent is waiting. The status of the issue shows whether the work is done.
