//! How large the local Beads store is, and whether cleaning it up is worth it.
use std::sync::Arc;
use tauri::State;

use crate::db::pool::ProjectRegistry;

/// Size and garbage-collection guidance for the local Beads store.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct StoreHealth {
    pub supported: bool,
    pub store_size_kb: u32,
    pub issue_count: u32,
    pub needs_gc: bool,
    /// Always `Some("bd gc --skip-decay")` when `needs_gc` is true; plain `bd gc`
    /// deletes issues closed more than 90 days ago and must never be suggested.
    pub recommended_command: Option<String>,
    pub reason: Option<String>,
}

const GC_MIN_SIZE_KB: u32 = 50 * 1024;
const GC_HARD_SIZE_KB: u32 = 150 * 1024;
const GC_KB_PER_ISSUE_THRESHOLD: u32 = 25;

pub(crate) fn evaluate_store_health(store_size_kb: u32, issue_count: u32) -> StoreHealth {
    let per_issue_bloated = store_size_kb >= issue_count.saturating_mul(GC_KB_PER_ISSUE_THRESHOLD);
    let needs_gc =
        store_size_kb >= GC_MIN_SIZE_KB && (per_issue_bloated || store_size_kb >= GC_HARD_SIZE_KB);
    if needs_gc {
        let size_mb = (store_size_kb as f64) / 1024.0;
        StoreHealth {
            supported: true,
            store_size_kb,
            issue_count,
            needs_gc: true,
            recommended_command: Some("bd gc --skip-decay".to_string()),
            reason: Some(format!(
                "The Beads store is {size_mb:.0} MB for {issue_count} issues. Run `bd gc --skip-decay` to reclaim Dolt history space without removing closed issues."
            )),
        }
    } else {
        StoreHealth {
            supported: true,
            store_size_kb,
            issue_count,
            needs_gc: false,
            recommended_command: None,
            reason: None,
        }
    }
}

fn dir_size_bytes(root: &std::path::Path, depth: u8) -> u64 {
    if depth == 0 {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_file() {
            total = total.saturating_add(meta.len());
        } else if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&entry.path(), depth - 1));
        }
    }
    total
}

#[tauri::command]
#[specta::specta]
pub async fn get_store_health(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<StoreHealth, String> {
    if crate::ssh::SshWorkspace::parse(&project_path)?.is_some()
        || crate::wsl::WslWorkspace::parse(&project_path)?.is_some()
    {
        return Ok(StoreHealth {
            supported: false,
            store_size_kb: 0,
            issue_count: 0,
            needs_gc: false,
            recommended_command: None,
            reason: Some("Store size check is only available for local projects".into()),
        });
    }
    if registry.is_open_without_beads(&project_path).await {
        return Ok(StoreHealth {
            supported: false,
            store_size_kb: 0,
            issue_count: 0,
            needs_gc: false,
            recommended_command: None,
            reason: Some("Beads is not initialized in this workspace.".into()),
        });
    }
    let source = registry.get(&project_path).await?;
    let snapshot = source.snapshot().await?;
    let beads_dir = source.beads_dir().to_path_buf();
    let bytes = tokio::task::spawn_blocking(move || dir_size_bytes(&beads_dir, 8))
        .await
        .map_err(|e| format!("Failed to measure Beads store size: {e}"))?;
    let size_kb = u32::try_from(bytes / 1024).unwrap_or(u32::MAX);
    Ok(evaluate_store_health(size_kb, snapshot.len() as u32))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn store_health_suggests_only_skip_decay_when_bloated() {
        let small = evaluate_store_health(4 * 1024, 200);
        assert!(!small.needs_gc);
        assert_eq!(small.recommended_command, None);

        let bloated = evaluate_store_health(217 * 1024, 1604);
        assert!(bloated.needs_gc);
        assert_eq!(
            bloated.recommended_command.as_deref(),
            Some("bd gc --skip-decay")
        );
        assert!(bloated.reason.as_deref().unwrap().contains("--skip-decay"));
    }
}
