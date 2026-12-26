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

Choose **No project** or the current project name to switch folders. **All projects** opens `/observer`, where you can compare projects and check which tools and versions the host has installed. **Refresh** reloads data.

The workspace opens after the server accepts your token. If your private link has expired, use a fresh link from the host. A temporary network outage leaves the workspace open while the tab reconnects.

**Disconnect** closes the workspace, removes this tab’s token and clears cached queries. The same happens if the server rejects the token on reconnect. Drafts and preferences can remain on the device. On a shared computer, use a private window and close it when you finish.

**Released version 0.6.1** lets you read issues in **All**, **Focus**, **Ready** and **Board**, review individual issue history, check **Progress** and browse **OpenSpec** changes and specifications. **Needs you** includes issue questions, replies and finished plans. It omits commit mentions and Gas City decisions. Items you put off on the desktop may still appear here.

### What changes in the 0.7 preview

The development build adds the features below. An editor link includes reader access. Check the badge each time you switch projects. **View only** means the server will refuse project edits, even if the same link lets you edit another folder.

| Task | Reader | Editor in a granted project | Desktop |
| --- | --- | --- | --- |
| Find an issue | Search by title or ID in the command palette | Same as reader | Same search |
| Trace dependencies | Follow linked issues and expand the dependency graph or list | Same as reader | Also change dependency links |
| Create an issue | View existing issues | Choose a parent, check similar titles and set type, priority, assignee and labels | Also import from a code scan |
| Update an issue | Read details, history and comments | Edit title, description, priority, assignee, labels or status. Comment, close or reopen | Also edit other fields, change several issues, undo supported edits or force a close |
| Respond in **Needs you** | Read issue questions and replies | Answer issue questions and approve or decline supported Gas City requests | Also review commit mentions and manage reminders |
| Work with OpenSpec | Read plans, specifications and coverage | Same as reader | Also import and change plans |
| Inspect a project | See Git, Gas City and saved costs as described below | Same as reader | Also inspect code changes, GitNexus code flows and live agent sessions |

Use the desktop for tool installation, shell commands, agent controls, local agent logs and searches across earlier sessions. The browser hides views that require desktop access.

### Find and link issues

1. Open a host-authorized Beads project. Press **Ctrl+K** or **⌘K** and type an issue ID or part of its title. The server returns up to 20 matches. When you change the search text, old matches disappear while the next results load.
2. Open **Dependencies** on an issue to see what blocks it and what waits for it. You can switch between the graph and a list.
3. With editor access, press **N** to create an issue. Check up to five suggested matches as you type. Choose **Parent issue** to file it under an existing issue.
4. In a description, choose **Link an issue** to insert a Markdown reference. This mentions the issue without making it a blocker.

### Project details

In the 0.7 preview, expand **Missing a project?** on the start page if a folder is absent. The host can register a folder with `--project` or discover projects with `--projects-in`. Adding a folder to the browser’s observer list alone cannot unlock issue lookup, the following project details or editing.

- **Git** shows the branch and short commit ID on the project start page for a regular Linux checkout. Linked worktrees are skipped.
- **Gas City** lists agents, rigs and provider names from the project’s own `city.toml`. Live approval requests appear separately in **Needs you** for editors with a grant on the city root.
- **Costs** shows token counts, turns and estimated spend from BeadSpec+ runs saved on the host. Turn on advanced views to see it. The browser does not scan personal coding-agent logs.

![Browser view of Harbor with two rigs, two agents and one provider](../../public/screenshots/web-city.webp)

## Security model

The desktop server starts only when you switch it on and stops when the app exits. The Linux service runs independently. Both listen on `127.0.0.1`. Use an SSH tunnel or Tailscale Serve to connect from another device.

Every API request needs a valid token. The browser sends it in the `Authorization: Bearer …` header. The server returns `401` for a missing or incorrect token and `403` for a cross-origin request. The desktop creates a session token. The Linux installer saves a token so your link survives restarts.

**Read-only links can still reveal project data.** A reader can add or remove folders in the shared observer list. That list controls what appears in the overview. It does not isolate files on the host. To restrict what the service can read, run it under an account that can access only the intended projects.

## Using BeadSpec+ from your phone

In portrait, tap the project name at the top to change folders. The navigation bar stays at the bottom. In the 0.7 preview, tap **More → Search issues and actions** to search by title or ID.

Open an issue from **All**. In the 0.7 preview, your browser’s **Back** button returns you to the same place in the filtered list. **Forward** reopens the last issue you viewed in that project. To stay on the list after reloading, tap **Back to the list** before you reload.

The issue tabs are **Details**, **Dependencies** and **Activity**. Use the desktop for **Code changes** and **Impact**. With an editor link, tap **+** in **All** to create an issue. Check similar titles and choose a parent before tapping **Create issue**.

| All | Details | New issue |
|---|---|---|
| ![Harbor issue list](../../public/screenshots/mobile-work.webp) | ![Back to the list above the open reservation issue](../../public/screenshots/mobile-detail.webp) | ![A matching reservation issue appears while typing](../../public/screenshots/mobile-create.webp) |

### Connect your phone with Tailscale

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

An ordinary update keeps both links. Supplying `--write-project` replaces the entire list of writable folders and invalidates the old editor link, even when you repeat the same folders. Run `"$installer" update --read-only` to revoke all editor access. The `link` command continues to print the reader link.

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
