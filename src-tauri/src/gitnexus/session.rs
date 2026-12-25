//! One project's index, opened for reading through the CLI.
use super::error::{GitnexusError, GitnexusErrorKind};
use super::index::{read_meta_for_repo, Repo};
use super::runner;
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;

const READ_TIMEOUT: Duration = Duration::from_secs(20);
const CACHE_TTL: Duration = Duration::from_secs(300);
const CACHE_LIMIT: usize = 64;

/// Each call starts a Node.js process that loads the index.
static READS: Semaphore = Semaphore::const_new(4);

pub struct Gitnexus {
    binary: PathBuf,
    pub(super) repo: Repo,
    /// Identifies the index build, so a rebuild outside BeadSpec+ is noticed.
    build: String,
}

impl Gitnexus {
    /// Check everything a read needs before starting a process.
    pub async fn open(project_path: &str, settings_path: &str) -> Result<Self, GitnexusError> {
        let (binary, repo) = locate(project_path, settings_path).await?;
        let (meta, _, _) = read_meta_for_repo(&repo).await?;
        Ok(Self {
            binary,
            repo,
            build: format!("{} {}", meta.indexed_at, meta.last_commit),
        })
    }

    /// Run a command that prints JSON.
    pub(super) async fn json(&self, args: &[&str]) -> Result<Value, GitnexusError> {
        let key = (self.repo.cache_key(), args.join("\0"));
        if let Some(value) = cached(&key, &self.build) {
            return Ok(value);
        }
        let value = read_json(&self.binary, &self.repo, args).await?;
        store(key, &self.build, &value);
        Ok(value)
    }

    /// Run a query that returns one map per row, named `row`.
    pub(super) async fn rows<T: DeserializeOwned>(
        &self,
        query: &str,
    ) -> Result<Vec<T>, GitnexusError> {
        let root = self.repo.root_arg();
        let value = self.json(&["cypher", "-r", &root, "--", query]).await?;
        parse_rows(&value)
    }
}

pub(super) async fn locate(
    project_path: &str,
    settings_path: &str,
) -> Result<(PathBuf, Repo), GitnexusError> {
    if let Some(ssh) =
        crate::ssh::SshWorkspace::parse(project_path).map_err(GitnexusError::other)?
    {
        let binary = runner::find_binary_in_ssh(&ssh, settings_path)
            .await
            .ok_or_else(GitnexusError::not_installed)?;
        return Ok((binary, Repo::resolve(project_path).await?));
    }
    if let Some(wsl) =
        crate::wsl::WslWorkspace::parse(project_path).map_err(GitnexusError::other)?
    {
        let binary = runner::find_binary_in_wsl(&wsl, settings_path)
            .await
            .ok_or_else(GitnexusError::not_installed)?;
        return Ok((binary, Repo::resolve(project_path).await?));
    }
    let path = std::env::var_os("PATH");
    let binary = runner::find_binary(settings_path, path.as_deref())
        .ok_or_else(GitnexusError::not_installed)?;
    Ok((binary, Repo::resolve(project_path).await?))
}

/// The cheapest query that has to open the database.
pub(super) async fn probe(binary: &Path, repo: &Repo) -> Result<(), GitnexusError> {
    let query = "MATCH (p:Process) RETURN {id: p.id} AS row LIMIT 1";
    let root = repo.root_arg();
    read_json(binary, repo, &["cypher", "-r", &root, "--", query]).await?;
    Ok(())
}

async fn read_json(binary: &Path, repo: &Repo, args: &[&str]) -> Result<Value, GitnexusError> {
    let _slot = READS
        .acquire()
        .await
        .map_err(|_| GitnexusError::other("BeadSpec+ is closing."))?;
    let output = runner::run_for_repo(binary, args, repo, READ_TIMEOUT).await?;
    parse_output(&output)
}

/// Failures are JSON on stdout when the command got far enough to print any,
/// and text on stderr otherwise. stderr also carries a banner and log lines on
/// success, so it only counts when stdout has no answer.
fn parse_output(output: &runner::Output) -> Result<Value, GitnexusError> {
    match serde_json::from_slice::<Value>(&output.stdout) {
        Ok(value) => match value.get("error").and_then(Value::as_str) {
            Some(error) => Err(GitnexusError::from_cli(error)),
            // Exit 1 with `partial` still has usable data.
            None if output.success || value["partial"] == true => Ok(value),
            None => Err(GitnexusError::from_cli(&output.stderr)),
        },
        Err(_) if output.success => Err(GitnexusError::other(
            "GitNexus returned output BeadSpec+ cannot read.",
        )),
        Err(_) => Err(GitnexusError::from_cli(&output.stderr)),
    }
}

