//! Execution flows. GitNexus calls them processes.
use super::error::{GitnexusError, GitnexusErrorKind};
use super::session::{cypher_string, Gitnexus};
use crate::bd::runner::spawn_managed_with_limit;
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const PAGE: usize = 5000;
const GIT_LOG_LIMIT: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ProcessSummary {
    /// Unique. Names are not: many flows can share a start and an end.
    pub id: String,
    pub name: String,
    pub cluster: Option<String>,
    pub crosses_clusters: bool,
    pub step_count: u32,
    pub entry_file: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ProcessStep {
    pub step: u32,
    pub symbol_id: String,
    pub symbol: String,
    pub kind: String,
    pub file: String,
    /// 1-based, or None when the index has no position.
    pub start_line: Option<u32>,
    pub end_line: Option<u32>,
    pub cluster: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ProcessDetail {
    pub id: String,
    pub name: String,
    pub cluster: Option<String>,
    pub crosses_clusters: bool,
    pub steps: Vec<ProcessStep>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct IssueMatch {
    pub id: String,
    pub title: String,
    /// How many files of the flow the issue's commits changed.
    pub overlap_count: u32,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct FlowRow {
    id: String,
    label: Option<String>,
    process_type: Option<String>,
    step_count: Option<u32>,
    cluster: Option<String>,
    entry_file: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct StepRow {
    label: Option<String>,
    process_type: Option<String>,
    step: u32,
    id: String,
    name: String,
    kind: Option<String>,
    file_path: Option<String>,
    start_line: Option<u32>,
    end_line: Option<u32>,
    cluster: Option<String>,
}

fn crosses_clusters(process_type: Option<&str>) -> bool {
    process_type == Some("cross_community")
}

fn list_query(skip: usize) -> String {
    format!(
        "MATCH (s)-[r:CodeRelation {{type:'STEP_IN_PROCESS'}}]->(p:Process) WHERE r.step = 1 \
         OPTIONAL MATCH (s)-[:CodeRelation {{type:'MEMBER_OF'}}]->(c:Community) \
         WITH p, s, c ORDER BY p.stepCount DESC, p.id, c.label SKIP {skip} LIMIT {PAGE} \
         RETURN {{id: p.id, label: p.label, processType: p.processType, stepCount: p.stepCount, \
         cluster: c.label, entryFile: s.filePath}} AS row"
    )
}

fn steps_query(process_id: &str) -> String {
    format!(
        "MATCH (s)-[r:CodeRelation {{type:'STEP_IN_PROCESS'}}]->(p:Process) WHERE p.id = {} \
         OPTIONAL MATCH (s)-[:CodeRelation {{type:'MEMBER_OF'}}]->(c:Community) \
         RETURN {{label: p.label, processType: p.processType, step: r.step, id: s.id, \
         name: s.name, kind: label(s), filePath: s.filePath, startLine: s.startLine, \
         endLine: s.endLine, cluster: c.label}} AS row",
        cypher_string(process_id)
    )
}

impl Gitnexus {
    pub async fn processes(&self) -> Result<Vec<ProcessSummary>, GitnexusError> {
        let mut seen = HashSet::new();
        let mut flows = Vec::new();
        for page in 0.. {
            let rows: Vec<FlowRow> = self.rows(&list_query(page * PAGE)).await?;
            let last = rows.len() < PAGE;
            // A start in two clusters gives two rows for the same flow.
            flows.extend(rows.into_iter().filter(|row| seen.insert(row.id.clone())));
            if last {
                break;
            }
        }
        Ok(flows
            .into_iter()
            .map(|row| ProcessSummary {
                name: row.label.unwrap_or_else(|| row.id.clone()),
                id: row.id,
                cluster: row.cluster,
                crosses_clusters: crosses_clusters(row.process_type.as_deref()),
                step_count: row.step_count.unwrap_or_default(),
                entry_file: row.entry_file.unwrap_or_default(),
            })
            .collect())
    }

    pub async fn process(&self, process_id: &str) -> Result<ProcessDetail, GitnexusError> {
        let mut rows: Vec<StepRow> = self.rows(&steps_query(process_id)).await?;
        rows.sort_by_key(|row| row.step);
        rows.dedup_by(|a, b| a.step == b.step && a.id == b.id);
        let first = rows.first().ok_or_else(|| {
            GitnexusError::new(
                GitnexusErrorKind::NotFound,
                "This flow is no longer in the index. Pick it again from the list.",
            )
        })?;
        Ok(ProcessDetail {
            id: process_id.to_string(),
            name: first.label.clone().unwrap_or_else(|| process_id.into()),
            cluster: first.cluster.clone(),
            crosses_clusters: crosses_clusters(first.process_type.as_deref()),
            steps: rows
                .into_iter()
                .map(|row| ProcessStep {
                    step: row.step,
                    symbol_id: row.id,
                    symbol: row.name,
                    kind: row.kind.unwrap_or_default(),
                    file: row.file_path.unwrap_or_default(),
                    // The graph stores 0-based lines.
                    start_line: row.start_line.map(|line| line + 1),
                    end_line: row.end_line.map(|line| line + 1),
                    cluster: row.cluster,
                })
                .collect(),
        })
    }

    /// Issues whose commits changed a file of this flow. `issues` holds ids and
    /// titles.
    pub async fn issues_touching(
        &self,
        process_id: &str,
        issues: &[(String, String)],
    ) -> Result<Vec<IssueMatch>, GitnexusError> {
        let detail = self.process(process_id).await?;
        let files: HashSet<&str> = detail
            .steps
            .iter()
            .map(|step| step.file.as_str())
            .filter(|file| !file.is_empty())
            .collect();
        if files.is_empty() || issues.is_empty() {
            return Ok(Vec::new());
        }
        // One pass over the commits that touch the flow, instead of searching
        // the whole history once per issue.
        let mut args = vec![
            "-c",
            "core.quotepath=off",
            "log",
            "--all",
            "--name-only",
            "--format=%x1e%B%x1f",
            "--",
        ];
        args.extend(&files);
        let output = if let Some(wsl) = self.repo.wsl.as_ref() {
            let mut command = vec!["git"];
            command.extend_from_slice(&args);
            wsl.run_with_options(
                &command,
                &[("GIT_LITERAL_PATHSPECS", "1")],
                Duration::from_secs(20),
                GIT_LOG_LIMIT,
            )
            .await
            .map_err(|error| GitnexusError::other(format!("git log in WSL failed: {error}")))?
        } else {
            spawn_managed_with_limit(
                "git",
                &args,
                &self.repo.root,
                Duration::from_secs(20),
                &[("GIT_LITERAL_PATHSPECS", "1")],
                GIT_LOG_LIMIT,
            )
            .await
            .map_err(|error| GitnexusError::other(format!("git log failed: {error}")))?
        };
        if output.exit_code != Some(0) {
            return Err(GitnexusError::other(format!(
                "git log failed: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            )));
        }
        Ok(match_issues(
            &String::from_utf8_lossy(&output.stdout),
            issues,
        ))
    }
}

fn match_issues(log: &str, issues: &[(String, String)]) -> Vec<IssueMatch> {
    let known: HashSet<&str> = issues.iter().map(|(id, _)| id.as_str()).collect();
    let mut changed: HashMap<&str, HashSet<&str>> = HashMap::new();
    for commit in log.split('\u{1e}') {
        let Some((message, files)) = commit.split_once('\u{1f}') else {
            continue;
        };
        for id in mentioned_issues(message, &known) {
            changed
                .entry(id)
                .or_default()
                .extend(files.lines().filter(|file| !file.is_empty()));
        }
    }
    let mut matches: Vec<IssueMatch> = issues
        .iter()
        .filter_map(|(id, title)| {
            let files = changed.get(id.as_str())?;
            Some(IssueMatch {
                id: id.clone(),
                title: title.clone(),
                overlap_count: files.len() as u32,
            })
        })
        .filter(|found| found.overlap_count > 0)
        .collect();
    matches.sort_by(|a, b| (b.overlap_count, &a.id).cmp(&(a.overlap_count, &b.id)));
    matches.truncate(20);
    matches
}

/// Find whole issue ids, so `app-1` is not found in `app-12` or `app-1.3`.
/// Branch names such as `app-1-fix-login` still count for `app-1`.
fn mentioned_issues<'a>(message: &str, known: &HashSet<&'a str>) -> HashSet<&'a str> {
    let part_of_id = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_' | '.');
    message
        .split(|c| !part_of_id(c))
        .filter_map(|word| {
            let mut word = word.trim_matches('.');
            loop {
                if let Some(id) = known.get(word) {
                    return Some(*id);
                }
                word = word.rsplit_once('-')?.0;
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries_fit_on_one_line_and_escape_the_id() {
        // Windows cannot pass a line break to `gitnexus.cmd`.
        assert!(!list_query(0).contains('\n'));
        assert!(list_query(PAGE).contains("SKIP 5000 LIMIT 5000"));
        assert!(steps_query("proc_1'}").contains(r"WHERE p.id = 'proc_1\'}' "));
    }

    #[test]
    fn issues_match_whole_ids_and_count_distinct_files() {
        let issue = |id: &str| (id.to_string(), format!("Title of {id}"));
        let issues = [
            issue("app-1"),
            issue("app-12"),
            issue("app-1.3"),
            issue("x-9"),
        ];
        let log = "\u{1e}Fix login (app-1).\n\u{1f}\n\nsrc/a.rs\nsrc/b.rs\n\
                   \u{1e}Merge branch 'fix/app-1-login'\u{1f}\n\nsrc/a.rs\n\
                   \u{1e}Part of app-1.3\u{1f}\n\nsrc/a.rs\n\
                   \u{1e}Unrelated app-99\u{1f}\n\nsrc/a.rs\n";
        let found = match_issues(log, &issues);
        let found: Vec<_> = found
            .iter()
            .map(|m| (m.id.as_str(), m.overlap_count))
            .collect();
        assert_eq!(found, [("app-1", 2), ("app-1.3", 1)]);
    }
}
