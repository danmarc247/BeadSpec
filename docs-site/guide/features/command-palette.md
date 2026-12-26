# Command Palette

The command palette finds issues, views, settings and actions with the keyboard.

![Command palette with fuzzy search results](../../public/screenshots/command-palette.webp)

## Opening

Press `⌘K` (macOS) or `Ctrl+K` (Windows/Linux). It also works while you type in a field. In the 0.7 Web View preview on a phone, tap **More → Search issues and actions**.

Changing your search clears previous issue matches while the new results load. The browser shows up to 20 issue matches. See [Web View permissions](./web-companion.md#what-it-shows) for editing limits.

## What you can do

- **Change the current issue**, or all selected ones: status, priority, assignee, labels, put it off, close it with a reason. Actions that need a value show the values next.
- **Create an issue.**
- **Go to any view**, its pages, and any single setting.
- **Find an issue** by its ID or title. Beads does the search, so this also works in projects with thousands of issues.

Without a search, the palette starts with what you used last. An action that cannot be used now says why.

Start with `>` to see actions only, or with `#` to see issues only.

Changes to several issues, and changes that cannot be undone, open a preview first. The palette never skips it.

## Navigating results

| Key | Action |
|---|---|
| `↑` / `↓` | Move through results |
| `Enter` | Choose |
| `Backspace` | Back from the values of an action, when nothing is typed |
| `Escape` | Close |
