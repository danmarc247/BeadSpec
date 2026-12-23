# Dolt Recovery

BeadSpec opens projects through Beads, with its own local `bd serve` or with `bd` commands. It does not start a Dolt server for embedded projects. **Health → Checks** shows the connection and its errors.

If a project cannot be opened, BeadSpec shows a page with the reason and the next step. See [A project does not open](/guide/troubleshooting#a-project-does-not-open).

## Recovery dialog

The dialog **Dolt Server Recovery Required** is for a Dolt server that is left over from an earlier run and blocks the database. It shows the state of the server, the last lines of its error output, and the processes that were found, each marked **Safe** or **Unsafe** to end.

| Button | Effect |
|---|---|
| **Retry** | Connects to the project again |
| **Force kill & retry** | Ends the leftover server processes and connects again. Not offered when the server could not be started |
| **Open recovery log** | Shows the log file in its folder, on macOS |
| **Quit app** | Closes BeadSpec |

If this fails repeatedly:
- Check whether another process uses the Dolt port: `lsof -i :PORT` (macOS and Linux)
- Set the path of the right Dolt version in **Settings → Binary Paths**

## Recovery log

Recovery events are written to `recovery.log`:

| System | Folder |
|---|---|
| macOS | `~/Library/Logs/BeadSpec` |
| Linux | `~/.local/share/BeadSpec` |
| Windows | `%LOCALAPPDATA%\BeadSpec\Logs` |

## Troubleshooting

See [Beads connection fails](/guide/troubleshooting#beads-connection-fails).
