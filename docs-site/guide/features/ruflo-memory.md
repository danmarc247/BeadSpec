# Ruflo Memory

> **Optional.** Requires the `ruflo` CLI and **Settings → Your view → Ruflo integration** enabled. If Ruflo is not installed, these parts of the app do not appear.

Agents can save notes with [Ruflo](https://github.com/gastownhall/ruflo), a separate CLI tool. Ruflo keeps them per project, in the folder `.swarm`. BeadSpec shows the notes of the project you have open.

## The Memory view

The list on the left groups the notes by the parts of their keys, such as `branch:main` or `type:decision`. Choose a part to see the notes below it, and a note to read its text. From there you can delete the note or open its issue.

Select **+** to store a note yourself. Separate the parts of its key with commas, for example `type:decision,issue:harbor-1`. Ruflo refuses some characters in a key, such as `|`. BeadSpec still reads older notes that have it.

**Home folder** shows the notes that BeadSpec 0.3 and older kept in your home folder. New notes always go to the project.

## Notes in task detail

- **Related memories** searches the project's notes for the title and labels of the task, and shows the start of each note. Select one to read all of it.
- **Trajectory** lists what agents noted about their work on this task.
- **Reviews** and the **Validation history** of an OpenSpec change come from Ruflo notes too.

## Which Ruflo is used

| Project | Ruflo |
|---|---|
| On this computer | The one on your `PATH`, or set in **Settings → Binary Paths → ruflo** |
| Inside WSL | The one installed in that WSL distribution |
| Over SSH | Not available |

BeadSpec never starts Ruflo's background daemon. While the Activity view is open, it looks for new events in Ruflo notes every 30 seconds.

## Ruflo filter chips

When Ruflo is enabled, filter chips for Ruflo-tagged labels appear in the task list filter bar, making it easier to find tasks linked to specific Ruflo memory entries.
