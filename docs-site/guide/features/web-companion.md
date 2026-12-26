# Web View Companion & Headless Server

Open your projects in a browser while BeadSpec+ runs on the computer that stores them. **Version 0.6.1 is read-only in the browser.** You can track work from your phone or use a Windows browser to view projects in WSL.

[Start Web View from the desktop app](#start-from-the-desktop-app) or [install the Linux service](#as-a-service-on-wsl-or-a-linux-server). Both give you a private link. Anyone with the link can read project data, so keep it out of tickets, logs and screenshots.

![Environments & Web View companion server settings](../../public/screenshots/environments-web.webp)

## Where do I get a token?

The plain server address opens a sign-in screen. If you have the full private link, open it in your browser’s address bar. It signs you in automatically.

- **WSL or Linux service** — In the account that installed the service, run `cat ~/.config/beadspec-server/token`. Paste the output into the token field and choose **Connect** for read-only access.
- **Desktop** — Open **Settings → Environments & Web View** and copy the session token from the running server.
- **Editor access in the 0.7 preview** — If editing is enabled, run `~/.local/share/beadspec-server/current/headless.sh editor-link` on the host. Open the link it prints.

If someone else runs the server, ask them for a private link. Keep it out of chats, logs and screenshots.

![Web View sign-in help in the 0.7 preview](../../public/screenshots/web-connect.webp)

## What it shows

In 0.6.1, pick a project from the top of the page. Open **All**, **Focus**, **Ready** or **Board** to find issues and inspect their details, dependencies and activity. **Progress** shows how work is moving. **OpenSpec** shows plans and specifications.

**Needs you** omits commits and Gas City decisions. Items you put off in the desktop app may still appear open in the browser. Use the desktop for edits, code changes, agent controls, tool installation and local agent logs.

Open `/observer` to compare projects and see which tools and versions the host has installed.

### Project details

**0.7 preview** — The development build hides desktop-only views. Choose **No project** at the top to select a workspace. If your folder is missing, expand **Missing a project?** on the start page for setup help.

On a Linux host, the preview adds three ways to check a project.

- **Git** shows the branch and short commit ID on the project start page for a regular checkout. Linked worktrees are skipped.
- **Gas City** lists the agents, rigs and provider names from the project’s own `city.toml`.
- **Costs** shows saved BeadSpec+ runs on the host. Turn on advanced views to see it.

These details are available for projects the host has authorized. Adding a folder to the browser’s observer list cannot grant access to them.

![Browser view of Harbor with two rigs, two agents and one provider](../../public/screenshots/web-city.webp)

## Security model

The desktop server starts only when you switch it on and stops when the app exits. The Linux service runs independently. Both listen on `127.0.0.1`. Use an SSH tunnel or Tailscale Serve to connect from another device.

Every API request needs a valid token. The browser sends it in the `Authorization: Bearer …` header. The server returns `401` for a missing or incorrect token and `403` for a cross-origin request. The desktop creates a session token. The Linux installer saves a token so your link survives restarts.

**Read-only links can still reveal project data.** The observer list controls what appears in the overview. It does not isolate files on the host. To restrict what the service can read, run it under an account that can access only the intended projects.

## Using BeadSpec+ from your phone

On a phone, the page uses a single column with navigation at the bottom.

| Needs you | Progress | Work |
|---|---|---|
| ![Needs you on a phone](../../public/screenshots/mobile-needs-you.webp) | ![Progress dashboard on a phone](../../public/screenshots/mobile-progress.webp) | ![Unified Work list on a phone](../../public/screenshots/mobile-work.webp) |

1. Start the server from **Settings → Environments & Web View** or run `beadspec --server`. Check the port it prints.
2. On the host, run `tailscale serve --bg http://127.0.0.1:43173`. Substitute your actual port if it differs.
3. On a phone connected to your tailnet, open the HTTPS address Tailscale prints and enter the session token.

If you use an SSH client with local port forwarding, run `ssh -N -L 43173:127.0.0.1:43173 <host>` on the viewing device and open the local link there.

## Start from the desktop app

1. Open **Settings → Environments & Web View**.
2. Switch on **Web View companion server**.
3. Open the local link in your browser. If you connect from another device, copy the Tailscale Serve or SSH command from Settings.
4. Under **Observed projects**, choose **Add current project** or add more folders to the overview.

## As a service, on WSL or a Linux server

[Install the standalone Linux server](../installation.md#option-c-in-the-browser-for-wsl-and-linux-servers) in the environment where your projects live. It runs without a desktop. The `beadspec-server` binary takes the options below without the `--server` flag.

## Editor access

::: warning 0.7 preview
Editor links require both the new Linux installer and a 0.7 server. Use these commands after 0.7 ships. Until then, `update` downloads 0.6.1.
:::

Keep using the standard link for read-only access. To create a separate editor link, replace `my-project` with your local project folder. Repeat `--write-project` in the same command for every folder you want to edit. One editor link covers the whole set.

```bash
installer="$HOME/.local/share/beadspec-server/current/headless.sh"
"$installer" update --write-project "$HOME/projects/my-project"
"$installer" editor-link
```

Open the editor link and check for the **Editor** badge beside the project name. In **All**, select **New issue**. Set the priority, assignee and labels, then choose **Open it** to continue.

You can also change the title or description, close and reopen an issue, add comments and answer supported questions. Use the desktop for bulk edits and forced closes.

![Creating a Beads issue in the browser](../../public/screenshots/web-create.webp)

To approve Gas City sessions, grant access to the city root. If a worktree redirects Beads to another workspace, grant access to that workspace. The server checks desktop project permissions on each request. Discovery alone never enables editing.

![Editor access in Needs you with an issue question and a Gas City decision](../../public/screenshots/web-editor.webp)

An ordinary update keeps both links. Replacing the list of writable projects invalidates the previous editor link. Run `"$installer" update --read-only` to revoke all editor access. The `link` command continues to print the reader link.

## Headless CLI server (`--server`)

Run the server without opening the desktop window. Replace each example path with a project folder.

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
| `--write-project <path>` | **0.7 preview** — Allow supported edits for this local project only. Repeat for each grant. |
| `--write-token-file <file>` | **0.7 preview** — Private editor token file, required with write grants. Print its link with `--link --token-file <file>`. |
| `--link` | Print the link for `--token-file` and `--port`, and exit |
| `--dist <dir>` | Optional custom static frontend directory |
| `--idle-timeout <sec>` | Stop after this many seconds without use (`0` = never). An open page counts as use |

Without a token file, the server prints the local address, a session token and a link that includes `#token=`. The browser saves the token for that tab and removes it from the address bar. The terminal also shows commands for Tailscale Serve, `ssh -N -L` and a `LocalForward` entry for `~/.ssh/config`.

## How it works

- The browser requests data from `/api/invoke/<command>` and receives server-sent events (SSE) from `/api/events`. The health check uses `/api/health`.
- The overview loads projects in parallel. The server checks for changes while at least one browser is listening for events.
- Static assets use HTTP/1.1 Keep-Alive, `TCP_NODELAY`, `ETag` / `304 Not Modified`, and immutable caching for `/assets/*`.
