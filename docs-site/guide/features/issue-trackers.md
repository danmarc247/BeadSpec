# Issue Trackers

BeadSpec+ can show which bead belongs to which issue in Linear, Jira, GitHub or GitLab, what is linked, what is missing on either side, and what differs.

This is optional and off at first. A project without a tracker loses nothing.

BeadSpec+ reads by default and never changes a bead or an outside issue without your confirmation. When you want to synchronize changes, **Sync…** previews the exact `bd` `--dry-run` plan first and runs Pull, Push, or Two-way sync only after you confirm.

## Set it up

1. Open **Settings → Task source** and switch on **Issue tracker**. The switch belongs to the open project.
2. Choose your tracker, or select **Set up step by step**.
3. For Jira, GitHub and GitLab, choose the cloud service or your own server. The form then shows the fields that it needs.
4. Enter where the issues are, and a token.

[Connect an Issue Tracker](./connect-issue-tracker.md) has the steps for each tracker: which token to create and with which rights, what to enter, how to keep the token, how to copy issues with `bd`, and what to do about errors. In BeadSpec+, **Open the guide** shows the same steps.

These services can be connected:

| Tracker | Cloud | Own server |
|---|---|---|
| Linear | linear.app | Does not exist |
| Jira | Jira Cloud | Jira Data Center 8.14 or later |
| GitHub | GitHub.com, and GitHub Enterprise Cloud with data residency (`ghe.com`) | GitHub Enterprise Server |
| GitLab | GitLab.com, GitLab Dedicated | Self-managed GitLab, also in a folder of the server |

## Where the token is kept

BeadSpec+ keeps a token that you enter in memory until you close the app. It never saves it, so you enter it again next time. To avoid that, [set an environment variable](./connect-issue-tracker.md#keep-the-token). An entered token takes precedence over the variable.

The token is sent only to the host that Settings shows, and only over `https`. BeadSpec+ does not follow redirects to other addresses. Projects with the same tracker, address and account share the token, so **Forget token** and **Disconnect** apply to all of them.

## Read the issues

The links are already in your beads, in the field `external_ref`. BeadSpec+ shows them at once, without contacting the tracker.

To compare both sides, select **Read from Linear** (or your tracker). BeadSpec+ contacts the tracker only when you select this button. The page then says how many issues it read, from where and when. This is kept until you close the app.

A long reading can be ended with **Stop reading**. It also ends when you switch the module off, disconnect, or forget the token.

## The mapping

The view has the name of your tracker. Issues are on the left and beads on the right.

| Match | Meaning |
|---|---|
| Same | Title, status and priority agree |
| Different | At least one of them differs. Select the entry to compare |
| Linked, not compared | The bead names an issue that was not read |
| Only in the tracker | No bead names this issue |
| Only in this project | The bead names no issue |
| Not found | The bead names an issue that the tracker did not list. It may be moved, deleted, or hidden from your token |
| Linked to another place | The bead names something that is not an issue of this project, such as a pull request |

The list starts with unfinished work. Remove the filter to see everything. Use the arrow keys, `Home` and `End` to move through it.

GitHub and GitLab have no priority, and do not record that work has started. BeadSpec+ does not report these as differences.

Two more places use the same data:

- **Progress** shows how much unfinished work is linked.
- The details of a bead show its outside issue.

## Confirmed two-way sync

Select **Sync…** in the tracker view (hidden in view-only mode) to synchronize between Beads and your connected tracker:

1. Choose **Pull**, **Push**, or **Two-way sync**.
2. BeadSpec+ runs a `--dry-run` preview and displays the exact `bd` command, planned creates and updates, any conflict warnings, and optional raw output.
3. Confirm to execute the sync. BeadSpec+ refreshes tasks, ready issues, and tracker mappings automatically when finished.

## Limits

- BeadSpec+ reads up to 10,000 issues, the most recently changed first. If there are more, it says so and does not call an issue missing.
- A GitLab project needs its path. Its number does not work.
- If a tracker allows no more requests, the page says when to try again. BeadSpec+ does not repeat the request automatically.
