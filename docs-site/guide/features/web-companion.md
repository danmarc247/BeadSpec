# Web View Companion & Headless Server

BeadSpec+ includes an optional, strictly loopback (`127.0.0.1`) HTTP + Server-Sent Events (SSE) companion server so you can use the full interactive BeadSpec+ UI — or observe multiple projects at once — from any browser or phone over Tailscale Serve or an SSH local port forward.

![Environments & Web View companion server settings](../../public/screenshots/environments-web.webp)

## Security model

- **Off by default** and stopped automatically when BeadSpec+ exits.
- **Loopback only:** refuses any non-`127.0.0.1` bind address.
- **Per-session bearer token:** every API request requires the randomly generated session token in the `Authorization: Bearer …` header (`401` on missing or wrong token).
- **Same-origin enforcement:** rejects cross-origin `Origin` headers with `403`.
- **No external exposure by default:** to reach it from your phone or another laptop, wrap it with Tailscale Serve (`tailscale serve`) or an SSH local port forward (`ssh -L`). Copy-ready commands for both are shown in **Settings → Environments & Web View**.

## Using BeadSpec+ from your phone

When opened on a phone browser, BeadSpec+ automatically adapts to a single-column layout with a bottom navigation bar so you can unblock waiting agents, check plan completion, and inspect issues away from your desk:

| Needs You (Unblock Agents) | Live Progress Dashboard | Unified Work (Mobile Nav) |
|---|---|---|
| ![Needs You inbox on a phone](../../public/screenshots/mobile-needs-you.webp) | ![Progress dashboard on a phone](../../public/screenshots/mobile-progress.webp) | ![Unified Work list on a phone](../../public/screenshots/mobile-work.webp) |

1. Start the companion server from **Settings → Environments & Web View** (or via `beadspec --server`).
2. Expose `http://127.0.0.1:43173` privately to your own devices with `tailscale serve --bg http://127.0.0.1:43173` (or `ssh -N -L 43173:127.0.0.1:43173 <host>`).
3. Open the printed URL on your phone and enter (or use the one-click `#token=` fragment for) the session bearer token.

## Start from the desktop app

1. Open **Settings → Environments & Web View**.
2. Switch on **Web View companion server**.
3. Copy the local URL and session token, or copy the Tailscale Serve / SSH tunnel command.
4. Add additional project folders under **Observed projects** (or click **Add current project**) to monitor multiple repositories from one browser window.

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
| `--dist <dir>` | Optional custom static frontend directory |
| `--idle-timeout <sec>` | Stop after this many seconds without use (`0` = never). An open page counts as use |

On startup, the CLI prints the loopback URL, a one-click `#token=` fragment URL (consumed client-side and stripped from `window.location.hash` immediately), the per-session bearer token, and ready-to-use Tailscale Serve, `ssh -N -L`, and `~/.ssh/config` `LocalForward` commands.

## Full Web App, Multi-Project Observer & performance

- The companion server serves the full BeadSpec+ React SPA over `/api/invoke/<command>` and `/api/events` (SSE), alongside a dedicated Multi-Project Observer view and `/api/health`.
- Multi-project overviews load projects concurrently, and SSE change polling runs only while at least one browser subscriber is connected.
- Static assets use HTTP/1.1 Keep-Alive, `TCP_NODELAY`, `ETag` / `304 Not Modified`, and immutable caching for `/assets/*`.
