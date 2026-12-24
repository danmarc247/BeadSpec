//! Loops and waits: work that goes on when a condition is met or a person decides.
use super::model::*;
use super::read::{list, text, time, Reader};
use super::{bounded, GasCity, Gather, MAX_ROWS};
use serde_json::Value;
use std::collections::HashMap;

fn is_over(state: &str) -> bool {
    state == "terminated"
}

/// `beads` are the issues that hold the loops. Only they say why a loop has ended.
fn loops(reader: &Reader<'_>, entries: &[Value], beads: &[Value]) -> Vec<LoopRow> {
    let details: HashMap<_, _> = beads
        .iter()
        .filter_map(|bead| Some((text(bead, "id")?, bead)))
        .collect();
    let mut rows: Vec<_> = entries
        .iter()
        .filter_map(|entry| {
            let id = text(entry, "id")?;
            let state = text(entry, "state").unwrap_or_else(|| "unknown".into());
            let detail = details.get(&id).copied().unwrap_or(&Value::Null);
            let metadata = |key: &str| text(detail.get("metadata")?, key);
            let mut bead = reader.bead(&id);
            bead.title = text(entry, "title");
            Some(LoopRow {
                iteration: text(entry, "iteration"),
                gate: text(entry, "gate"),
                formula: text(entry, "formula"),
                target: text(entry, "target"),
                rig: text(entry, "rig"),
                reason: metadata("convergence.terminal_reason").filter(|_| is_over(&state)),
                updated_at: time(detail, "updated_at"),
                retry_of: metadata("convergence.retry_source"),
                bead,
                state,
            })
        })
        .collect();
    // Decisions of a person first, then running loops, then ended ones, each newest first.
    rows.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    rows.sort_by_key(|row| match row.state.as_str() {
        "waiting_manual" => 0,
        state if is_over(state) => 2,
        _ => 1,
    });
    rows
}

fn waits(reader: &Reader<'_>, waits: &[Value]) -> Vec<WaitRow> {
    let mut rows: Vec<_> = waits
        .iter()
        .filter_map(|wait| {
            Some(WaitRow {
                id: text(wait, "id")?,
                session: text(wait, "session_name"),
                session_id: text(wait, "session_id"),
                state: text(wait, "state").unwrap_or_else(|| "unknown".into()),
                issues: list(wait, "dep_ids")
                    .iter()
                    .filter_map(Value::as_str)
                    .map(|id| reader.bead(id))
                    .collect(),
                any: text(wait, "dep_mode").as_deref() == Some("any"),
                note: text(wait, "note"),
                created_at: time(wait, "created_at"),
                expires_at: time(wait, "expires_at"),
            })
        })
        .collect();
    rows.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    rows.sort_by_key(|row| !matches!(row.state.as_str(), "pending" | "ready"));
    rows
}

impl GasCity {
    /// All loops of the city and its rigs. The service answers with values that can be half a
    /// minute old, so the state comes from gc and only the reason of an end from the service.
    pub async fn loops(&self, city_path: &str) -> Result<CityLoops, String> {
        let city = self.open(city_path).await?;
        city.writable()?;
        let mut gather = Gather::new(&city);
        let (entries, beads) = tokio::join!(
            city.quiet(&["converge", "list", "--all-rigs", "--all", "--json"]),
            city.api(
                &["beads"],
                &[("type", "convergence"), ("all", "true"), ("limit", "200")]
            ),
        );
        let entries = gather.take(entries).unwrap_or_default();
        let beads = gather.take(beads).unwrap_or_default();
        let rows = loops(
            &city.reader(),
            list(&entries, "entries"),
            list(&beads, "items"),
        );
        let (loops, total, truncated) = bounded(rows, None, MAX_ROWS);
        Ok(CityLoops {
            loops,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn waits(&self, city_path: &str) -> Result<CityWaits, String> {
        let city = self.open(city_path).await?;
        city.writable()?;
        let mut gather = Gather::new(&city);
        let answer = city.quiet(&["wait", "list", "--json"]).await;
        let answer = gather.take(answer).unwrap_or_default();
        let rows = waits(&city.reader(), list(&answer, "waits"));
        let (waits, total, truncated) = bounded(rows, None, MAX_ROWS);
        Ok(CityWaits {
            waits,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }
}
