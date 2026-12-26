# BeadSpec+ Promotional Use-Case Videos (Real UI · Harbor Sample Project)

These 9 MP4 recordings (1440×900, H.264, OLED black default theme) are generated directly from the real BeadSpec+ UI by the Playwright E2E suite in [`tests/ui/use-cases.ui.ts`](../../tests/ui/use-cases.ui.ts) with calm pacing and smooth camera zooms ([`tests/ui/videoCamera.ts`](../../tests/ui/videoCamera.ts)).

| # | Video Asset | Duration | What it shows (Harbor sample data) |
|---|---|---:|---|
| 1 | [01-progress-dashboard-harbor-plans-and-status.mp4](./01-progress-dashboard-harbor-plans-and-status.mp4) | 12.4s | Progress dashboard overview: active Harbor plans, completion bars, and activity summary |
| 2 | [02-needs-you-inbox-unblocking-agents-and-human-decisions.mp4](./02-needs-you-inbox-unblocking-agents-and-human-decisions.mp4) | 15.2s | Needs You inbox: opening a blocking human decision, choosing an answer, closing, and reopening |
| 3 | [03-unified-work-all-focus-ready-and-issue-detail-harbor-9k2.mp4](./03-unified-work-all-focus-ready-and-issue-detail-harbor-9k2.mp4) | 18.4s | Unified Work view: switching inline between All / Focus / Ready and inspecting `harbor-9k2.2` detail |
| 4 | [04-kanban-board-columns-and-harbor-issue-cards.mp4](./04-kanban-board-columns-and-harbor-issue-cards.mp4) | 14.0s | Kanban Board: inspecting status columns and opening a Harbor reservation card |
| 5 | [05-openspec-review-berth-reservations-diff-and-comment.mp4](./05-openspec-review-berth-reservations-diff-and-comment.mp4) | 17.8s | OpenSpec Review: inspecting `add-berth-reservations` inline diff (`Email delivery`), accepting a requirement, and adding an inline comment |
| 6 | [06-cost-analysis-pricey-stalled-specs-and-quick-wins.mp4](./06-cost-analysis-pricey-stalled-specs-and-quick-wins.mp4) | 15.1s | Cost Analysis: reviewing token spend, cache efficiency, pricey stalled specs, and token-efficient quick wins |
| 7 | [07-dependency-graph-and-gitnexus-code-impact-harbor-9k2.mp4](./07-dependency-graph-and-gitnexus-code-impact-harbor-9k2.mp4) | 10.9s | Dependency Graph & Code Map: tracing upstream blockers for `harbor-9k2.2` and GitNexus code impact |
| 8 | [08-cost-control-daily-spend-cap-and-auto-suspend-guardrail.mp4](./08-cost-control-daily-spend-cap-and-auto-suspend-guardrail.mp4) | 16.9s | **Cost Control**: setting a $4.00/day Gas City spend cap, enabling auto-suspend when reached, and viewing the live guardrail bar |
| 9 | [09-tools-updates-environments-and-loopback-web-view.mp4](./09-tools-updates-environments-and-loopback-web-view.mp4) | 23.8s | Tools & Updates, remote SSH environment health check, and toggling the strictly loopback `127.0.0.1` Web View companion server |

## Re-run E2E tests or re-record videos

```bash
# Fast E2E assertions against the real UI (~20s)
bun run test:e2e:use-cases

# Re-record all 9 paced promotional MP4 videos into assets/promo-videos/
bun run videos:record
```
