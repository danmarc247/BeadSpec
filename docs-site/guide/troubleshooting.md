# Troubleshooting

## bd CLI not found

**Symptom**: The project does not open, and the page says that the program `bd` is missing.

**Fix**:
1. Run `bd --version` in a terminal to check that `bd` 1.3 or newer is installed.
2. If `bd` is installed but not found, enter its full path in **Settings → Binary Paths**, for example `/usr/local/bin/bd`.
3. If `bd` is not installed, install it under **Settings → Tools & Updates**, or see the [Installation guide](./installation.md).

## A project does not open

If the project of your last session cannot be opened, BeadSpec+ shows one page with the reason and the next step. **Try again** is enough when the database was still starting. **Choose** opens another project. The original message is under **Technical details**.

## Beads connection fails

Open **Health → Checks** to inspect read/write transport, journal state and the reported reason. Verify `bd --version` is at least 1.3, check the configured binary path, and reopen the project. For HTTP projects, BeadSpec+ runs its own local `bd serve`. For embedded projects it runs `bd` commands.

A project can use HTTP reads and CLI writes when hooks or maintenance policies require native commands. This is expected and is shown in the connection status.

## The shared Beads server does not accept the token

**Symptom**: A project that was joined with `bd connect` does not open, and the page says that the shared Beads server did not accept the token.

**Fix**:
1. Open the file `~/.config/beads/credentials`, or create it. For a project in WSL or on another computer, it is in the home folder there.
2. Add the lines that BeadSpec+ shows, with your token. The name in brackets is the address of the server with its port:
   ```ini
   [beads.example.com:443]
   password = YOUR_TOKEN
   ```
3. On macOS and Linux, run `chmod 600 ~/.config/beads/credentials`, so that only you can read the file.
4. Choose **Try again**.

`bd` also reads the variable `BEADS_HTTP_TOKEN`, but a program that was not started from a terminal usually does not get it.

## Issues not updating after bd command

- Open **Health → Checks** and choose **Turn on live updates** if journaling is disabled. This is a per-project opt-in and changes the project journal configuration.
- Journal updates should appear promptly. Full refreshes run every 30 seconds, including changes from pull, merge and direct database edits that may not create journal events.
- Return focus to BeadSpec+ or press `⌘R` / `Ctrl+R` to refresh immediately.
- If the connection reports an error, reopen the project and inspect the connection reason.
- For large issue stores, refresh intervals, and safe compaction (`bd gc --skip-decay`), see [Large Projects](./large-projects.md).

## Activity history is incomplete

The activity feed contains retained journal and session activity, bounded to seven days or 5,000 events per project. Events from before journaling was enabled or outside retention may be absent. Open an individual task timeline for native history and comments.

## OpenSpec features missing

**Symptom**: The OpenSpec view does not appear in the navigation, says that OpenSpec is not set up, or its checks fail.

**Fix**:
1. Check that **OpenSpec** and **OpenSpec tab** are on in **Settings → Your view**.
2. If the view says that OpenSpec is not set up in this project, follow the steps there and choose **Look again**.
3. If the checks fail, run `openspec --version` in a terminal to see whether the program is installed and on your `PATH`.
4. If it is installed elsewhere, enter its path in **Settings → Binary Paths**. An empty field means that the `PATH` is used.

## Ruflo panel doesn't appear

**Symptom**: An issue shows no Ruflo notes, although Ruflo is switched on in Settings.

**Fix**:
1. Run `ruflo --version` in a terminal to check that it is installed.
2. If it is installed but not on your `PATH`, enter its path in **Settings → Binary Paths**.
3. If it is not installed, the notes in issues stay hidden, and **Memory** shows how to install it. See [Integrations → Ruflo](./integrations.md#ruflo).

## A Gas City agent does not start on its task

**Symptom**: The agent looks active or idle, but the issue stays open. Or the agent sends the same “BLOCKED” mail again and again.

**Fix**: See [Agents that do not get on](./features/gas-city.md#agents-that-do-not-get-on).

## Launch at login

BeadSpec+ has no setting to start when you log in.

## macOS: App won't open (Gatekeeper)

**Symptom**: macOS says "BeadSpec+ cannot be opened because the developer cannot be verified."

**Cause**: The app is not notarized by Apple.

**Fix**: Run this command in Terminal, then open the app again:
```bash
xattr -dr com.apple.quarantine /Applications/BeadSpec.app
```

## Linux: App won't launch (WebKit missing)

**Symptom**: BeadSpec+ crashes immediately on Linux.

**Fix**: Install the WebKit runtime:
```bash
# Ubuntu/Debian
sudo apt-get install libwebkit2gtk-4.1-0

# Fedora
sudo dnf install webkit2gtk4.1
```

## Reporting a problem

This fork has no public issue list at the moment. If you can fix the problem yourself, open a [pull request](https://github.com/danmarc247/BeadSpecPlus/pulls) and include:
- Your OS and version
- Your BeadSpec+ version, as in the name of the installer
- `bd --version` output
- The error message or a screenshot
