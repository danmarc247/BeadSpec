# BeadSpec+ issue tracking

Use [Beads 1.4.1](https://github.com/gastownhall/beads/releases/tag/v1.4.1) with
this repository. From the project root, run `bd prime` for current agent
instructions, `bd context --json` to see the resolved workspace, and `bd ready`
to find available work.

The committed `issues.jsonl` is an issue snapshot. Current Beads initializes
the local embedded store from this snapshot on the first write in a fresh
checkout. If your team has configured a Dolt remote, use its upstream history
and synchronize with `bd dolt pull` and `bd dolt push`. Git worktrees resolve
the shared workspace through Git's common directory.

In a Gas City rig backed by Beads, `gc bd --rig <name>` uses the rig's ledger.
From the rig checkout, `bd` resolves that workspace directly. Rigs attached by
`bd connect` keep their endpoint in the local `http_target.json` sidecar and
send writes to the remote service immediately.
