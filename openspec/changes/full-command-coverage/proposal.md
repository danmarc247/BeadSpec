## Why
Coverage of Gas City and OpenSpec was listed by hand. Each check found further commands and flags that BeadSpec+ did not offer, and nothing failed when one was missing.

## What Changes
- Add a catalogue of every `gc` 1.5.3 and `openspec` 2.4.2 command with its arguments and flags. It is generated from the help of the installed programs and combined with a reviewed risk, group and title for each command.
- Offer every command in the Gas City and OpenSpec views as a form with a preview, a confirmation where it changes something, its output and a way to stop it.
- Open commands that need a terminal in the user's terminal, or copy them.
- Mark commands that only agents and hooks use, and say why.
- Fail generation and tests when a command or flag has no entry.
- Add views of their own where a form is not enough: work in external OpenSpec stores, store setup and removal, lifecycle actions, sign-in, remote connection settings, pack registries and extension setup.

## Capabilities
### New Capabilities
- `cli-command-catalogue` offers every command of both programs with a risk and a confirmation.

## Non-goals
- A free shell. Only programs, commands and flags in the catalogue can run.
- An embedded terminal.
- Publishing packs or creating GitHub issues in real projects as part of tests.

## Impact
New Tauri commands `list_cli_commands`, `preview_cli_command`, `run_cli_command`, `open_cli_in_terminal` and `cancel_cli_command`. New React component `CommandCatalogue`, used in `GasCityView` and `WorkspaceTools`. No new dependency.
