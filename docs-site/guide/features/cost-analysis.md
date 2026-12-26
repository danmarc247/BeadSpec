# Cost Analysis & Spend Control

The **Costs** view tracks token usage and USD spend across OpenSpec plans, Beads issues, Gas City agent runs, and optional local coding-agent token logs — helping you see where money went before it turns into a surprise bill.

![Cost Analysis view showing spend, cache efficiency, pricey stalled specs, and quick wins](../../public/screenshots/costs.webp)

## What questions it answers

Use the four lenses at the top of the view to focus on specific questions:

| Lens | Question answered |
|---|---|
| **Overview** | Total spend, total tokens, cache reuse, breakdown by source, and top findings across the project |
| **Pricey & stalled specs** | Which OpenSpec plans consumed significant budget and were abandoned, paused, or stalled |
| **Token-efficient quick wins** | Which completed issues shipped results with the fewest tokens |
| **Stuck & open burn** | Where budget is currently tied up in open or blocked work |

Click any spec or issue row to jump straight to its OpenSpec change or issue detail panel.

## Active Cost Control: Daily Spend Guardrails

Analysis tells you what happened; **Daily spend guardrails** help stop runaway spend while agents are running.

Inside **Gas City → Overview → Usage**, click **Set cap** to set a daily USD cap for a city and optionally switch on **Auto-suspend city when daily cap is reached**. Because Gas City itself has no built-in spending cap, BeadSpec+ tracks daily city spend while open, warns at 80%, shows a one-click **Suspend city** banner at 100%, and runs `gc suspend` automatically once per day when auto-suspend is enabled. See [Gas City Spend Guardrails](./gas-city.md#spend-guardrails).

## Where cost data comes from

BeadSpec+ combines up to three sources, all kept strictly on your machine:

1. **Gas City runs** (`gc costs`) — recorded automatically when Gas City is enabled for the project. A city reports the runs of all its projects. Only runs of issues in this project are counted here. **Today, whole city** is the one figure that covers the other projects too.
2. **BeadSpec+ agent runs** — recorded for Explore, Draft, and Build sessions started inside BeadSpec+.
3. **Local coding-agent token logs** (optional, **off by default**) — when you switch on **Local logs: On** in the Costs view (or **Settings → Coding agents → Read local coding-agent token logs**), BeadSpec+ reads token counters and model names locally from:
   - `~/.claude/projects/**/*.jsonl` (Claude Code)
   - `~/.codex/sessions/**/*.jsonl` (Codex)
   - `~/.local/share/opencode/**/*.json*` (OpenCode)

::: info Privacy and pricing
- Local log reading is strictly read-only, runs locally with zero network calls or child processes, and **never reads, returns, or stores prompt text or secrets**.
- Token counts are priced using a bundled static model pricing table (Claude, GPT, o3/o4, Gemini). Unknown models are reported at `$0.00` and counted as unpriced rather than estimated.
- Scan bounds are capped (up to 200 newest files, 8 MiB per file) so large home directories stay fast.
:::

## Related views

- [Progress](./views.md#progress) shows delivery pace and remaining work alongside spend.
- [Gas City Spend Guardrails](./gas-city.md#spend-guardrails) sets a daily spend cap and optional auto-suspend per city.
- [Privacy](../privacy.md) explains every local-only boundary.
