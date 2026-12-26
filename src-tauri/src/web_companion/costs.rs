//! Saved BeadSpec+ counters only. Desktop list_runs can mark runs interrupted,
//! so it cannot be used to service a read from another process.
use super::ServerContext;
use crate::agent_runs::store::RunStore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

#[derive(Deserialize, Serialize)]
struct Counters {
    #[serde(skip_serializing)]
    project_path: String,
    change_name: String,
    driver: crate::agent_runs::protocol::AgentDriverKind,
    input_tokens: u32,
    output_tokens: u32,
    turns: u32,
    cost_usd_estimate: f64,
}

pub(super) async fn summary(ctx: &ServerContext, args: Value) -> Result<Value, String> {
    let project = super::api::scoped_project(ctx, &args).await?.path;
    tokio::task::spawn_blocking(move || {
        let data = crate::paths::app_data_dir().ok_or("Missing application data directory")?;
        let root = RunStore::new(data)
            .root()
            .join(RunStore::project_hash(&project));
        read(&root, &project)
    })
    .await
    .map_err(|_| "Cannot read project costs".to_string())?
}

fn read(root: &Path, project: &str) -> Result<Value, String> {
    let mut result = Vec::new();
    if root.is_dir() && !root.is_symlink() {
        for entry in root
            .read_dir()
            .map_err(|_| "Cannot read saved runs")?
            .flatten()
        {
            if !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                continue;
            }
            let file = entry.path().join("run.json");
            if !file
                .symlink_metadata()
                .is_ok_and(|info| info.is_file() && info.len() <= 256 * 1024)
            {
                continue;
            }
            let Ok(bytes) = std::fs::read(file) else {
                continue;
            };
            let Ok(row) = serde_json::from_slice::<Counters>(&bytes) else {
                continue;
            };
            if row.project_path == project {
                result.push(row);
            }
        }
    }
    serde_json::to_value(result).map_err(|_| "Cannot encode project costs".into())
}

#[test]
fn returns_only_counters_for_the_requested_project() {
    let dir = tempfile::tempdir().unwrap();
    let run = dir.path().join("one");
    std::fs::create_dir(&run).unwrap();
    let file = run.join("run.json");
    let bytes = br#"{"project_path":"/one","driver":"fake","change_name":"plan","turns":2,"input_tokens":10,"output_tokens":5,"cost_usd_estimate":0.2,"last_message":"private"}"#;
    std::fs::write(&file, bytes).unwrap();
    let rows = read(dir.path(), "/one").unwrap();
    assert_eq!(rows[0]["turns"], 2);
    assert_eq!(rows[0].as_object().unwrap().len(), 6);
    assert_eq!(read(dir.path(), "/two").unwrap(), serde_json::json!([]));
    assert_eq!(std::fs::read(file).unwrap(), bytes);
}
