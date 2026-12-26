# MCP server for coding agents

`beadspec-mcp` gives a coding agent the same projects that you see in BeadSpec+: Beads issues, OpenSpec changes, and, where a project has them, its Gas City and GitNexus index. It speaks the [Model Context Protocol](https://modelcontextprotocol.io/) (MCP), which most coding agents support.

It is a separate program and works without the BeadSpec+ app running.

## Set it up

For Claude Code, Codex, OpenCode, Antigravity and Pi, BeadSpec+ does this for you: see [Coding agents](./coding-agents.md). For any other agent:

1. Find the program. It is installed next to the app:

   | System | Path |
   |---|---|
   | Windows | `beadspec-mcp.exe` in the folder that BeadSpec+ was installed to |
   | macOS | `/Applications/BeadSpec.app/Contents/MacOS/beadspec-mcp` |
   | Linux (`.deb`, `.rpm`) | `/usr/bin/beadspec-mcp` |

   With the AppImage, or without an installer, build it from the source code: `cargo build --release --bin beadspec-mcp` in `src-tauri`. The result is in `src-tauri/target/release`.

2. Add it to your agent as a local (stdio) MCP server. Many agents read a configuration like this:

   ```json
   {
     "mcpServers": {
       "beadspec": {
         "command": "/usr/bin/beadspec-mcp",
         "args": []
       }
     }
   }
   ```

3. Ask the agent: "Which BeadSpec+ project is this, and what can I start on?"

If your projects are inside WSL and the agent runs there as well, use a Linux build of the program inside WSL, not the Windows one.

### Options

| Option | Effect |
|---|---|
| `--read-only` | Offers no tool that changes a project |
| `--project <path>` | Also offers this project, and starts with it. Can be repeated |
| `--actor <name>` | Name for changes in Beads. Default: `BEADS_ACTOR`, else `beadspec-mcp` |

## Which project it uses

The server starts with the project of the folder it was started in. In a Git checkout, a linked worktree included, that is the closest project up to the root of the checkout.

An agent can choose another project only if it is one that you added in BeadSpec+, one in the folders where BeadSpec+ looks for projects, or one you named with `--project`.

Tools appear only for what the project has. If you switch off OpenSpec, Gas City or the code views in **Settings → Your view**, their tools disappear as well.

## Tools

| Tool | What it does | Changes the project |
|---|---|---|
| `project_list`, `project_current`, `project_select` | Find and choose a project, and see its modules | No |
| `issue_list`, `issue_ready`, `issue_show` | Read issues, with filters and with the reason why one is ready | No |
| `issue_create`, `issue_comment`, `issue_link` | Add issues, comments and dependencies | Adds |
| `issue_update`, `issue_unlink` | Change status, priority, labels or assignee, and remove a dependency | Yes |
| `decision_list` | List questions that wait for a person | No |
| `decision_answer` | Record your answer. This closes the question | Yes |
| `change_list`, `change_read`, `change_validate`, `change_issues`, `change_task_context` | Read, check, and build budgeted task context packs (with `// REQ-XXX-NNN` code/test lookups) for OpenSpec changes | No |
| `change_link_issue` | Mark an issue as part of a change | Adds |
| `city_overview` | Show the Gas City of the project | No |
| `code_impact` | Show what a code change can affect, from the GitNexus index | No |
| `focus_issue`, `focus_change`, `focus_view` | Show something in the BeadSpec+ window (see below) | No |

There is no tool that deletes anything.

## Let the window follow your agent

Switch on **Settings → Coding agents → Follow MCP context**. An agent can then open an issue, a change or a view in the running BeadSpec+ window, which also switches to the right project. A short message tells you when that happened. The switch is off by default.

The window never comes to the front automatically. If you have an unsaved description, BeadSpec+ stays in that project.

This works between programs of the same user on the same system. An agent inside WSL cannot reach the BeadSpec+ window on Windows yet.

## Safety

- **Other people's changes are kept.** Every update checks that the issue is still the one the server just read. If the agent passes the `revision` it saw, a change since then stops the update. Beads does not count labels, comments and dependencies as part of that revision.
- **Text from a project is marked as data.** Issues and documents can contain instructions meant to mislead an agent. The server returns such text only under `untrusted_data` and tells the agent not to follow it. That lowers the risk but cannot remove it: use `--read-only` for projects with text from people you do not trust.
- **Only project files.** Documents are read from the list of a change. Paths out of the project and links that lead out of it are refused.
- **No network port.** The server talks to the agent through its input and output. The window listens on a private socket or pipe of your user account, and only while the switch is on.

## Error messages

| Message | What to do |
|---|---|
| `no_project` | Start the agent in the project folder, or let it call `project_list` and `project_select` |
| `unknown_project` | Open the project in BeadSpec+ once, or start the server with `--project` |
| `other_project` | The `.beads` folder leads to the data of another project. Choose that project instead |
| `tool_missing` | Install `bd`, or set its path in **Settings → Binary Paths** |
| `module_off` | You switched this module off in BeadSpec+ |
| `conflict` | The issue was changed in the meantime. The agent should read it again |
| `app_not_running` | Start BeadSpec+, then try again |
| `follow_off` | Switch on **Follow MCP context** |