/// Read `{"markdown": "| row |\n| --- |\n| {...} |", "row_count": n}`. Plain
/// columns cannot be read safely, because the table does not escape `|`.
fn parse_rows<T: DeserializeOwned>(value: &Value) -> Result<Vec<T>, GitnexusError> {
    if value.as_array().is_some_and(Vec::is_empty) {
        return Ok(Vec::new());
    }
    let unexpected = || GitnexusError::other("GitNexus returned rows BeadSpec+ cannot read.");
    let markdown = value["markdown"].as_str().ok_or_else(unexpected)?;
    let rows = markdown
        .lines()
        .skip(2)
        .map(|line| {
            let cell = line.strip_prefix("| ")?.strip_suffix(" |")?;
            serde_json::from_str(cell).ok()
        })
        .collect::<Option<Vec<T>>>()
        .ok_or_else(unexpected)?;
    if value["row_count"].as_u64() != Some(rows.len() as u64) {
        return Err(unexpected());
    }
    Ok(rows)
}

/// Quote user text as a Cypher string literal.
pub(super) fn cypher_string(text: &str) -> String {
    format!("'{}'", text.replace('\\', "\\\\").replace('\'', "\\'"))
}

/// Text that goes into an argument. Control characters have no place in a
/// symbol name, and Windows cannot pass line breaks to `gitnexus.cmd`.
pub(super) fn checked_argument(text: &str) -> Result<&str, GitnexusError> {
    let text = text.trim();
    if text.is_empty() || text.chars().any(char::is_control) {
        return Err(GitnexusError::new(
            GitnexusErrorKind::NotFound,
            "Enter a symbol name.",
        ));
    }
    Ok(text)
}

type CacheKey = (PathBuf, String);

struct CacheEntry {
    build: String,
    stored: Instant,
    value: Value,
}

static CACHE: LazyLock<Mutex<HashMap<CacheKey, CacheEntry>>> = LazyLock::new(Default::default);

fn cached(key: &CacheKey, build: &str) -> Option<Value> {
    let cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let entry = cache.get(key)?;
    (entry.build == build && entry.stored.elapsed() < CACHE_TTL).then(|| entry.value.clone())
}

fn store(key: CacheKey, build: &str, value: &Value) {
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if cache.len() >= CACHE_LIMIT {
        let oldest = cache
            .iter()
            .min_by_key(|(_, entry)| entry.stored)
            .map(|(key, _)| key.clone());
        if let Some(oldest) = oldest {
            cache.remove(&oldest);
        }
    }
    cache.insert(
        key,
        CacheEntry {
            build: build.to_string(),
            stored: Instant::now(),
            value: value.clone(),
        },
    );
}

pub(super) fn clear_cache(root: &Path) {
    CACHE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|(cached_root, _), _| cached_root != root);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn output(stdout: &str, stderr: &str, success: bool) -> runner::Output {
        runner::Output {
            stdout: stdout.into(),
            stderr: stderr.into(),
            success,
        }
    }

    #[test]
    fn errors_come_from_stdout_json_before_stderr() {
        let noise = include_str!("../../tests/fixtures/gitnexus/stderr-success-noise.txt");
        let not_found = include_str!("../../tests/fixtures/gitnexus/impact-not-found.json");
        let error = parse_output(&output(not_found, noise, false)).unwrap_err();
        assert_eq!(error.kind, GitnexusErrorKind::NotFound);
        assert_eq!(error.message, "Target 'NoSuchSymbolXYZ' not found");

        let broken = include_str!("../../tests/fixtures/gitnexus/stderr-shadow-pages-broken.txt");
        let error = parse_output(&output("", broken, false)).unwrap_err();
        assert_eq!(error.kind, GitnexusErrorKind::Unreadable);

        assert!(parse_output(&output("[]", noise, true)).is_ok());
        assert!(parse_output(&output(r#"{"partial":true}"#, noise, false)).is_ok());
        assert!(parse_output(&output(r#"{"risk":"LOW"}"#, "", false)).is_err());
        assert!(
            parse_output(&output(r#"{"risk":"#, "", true)).is_err(),
            "cut output"
        );
    }

    #[test]
    fn rows_survive_pipes_quotes_and_empty_results() {
        let empty = include_str!("../../tests/fixtures/gitnexus/cypher-empty.json");
        let empty: Value = serde_json::from_str(empty).unwrap();
        assert_eq!(parse_rows::<Value>(&empty).unwrap(), Vec::<Value>::new());

        // Recorded from 1.6.12 for a map holding `a|b\c"d'e`.
        let table = "| row |\n| --- |\n| {\"id\":\"proc_0\",\"q\":\"a|b\\\\c\\\"d'e\"} |";
        let rows: Vec<Value> = parse_rows(&json!({"markdown": table, "row_count": 1})).unwrap();
        assert_eq!(rows, [json!({"id": "proc_0", "q": "a|b\\c\"d'e"})]);

        assert!(parse_rows::<Value>(&json!({"markdown": table, "row_count": 2})).is_err());
        assert!(parse_rows::<Value>(&json!({"unexpected": 1})).is_err());
    }

    #[test]
    fn user_text_cannot_leave_its_cypher_string() {
        assert_eq!(cypher_string("a' OR 1=1 //"), r"'a\' OR 1=1 //'");
        assert_eq!(cypher_string(r"a\' x"), r"'a\\\' x'");
        assert!(checked_argument(" \n").is_err());
        assert!(checked_argument("a\nb").is_err());
        assert_eq!(checked_argument(" -rf ").unwrap(), "-rf");
    }
}
