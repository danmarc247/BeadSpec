# Coding agents

BeadSpec+ can set up your coding agents, so that they work with the same issues and plans that you see in the app. Open **Settings → Coding agents**. The command palette has it as **Set up coding agents**.

Each agent gets two things, for your whole user account:

- **A skill**: a short text that tells the agent when and how to use BeadSpec+, and what it must leave to you.
- **MCP tools**: an entry that starts BeadSpec+'s [MCP server](./mcp-server.md).

## Set up an agent

1. Choose **Install** next to the agent. BeadSpec+ shows the exact change. Nothing is written yet.
2. Read it, and choose **Install** again.
3. Do what the message says, for example start a new session.

If the files change between the two steps, BeadSpec+ writes nothing and shows you the change again.

| State | Meaning |
|---|---|
| Not installed | The skill or entry does not exist |
| Ready | It is installed and fits this version of BeadSpec+ |
| Switched off | It is installed, but switched off in the agent |
| Update available | BeadSpec+ wrote it, and has a newer version |
| Edited by you | You changed what BeadSpec+ wrote |
| Not from BeadSpec+ | An entry or file with this name already existed |
| Program is missing | The entry starts a program that is gone |
| File cannot be used | The file has an error or cannot be read. Repair it first |

## What BeadSpec+ changes

| Agent | Skill | MCP entry |
|---|---|---|
| Claude Code | `~/.claude/skills` | `~/.claude.json` (or `~/.claude/.config.json` if you still have that older file), changed by Claude Code's own command |
| Codex | `~/.agents/skills` | `~/.codex/config.toml` |
| OpenCode 1 and 2 | `~/.agents/skills` | `~/.config/opencode/opencode.json` or `opencode.jsonc` |
| Antigravity | `~/.gemini/config/skills` | `~/.gemini/config/mcp_config.json` |
| Pi, from 0.99.0 | `~/.agents/skills` | `~/.pi/agent/mcp.json` |

- Your other settings stay, with comments and order. A link to a file stays a link.
- What you wrote or edited stays, unless you tick **Replace my own version**.
- Before each change to a file, BeadSpec+ keeps a copy of it in the folder `agent-backups` of its data folder. It keeps the newest five for each file. These copies can contain your secrets, and only your user account can read them on macOS and Linux.
- BeadSpec+ never shows settings that are not its own.
- **Remove** takes out only what BeadSpec+ wrote. A skill that another agent still uses stays until you remove it there as well.

## Good to know

- **OpenCode** 1 and 2 write MCP entries differently, and the wrong form can stop OpenCode 1 from starting. For any other version, BeadSpec+ writes nothing. Check the page again after you change between 1 and 2.
- **Antigravity** is found by its `agy` command. With only the app or the editor, the page says “Not found”.
- **Pi** ignores this setup if you use the extension `pi-mcp-adapter`.
- **T3 Code and Paseo** start these same agents with their own settings, so one setup per agent is enough. Two open problems in Paseo can hide the MCP tools from Antigravity. If that happens, ask again.
- **Another settings folder:** an agent that you start with its own folder, for example with `CODEX_HOME`, is not covered by this setup. Each row shows its folder. BeadSpec+ uses such a variable only if BeadSpec+ was started with it too, and only with a full path. Each folder is set up, and removed, on its own.

## Where it works

BeadSpec+ sets up the agents on the computer where the open project lives: this one, a WSL distribution, or an SSH host. The MCP server must be there too:

- **This computer:** it comes with the installed app. The AppImage has no place that lasts, so use the `.deb` or `.rpm` package, or put your own build into `~/.local/bin`.
- **WSL and SSH:** install BeadSpec+'s Linux package there, or put a build into `~/.local/bin`. The Windows program does not work inside WSL.
