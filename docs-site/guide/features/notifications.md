# Notifications

While **Live** is on, BeadSpec tells you when other people or agents finish work. A short message appears in the corner of the window, and the bell in the top bar keeps a list.

Messages appear only inside the app. BeadSpec does not send system notifications.

## What you are told

| Message | When |
|---|---|
| Issue finished | Someone else or an agent closed an issue |
| Plan finished | All tasks of an OpenSpec plan are done |
| Plan closed | An OpenSpec plan was archived |

If several things are finished at once, you get one message, such as “6 issues finished in Berth reservations”. If more is finished while a message is still on screen, it is added to that message. After a pause, for example while the window was hidden, one message sums up what happened.

**Open** shows the issue or plan. **Open list** shows everything in a message that covers several.

The message says who closed an issue only if the Beads journal is on for the project.

## What you are not told

- What you closed yourself in this window
- What was finished before you opened the project, or while Live was off
- An issue that is reopened and closed again within ten minutes
- Records that Beads and Gas City keep for themselves
- Plans, if OpenSpec is switched off

You hear about issues and plans in every view. For issues, BeadSpec compares the lists that Live loads anyway. For plans, it also loads the list of OpenSpec changes after a Live refresh: at most once every 15 seconds, less often if your project answers slowly, and not while **Progress** or **OpenSpec** is open, because Live refreshes them already. This stops while Live is off, the window is hidden, OpenSpec is switched off, or messages about plans are off.

## The bell

The list also names new versions of tools, if the automatic check in [Tools & Updates](/guide/features/tools-and-updates) is on. No message pops up for them.

The number on the bell counts new messages. Closing the list marks them as read. The bell is crossed out while Live or notifications are off; open it to see why and to turn Live on.

The list keeps up to 50 messages per project, on this computer only. **Clear** empties it for the current project.

## Settings

Under **Settings → Notifications** you can switch off all messages, or only those about issues or about plans.
