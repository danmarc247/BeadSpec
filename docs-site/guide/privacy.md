# Privacy

BeadSpec+ sends no usage statistics and no crash reports, and it has no user accounts. In its default state it opens no connection to the internet.

Some functions need a connection. Each one is listed here, with what is sent and what switches it on. An automatic test in the repository fails when the code gets a new address or a new library for connections that is not on the reviewed list.

## Connections of BeadSpec+

| Contacts | When | What is sent |
|---|---|---|
| `registry.npmjs.org`, `formulae.brew.sh`, `api.github.com`, `raw.githubusercontent.com` | **Check for updates** in [Tools & Updates](./features/tools-and-updates.md#check-for-new-versions), or once a day if **Check for new versions automatically** is on (off at first) | The name of the tool and the version of BeadSpec+ |
| `github.com` (and the GitHub download host it redirects to) | When you click **Download** for a new version of BeadSpec+ in [Tools & Updates](./features/tools-and-updates.md#beadspec-itself). Nothing is downloaded automatically | A request for the signed release manifest and the installer file for this computer |
| Linear, Jira, GitHub or GitLab, at `api.linear.app`, `api.github.com`, `gitlab.com` or the address you enter | When you read from a connected [issue tracker](./features/issue-trackers.md), test the connection, or confirm **Sync…**. Off at first | Your token, for Jira Cloud also your email address, and the name of the team or project. Read-only by default; writes occur only when you explicitly confirm Push or Two-way sync after reviewing the `--dry-run` preview |
| `registry.gascity.com`, or an HTTPS pack registry configured in Gas City (`registries.toml`) | When you open the tab [Packs](./features/packs.md) of Gas City, at most once an hour, or when you refresh it | A request for the registry file (`registry.toml`), with the version of BeadSpec+ |
| The HTTPS address saved in a remote Gas City context (`contexts.toml`) | When you inspect or pause a remote city in [Gas City](./features/gas-city.md). A saved credential or write-grant helper runs only after confirmation | Requests for the city's status or pause state, and any authorization or write-grant header returned by the helper |

As with every request on the internet, the other side also sees your IP address.

The servers of Beads and Gas City that BeadSpec+ contacts run on your computer. If a different address is configured for the Gas City supervisor, BeadSpec+ uses that address.

The **Web View companion server** in Settings is off by default. When started, it binds to `127.0.0.1` only, requires a per-session bearer token in the `Authorization` header (never in URL query parameters), rejects cross-origin requests, and stops when BeadSpec+ exits. The browser connects to the server through its local address or a tunnel you configure, such as Tailscale Serve or `ssh -L`.

In the 0.7 preview, desktop and Web View share the same command definitions. Web View checks whether the server supports a command before sending its arguments. The browser refuses redirects for sign-in, commands and live events. The server checks its own permissions on each request. [Compare reader and editor access](./features/web-companion.md#what-it-shows).

The standalone Linux service can store a persistent reader token. In 0.7 an operator can also [grant editor access](./features/web-companion.md#editor-access) to specific local projects. Keep both links private. A reader link can reveal project data, and an editor link can authorize changes. The project grants restrict writes. The list in the observer is not a boundary for read access. Use a separate operating system account or mount only the projects you want the server to see.

Release automation checks the application, documentation site and Rust dependencies against known advisories. Browser tests flag unexpected requests to other origins. The Linux smoke test traces the server and its child processes while they discover projects and tools. These checks cover those scenarios only.

The optional **Local coding-agent token logs** scanner in **Costs** / **Settings → Coding agents** is off by default. When enabled, it reads token counts and model names locally from `~/.claude`, `~/.codex`, and OpenCode files with bounded size/file caps, zero network calls, zero child processes, and never reads, returns, or stores prompt text or secrets.

## Connections of programs that BeadSpec+ starts

| Program | When | Contacts |
|---|---|---|
| `git` | When you view Gas City packs, clone a Gas City rig or use a Git-backed OpenSpec store | The repository of the pack, rig or store. For public packs no name, password or token is sent |
| `gh` | When you open **Code changes** in an issue | GitHub, with your sign-in of `gh`. The ID of the issue, its commits and its branches are sent to find the pull requests |
| `ssh` | While a project on an SSH host is open, or when you test a connection | The host you entered |
| `bd` | When a project was joined to a server with `bd connect`, or its Beads settings have a remote with automatic push | That server or remote |
| `gc` | When you add, update or repair a pack, manage pack registries, check your registry account or publish a pack, or run a network command in **All commands** | The repository of the pack, the configured registry or the configured remote city |
| `openspec` | When you run a command in **All commands** that uses a remote (such as a Git-backed OpenSpec store) | The configured remote |
| npm, Homebrew, winget, `curl`, PowerShell and other installers | When you confirm an install or update in Tools & Updates | The package source or official install script (such as `raw.githubusercontent.com` for Beads or `openspec.dev` for OpenSpec) |
| Saved credential or write-grant helpers in Gas City `contexts.toml` | When you confirm access to a remote city that uses a helper or credential provider | Whatever identity service the helper uses |

If you set up [chat from Slack and Discord](./features/gas-city-chat.md) or the GitHub pack for Gas City, services of Gas City on the computer of the city connect to Slack, Discord or GitHub. They send and receive messages or events for the channels and repositories you connect, including while BeadSpec+ is closed. BeadSpec+ passes your tokens and rules to those services and does not contact Slack, Discord or GitHub's intake service itself.

The agents of a city and the coding agents you use have connections of their own, for example to the providers of their models.

## Usage statistics of other tools

Several tools send anonymous usage statistics to their makers unless this is switched off. BeadSpec+ runs some of them often, so it switches the statistics off for every command that it starts, on this computer, in WSL and on SSH hosts. It sets these variables for the command only:

| Tool | Variables |
|---|---|
| All that follow the convention | `DO_NOT_TRACK=1` |
| Beads | `BD_DISABLE_METRICS=1` |
| Dolt, also inside Beads | `DOLT_DISABLE_EVENT_FLUSH=1`, `DOLT_EVENTS_EMITTER=null`, `DOLT_METRICS_DISABLED=1`, `DOLT_DISABLE_VERSION_CHECKS=1` |
| OpenSpec | `OPENSPEC_TELEMETRY=0`, `OPENSPEC_NO_UPDATE_CHECK=1` |
| Gas City | `GC_DISABLE_USAGE_METRICS=1` |
| GitNexus | `GITNEXUS_NO_UPDATE_NOTIFIER=1`, `SCARF_ANALYTICS=false` |
| Ruflo | `RUFLO_FUNNEL=0`, `CLAUDE_FLOW_AUTO_UPDATE=false` |
| GitHub CLI | `GH_TELEMETRY=false`, `GH_NO_UPDATE_NOTIFIER=1` |
| Homebrew, npm | `HOMEBREW_NO_ANALYTICS=1`, `NPM_CONFIG_UPDATE_NOTIFIER=false` |
| Coding agents (Claude Code, OpenCode) | `DISABLE_TELEMETRY=1`, `DISABLE_ERROR_REPORTING=1`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `OPENCODE_DISABLE_AUTOUPDATE=1` |

Limits:

- Your settings for these tools stay unchanged. Commands in your own terminal send what the tools send by default. To switch that off, set the variables in your shell, or use the commands of the tools: `bd metrics off`, `gc metrics off`, `dolt config --global --add metrics.disabled true`.
- When BeadSpec+ reads your Gas City usage-report setting on the **Computer** tab, or runs `gc metrics` in **All commands**, `DO_NOT_TRACK` and `GC_DISABLE_USAGE_METRICS` stay at your own environment's values so the real setting is shown.
- A database server or a city that was already running keeps the settings it was started with.
- Dolt still writes its events to a file on your computer. A later `dolt` command in your own terminal can send them, unless `metrics.disabled` is set.
- winget can be switched off only in its own settings file, which BeadSpec+ does not change.
- Programs that you open from BeadSpec+, such as an editor, a terminal or an agent environment, keep their own settings.

## Links and pictures in texts

A picture on the internet could tell its server that an issue was read. BeadSpec+ does not load remote pictures. It shows their name, and a click opens the address in your browser. Links open in your browser too.

## Coding agents and the MCP server

`beadspec-mcp` opens no network connection of its own. It exchanges data with the coding agent that starts it, and starts `bd` and `openspec` in the same way as the app. What the agent reads can be sent to the provider of its model. See [MCP server](./mcp-server.md).

## The installer on Windows

BeadSpec+ shows its window with WebView2, which is a part of current versions of Windows. If it is missing, the installer downloads it from Microsoft. WebView2 is updated by Microsoft and follows the diagnostic settings of Windows.
