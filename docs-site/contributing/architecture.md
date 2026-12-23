# Architecture

BeadSpec is a [Tauri 2](https://tauri.app/) application: a Rust backend and a web frontend in the web view of the system.

## Directory layout

```
beadspec/
├── src/                  # React/TypeScript frontend
│   ├── components/       # React components
│   ├── contexts/         # React context providers (Settings, HashState, Density)
│   ├── hooks/            # Custom React hooks (TanStack Query wrappers)
│   ├── demo/             # Fake backend for the browser demo and UI tests (never released)
│   ├── stores/           # Zustand UI state stores
│   │   ├── workspace.ts      # Multi-tab/pane workspace state
│   │   ├── settingsStore.ts  # App settings (persisted via @tauri-apps/plugin-store)
│   │   └── zoomStore.ts      # Zoom level
│   ├── lib/ utils/       # Helpers and utilities
│   │   └── paneTree.ts       # Pane tree data structure (split, close, move)
│   ├── bindings.ts       # Generated Tauri IPC types (DO NOT EDIT MANUALLY)
│   ├── ipc.ts            # IPC wrapper
│   ├── App.tsx           # Root component (main window)
│   └── QuickCaptureApp.tsx # Separate entry for the Quick Capture window
│
├── src-tauri/            # Rust Tauri backend
│   ├── src/
│   │   ├── bd/           # Beads HTTP/CLI transport, compatibility and runner
│   │   ├── commands/     # Tauri IPC command handlers
│   │   │   ├── app.rs        # Focus, tray badge, zoom, shortcuts
│   │   │   ├── openspec.rs   # OpenSpec integration commands
│   │   │   └── recovery.rs   # Dolt health probe and recovery (not used in normal operation)
│   │   ├── db/           # Project registry, journal sync and filesystem watchers
│   │   ├── follow/       # Private channel through which beadspec-mcp asks the window to show something
│   │   ├── agents/       # Sets up coding agents: skill and MCP entry, with a list of what BeadSpec wrote
│   │   ├── mcp/          # MCP server for coding agents (the program beadspec-mcp)
│   │   ├── notifications/ # Notification manager
│   │   ├── recovery_log.rs # Log of the recovery code (not written in normal operation)
│   │   ├── tray/         # System tray
│   │   ├── settings.rs   # App settings persistence
│   │   └── lib.rs        # Tauri setup, plugin registration, command registration
│   └── tauri.conf.json   # Tauri configuration
│
├── tests/ui/             # Playwright tests and docs screenshots, run against the demo
│
├── openspec/             # OpenSpec feature specs and in-flight changes
│   ├── specs/            # One directory per feature area
│   └── changes/          # In-flight change proposals
│
├── .beads/               # Beads issue database (version-controlled)
└── docs-site/            # VitePress documentation site (this site)
```

## Core architectural rules

### Beads data source

Issue queries and supported mutations use an app-owned loopback Beads HTTP API. Embedded projects and unsupported operations use native CLI commands. Relevant hooks and command-side commit/export/push/backup policies select CLI writes. Beads 1.3 or newer is required. Application issue data does not depend on Dolt SQL schemas.

### IPC

BeadSpec uses `specta` + `tauri-specta` to auto-generate typed TypeScript bindings from the Rust command signatures. The generated file is `src/bindings.ts`.

**Rule**: never call `invoke()` with a raw string. Always use the typed wrappers from `src/bindings.ts`. After any change to a `#[tauri::command]` signature, run:

```bash
bun run gen-bindings
```

and commit the updated `src/bindings.ts`.

### Multi-project isolation

Each canonical project path owns a Beads data source, supervised HTTP child where supported, sync checkpoint and activity buffer. Embedded CLI calls serialize per resolved Beads directory. Disconnect and app exit stop owned children.

### Real-time sync

The optional Beads journal drives HTTP SSE or finite embedded CLI probes. Journaling is enabled only through explicit per-project opt-in. Sequence checkpoints are session-local, deduplicate replay and reconcile after gaps or resets. Full snapshots refresh every 30 seconds and on focus/manual refresh to cover unjournaled changes. Frontend invalidation refreshes task lists, detail, history, lineage, epics, OpenSpec progress, worker findings and correlations together. Activity is delivered on a project-scoped channel and retained for seven days or 5,000 records per project.

### Workspace pane tree

`src/utils/paneTree.ts` implements a binary tree of panes. Each node is either a `SplitPane` (horizontal or vertical, with two children) or a `LeafPane` (a list of tabs). Split, close, move and reorder operations in the `workspace.ts` Zustand store produce a new tree, which React renders.

Layout is persisted to `layout.json` via `workspacePersist.ts` and restored on boot.

### Settings persistence

`src/stores/settingsStore.ts` uses `@tauri-apps/plugin-store` to persist settings to `settings.json` in the app config directory. Settings include:
- `features.openspec` / `features.ruflo` — feature flag toggles
- `binaryPaths.bd/openspec/ruflo/gitnexus` — path overrides (`dolt` is stored too, but not used)
- `actor` — identity for Focus view
- `quickCaptureShortcut` — global shortcut string
- `density` / `zoom` — appearance
- `tooltips` — tooltip behavior
- `notificationPrefs` — which finished work the app tells about

### Actions

Everything a user can do is one entry in `src/lib/actions/`: name, icon, shortcut, when it applies, why it is unavailable, how risky it is and whether it can be undone. The buttons, the menu of a row, the command palette and the keys all read this list. Add an entry instead of a handler in a component. Entries that belong to a module name it, and are gone when it is off.

Changes to issues go through `useIssueChanges`. It shows them at once, sends them to the project they were started in, and remembers what is needed to take them back.

### Keyboard shortcuts

Use `react-hotkeys-hook` with platform detection. Never hardcode `Ctrl` or `Cmd`. Use the `mod` modifier provided by the library, which maps to `Cmd` on macOS and `Ctrl` elsewhere.

## IPC command surface

Commands are registered in `src-tauri/src/lib.rs`. Grouped by domain:

**Writes (via Beads data source)**
`create_issue`, `change_issues`, `undo_issue_change`, `create_task`, `update_task_field`, `change_task_status`, `add_label`, `remove_label`, `add_comment`, `delete_task`, `link_dependency`, `unlink_dependency`

**Reads (via Beads data source; native history)**
`list_tasks`, `get_task`, `get_task_history`, `search_tasks`

**Project management**
`connect_project`, `disconnect_project`, `list_projects`, `get_project_backend_status`, `enable_project_journal`

**App / window**
`focus_main_window`, `update_tray_badge`, `set_start_at_login` *(stub — not yet implemented)*, `launch_to_tray`, `get_shortcut_status`, `register_quick_capture_shortcut`, `validate_binary_path`

**Recovery**
`probe_dolt_health`, `attempt_dolt_recovery`. Only the recovery dialog calls the second one, and nothing in the app opens that dialog. If a project does not open, the page with the reason is shown instead.

**External bd tools**
`bd_preflight`, `bd_doctor`, `bd_lint`, `bd_stale`, `bd_orphans`, `bd_formula_list`, `bd_formula_pour`, `bd_human_list`, `bd_human_respond`, `bd_human_dismiss`

**Ruflo (optional)**
`ruflo_version_probe`, `ruflo_memory_list`, `ruflo_memory_text`, `ruflo_memory_search`, `ruflo_memory_store`, `ruflo_memory_delete`, `read_ruflo_events`. All of them run Ruflo through `src-tauri/src/ruflo.rs`, in the project folder.

**Workspace context**
`get_workspace_context`, `get_git_refs_for_issue`, `get_dolt_history_for_issue`

**OpenSpec (optional)**
`list_changes`, `read_change_artifact`, `get_change_progress`, `run_openspec_validate`, `import_change_to_beads`, `reconcile_openspec_checkboxes`, `list_plan_differences`

## Technology stack

| Layer | Technology |
|---|---|
| App shell | Tauri 2.0 |
| Rust backend | `reqwest` for Beads HTTP, `sqlx` for its date types and the unused recovery code, `specta`, `tauri-specta`, `tokio` |
| IPC bindings | Auto-generated via `specta` / `tauri-specta` |
| Frontend | React 19, TypeScript, Vite 8 |
| Server state | TanStack Query |
| UI state | Zustand |
| Styling | Tailwind CSS 4 |
| Markdown | `react-markdown` |
| Graphs | React Flow |
| Drag and drop | dnd-kit |
| Keyboard shortcuts | `react-hotkeys-hook` |
| Error types | `thiserror` |
| File watching | `notify` |
| Process enumeration | `sysinfo` |
