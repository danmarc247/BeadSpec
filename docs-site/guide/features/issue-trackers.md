# Issue Trackers

BeadSpec can show which bead belongs to which issue in Linear, Jira, GitHub or GitLab, what is linked, what is missing on either side, and what differs.

This is optional and off at first. A project without a tracker loses nothing, and **None** is a full choice.

BeadSpec only reads. It never changes a bead or an issue, and it does not run `bd` sync, pull or push.

## Set it up

1. Open **Settings → Task source** and switch on **Issue tracker**. The switch belongs to the open project.
2. Choose your tracker, or select **Set up step by step**.
3. Enter where the issues are:

| Tracker | What to enter |
|---|---|
| Linear | Team key, such as `HAR` in `HAR-42` |
| Jira | Address, project key, and your email address. For Jira Data Center, leave the email address empty |
| GitHub | `owner/name`. For GitHub Enterprise, add the address under **Own server** |
| GitLab | `group/name`. For your own GitLab, add the address under **Own server** |

4. Enter a token. Give it no more rights than reading:

| Tracker | Token | Environment variable |
|---|---|---|
| Linear | Personal API key with the Read permission | `LINEAR_API_KEY` |
| Jira Cloud | API token **without** scopes. Tokens with scopes use another address and do not work yet | `JIRA_API_TOKEN` |
| Jira Data Center | Personal access token | `JIRA_API_TOKEN` |
| GitHub | Fine-grained token for the project with Issues: Read-only | `GITHUB_TOKEN` |
| GitLab | Project or personal access token with the scope `read_api` | `GITLAB_TOKEN` |

## Where the token is kept

BeadSpec keeps a token that you enter in memory until you close the app. It never saves it, so you enter it again next time. To avoid that, set the environment variable before you start BeadSpec. An entered token goes before the variable.

The token is sent only to the host that Settings shows, and only over `https`. BeadSpec does not follow redirects to other addresses. Projects with the same tracker, address and account share the token, so **Forget token** and **Disconnect** apply to all of them.

## Read the issues

The links are already in your beads, in the field `external_ref`. BeadSpec shows them at once, without contacting the tracker.

To compare both sides, select **Read from Linear** (or your tracker). BeadSpec asks only when you select this button, and never by itself. The page then says how many issues it read, from where and when. This is kept until you close the app.

A long reading can be ended with **Stop reading**. It also ends when you switch the module off, disconnect, or forget the token.

## The mapping

The view has the name of your tracker. Issues are on the left and beads on the right.

| Match | Meaning |
|---|---|
| Same on both sides | Title, status and priority agree |
| Different | At least one of them differs. Select the entry to compare |
| Linked, not compared | The bead names an issue that was not read |
| Only in the tracker | No bead names this issue |
| Only in this project | The bead names no issue |
| Not found | The bead names an issue that the tracker did not list. It may be moved, deleted, or hidden from your token |
| Linked to another place | The bead names something that is not an issue of this project, such as a pull request |

The list starts with unfinished work. Remove the filter to see everything. Use the arrow keys, `Home` and `End` to move through it.

GitHub and GitLab have no priority, and do not record that work has started. BeadSpec does not report these as differences.

Two more places use the same data:

- **Progress** shows how much unfinished work is linked.
- The details of a bead show its outside issue.

## Limits

- BeadSpec reads up to 10,000 issues, the most recently changed first. If there are more, it says so and does not call an issue missing.
- A GitLab project needs its path. Its number does not work.
- If a tracker allows no more requests, the page says when to try again. BeadSpec does not repeat the request by itself.
