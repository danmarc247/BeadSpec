# Web View Companion & Headless Server

BeadSpec+ includes an optional, strictly loopback (`127.0.0.1`) HTTP + Server-Sent Events (SSE) companion server so you can observe one or more projects in a browser, over Tailscale Serve, or through an SSH local port forward — either from the desktop app or as a headless CLI server.

## Security model

- **Off by default** and stopped automatically when BeadSpec+ exits.
- **Loopback only:** refuses any non-`127.0.0.1` bind address.
- **Per-session bearer token:** every API request requires the randomly generated session token in the `Authorization: Bearer …` header (`401` on missing or wrong token).
- **Same-origin enforcement:** rejects cross-origin `Origin` headers with `403`.
- **No external exposure by default:** to view from another device, use Tailscale Serve (`tailscale serve`) or an SSH local port forward (`ssh -L`). Copy-ready commands for both are shown in **Settings → Environments & Web View**.

## Start from the desktop app

1. Open **Settings → Environments & Web View**.
2. Switch on **Web View companion server**.
3. Copy the local URL and session token, or copy the Tailscale Serve / SSH tunnel command.
4. Add additional project folders under **Observed projects** (or click **Add current project**) to monitor multiple repositories from one browser view.

## Headless CLI server (`--server`)

You can run the companion server without opening the desktop window:

```bash
beadspec --server --port 7788 --project /path/to/repo-a --project /path/to/repo-b
```

| Flag | Description |
|---|---|
| `--server` / `--serve` | Run the headless loopback companion server until `Ctrl+C` |
| `--port <port>` | Loopback port on `127.0.0.1` (defaults to `43173`; automatically tries `port..port+9` if busy, or `0` for an ephemeral port) |
| `--project <path>` / `-p <path>` | Add a project folder to observe (repeatable for multi-project observation) |
| `--dist <dir>` | Optional custom static frontend directory |
| `--idle-timeout <sec>` | Optional auto-stop timeout in seconds for ad-hoc headless runs (`0` = disabled) |

On startup, the CLI prints the loopback URL, a one-click `#token=` fragment URL (consumed client-side and stripped from `window.location.hash` immediately), the per-session bearer token, and ready-to-use Tailscale Serve, `ssh -N -L`, and `~/.ssh/config` `LocalForward` commands.

## Multi-project observation & performance

- The companion server serves `/api/health`, `/api/invoke/<command>`, `/api/events` (SSE), and a built-in OLED Multi-Project Observer UI.
- Multi-project overviews load projects concurrently, and SSE change polling runs only while at least one browser subscriber is connected.
- Static assets use HTTP/1.1 Keep-Alive, `TCP_NODELAY`, `ETag` / `304 Not Modified`, and immutable caching for `/assets/*`.
