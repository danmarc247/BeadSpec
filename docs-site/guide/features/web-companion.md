# Web View Companion & Headless Server

BeadSpec+ includes an optional, strictly loopback (`127.0.0.1`) HTTP + Server-Sent Events (SSE) companion server so you can look at your projects from any browser or phone over Tailscale Serve or an SSH local port forward. Desktop and standard headless links are read-only. The 0.7 headless server can also issue a separate editor link.

![Environments & Web View companion server settings](../../public/screenshots/environments-web.webp)

## What it shows

| In the Web View | Only in the app |
|---|---|
| Needs you (without commits and Gas City), All, Focus, Ready and Board | Code changes and impact of an issue |
| An issue with its details, dependencies and activity | What you put off until later: the Web View shows it as open |
| Progress, OpenSpec and costs from saved BeadSpec+ runs | Health, Activity, Code flows, Memory and personal agent log scanning |
| Gas City configuration overview | Live Gas City management and session controls |
| The overview of several projects at `/observer` | Plan authoring, tool installation and command execution |

The table describes a reader link. Choose **No project** at the top to pick a workspace. Expand **Missing a project?** for Linux discovery instructions. Browser navigation omits desktop-only views. An old link to one of them opens an available view instead.

### Project details

On a Linux host, the project start page can show a Git branch and short commit ID for a regular checkout. Linked worktrees are skipped. **Gas City** shows the agents, rigs and provider names configured in the project’s own `city.toml`. **Costs** uses saved BeadSpec+ runs on that host. Enable advanced views to see Costs. These reads require a project added by the host. Adding a folder to the browser’s observer list cannot grant them.

![Browser view of Harbor with two rigs, two agents and one provider](../../public/screenshots/web-city.webp)

## Security model

- **Read-only by default.** Adding a project to the observer never grants edit rights.
- **Off by default** and stopped automatically when BeadSpec+ exits.
- **Loopback only:** refuses any non-`127.0.0.1` bind address.
- **Per-session bearer token:** every API request requires the randomly generated session token in the `Authorization: Bearer …` header (`401` on missing or wrong token).
- **Same-origin enforcement:** rejects cross-origin `Origin` headers with `403`.
- **No external exposure by default:** to reach it from your phone or another laptop, wrap it with Tailscale Serve (`tailscale serve`) or an SSH local port forward (`ssh -L`). Copy-ready commands for both are shown in **Settings → Environments & Web View**.

## Using BeadSpec+ from your phone

When opened on a phone browser, BeadSpec+ automatically adapts to a single-column layout with a bottom navigation bar so you can check progress and read issues away from your desk:

| Needs you | Progress | Work |
|---|---|---|
| ![Needs you on a phone](../../public/screenshots/mobile-needs-you.webp) | ![Progress dashboard on a phone](../../public/screenshots/mobile-progress.webp) | ![Unified Work list on a phone](../../public/screenshots/mobile-work.webp) |

1. Start the companion server from **Settings → Environments & Web View** (or via `beadspec --server`).
2. Expose `http://127.0.0.1:43173` privately to your own devices with `tailscale serve --bg http://127.0.0.1:43173` (or `ssh -N -L 43173:127.0.0.1:43173 <host>`).
3. Open the printed URL on your phone and enter (or use the one-click `#token=` fragment for) the session bearer token.

## Start from the desktop app

1. Open **Settings → Environments & Web View**.
2. Switch on **Web View companion server**.
3. Copy the local URL and session token, or copy the Tailscale Serve / SSH tunnel command.
4. Add additional project folders under **Observed projects** (or click **Add current project**) to monitor multiple repositories from one browser window.

## As a service, on WSL or a Linux server

The small program `beadspec-server` needs no desktop. [Install it with one command, or let your agent do it](../installation.md#option-c-in-the-browser-for-wsl-and-linux-servers). It takes the same options as below, without `--server`.

The page `/observer` shows all projects, which tools each one uses, and which versions are installed on that computer.

## Editor access

With the 0.7 Linux installer, grant access to one local project at a time. Repeat `--write-project` in the same command for every project you want to edit. The private link grants access to the whole set. Keep it out of tickets, logs and screenshots.

```bash
installer="$HOME/.local/share/beadspec-server/current/headless.sh"
"$installer" update --write-project "$HOME/projects/my-project"
"$installer" editor-link
```

Check for the **Editor** badge beside the project name. Open **All** and choose **New issue**. You can set priority, assignee and labels as you create it, then choose **Open it** to continue. You can also edit the title or description, close and reopen an issue, add comments and answer supported questions. Bulk edits and forced closes stay in the desktop app.

![Creating a Beads issue in the browser](../../public/screenshots/web-create.webp)

Gas City session approvals require an explicit grant on the city root. The server checks desktop project permissions on each request. For worktrees that redirect Beads, grant access to the actual workspace. A project found by discovery alone stays read-only. Use the desktop for actions the server does not offer.

![Editor access in Needs you with an issue question and a Gas City decision](../../public/screenshots/web-editor.webp)

A plain update keeps both links. Specifying a new set of projects invalidates the previous editor link. To revoke editor access entirely, run `"$installer" update --read-only`. The usual `link` command still prints the reader link.

## Headless CLI server (`--server`)

You can run the companion server without opening the desktop window:

```bash
beadspec --server --port 43173 --project /path/to/repo-a --project /path/to/repo-b
```

| Flag | Description |
|---|---|
| `--server` / `--serve` | Run the headless loopback companion server until `Ctrl+C` |
| `--port <port>` | Loopback port on `127.0.0.1` (defaults to `43173`; automatically tries `port..port+9` if busy, or `0` for an ephemeral port) |
| `--project <path>` / `-p <path>` | Add a project folder to observe (repeatable for multi-project observation) |
| `--projects-in <dir>` | Find the projects directly inside a folder that use Beads, OpenSpec, Gas City or GitNexus. Looks again once a minute (repeatable) |
| `--token-file <file>` | Keep the token in this file, so that the link stays the same. Needs a free port, and does not print the token |
| `--write-project <path>` | Allow supported edits for this local project only. Repeat for each grant. |
| `--write-token-file <file>` | Private editor token file, required with write grants. Print its link with `--link --token-file <file>`. |
| `--link` | Print the link for `--token-file` and `--port`, and exit |
| `--dist <dir>` | Optional custom static frontend directory |
| `--idle-timeout <sec>` | Stop after this many seconds without use (`0` = never). An open page counts as use |

Without a token file, the CLI prints the loopback URL, a one-click `#token=` fragment URL (consumed client-side and stripped from `window.location.hash` immediately), the per-session bearer token, and ready-to-use Tailscale Serve, `ssh -N -L`, and `~/.ssh/config` `LocalForward` commands.

## How it works

- The companion server serves the BeadSpec+ web app, which reads over `/api/invoke/<command>` and `/api/events` (SSE), alongside a dedicated Multi-Project Observer view and `/api/health`.
- Multi-project overviews load projects concurrently, and SSE change polling runs only while at least one browser subscriber is connected.
- Static assets use HTTP/1.1 Keep-Alive, `TCP_NODELAY`, `ETag` / `304 Not Modified`, and immutable caching for `/assets/*`.
