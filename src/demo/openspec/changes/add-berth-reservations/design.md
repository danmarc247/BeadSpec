## Context

The berth table has no notion of time.

## Decisions

### Use an exclusion constraint

The database is the only place that sees every write.

## Open Questions

- How long do we keep cancelled reservations? The harbor office asked for 13 months, the privacy policy says 90 days.
- May a clerk reserve a berth that is too short, if the skipper insists?
- Which time zone do we show to visiting skippers? **Decision:** always the harbor's own.
