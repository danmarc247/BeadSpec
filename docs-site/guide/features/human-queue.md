# Human Decision Queue

BeadSpec integrates with `bd`'s human decision queue — a mechanism for flagging issues that require a human decision before work can continue.

## Flagging an issue

Open an issue and click the **flag** (⚑) button in the Details tab. This toggles the `human` label on the issue, which tells `bd` the issue is waiting for a human decision.

To remove the flag, click the button again.

## The Human Queue chip

When any issues in the project are flagged for human decision, an amber **decisions** chip appears in the toolbar:

```
● N decisions
```

![Human Queue chip open showing flagged issues](/screenshots/human-queue.png)

Click the chip to see the issues that wait for you. For each one you can:

- **Answer**: your answer is added as a comment **and the issue is closed** (`bd human respond`).
- **Close without answering**: the issue is closed and whoever asked gets no answer (`bd human dismiss`). BeadSpec asks you to confirm.
- **View issue**: opens the issue. To comment without closing it, use the comment box there.

An answer stays on screen until `bd` has accepted it. If sending fails, you see the error and can try again. Text you have not sent is kept when you close the list.

The chip disappears when nothing is waiting.

## CLI equivalent

This feature wraps `bd human`:
```bash
bd human list         # list flagged issues
bd human respond <id> --response "Use 15 minutes" # comment, then close
bd human dismiss <id> # close without an answer
```
