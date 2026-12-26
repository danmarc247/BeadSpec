//! Deterministic OpenSpec scenario-to-test coverage analyzer (`spec-guard` convention)
//! and budgeted task-scoped context pack builder (`spec-ctx` convention).
//!
//! Strictly local, zero LLM calls, zero test execution, and deterministic output ordering.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

const MAX_TEST_FILES: usize = 600;
const MAX_TEST_FILE_BYTES: u64 = 512 * 1024;
const DEFAULT_CONTEXT_BUDGET: usize = 8_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CoverageVerdict {
    PassSelector,
    PassSimilarity,
    Uncertain,
    Fail,
    Skip,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ScenarioCoverageRow {
    pub id: String,
    pub spec_path: String,
    pub requirement: String,
    pub scenario: String,
    pub verdict: CoverageVerdict,
    pub selector: Option<String>,
    pub non_testable_reason: Option<String>,
    pub matched_test: Option<String>,
    pub matched_file: Option<String>,
    pub matched_line: Option<u32>,
    pub score_pct: u8,
    pub baselined: bool,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct SpecCoverageReport {
    pub total: u32,
    pub pass_selector: u32,
    pub pass_similarity: u32,
    pub uncertain: u32,
    pub fail: u32,
    pub skip: u32,
    pub baselined_failures: u32,
    pub scanned_test_files: u32,
    pub indexed_tests: u32,
    pub has_baseline: bool,
    pub rows: Vec<ScenarioCoverageRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct TaskContextSection {
    pub source: String,
    pub heading: String,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct TaskContextPack {
    pub change_slug: String,
    pub task_num: String,
    pub budget_chars: u32,
    pub used_chars: u32,
    pub requirement_ids: Vec<String>,
    pub sections: Vec<TaskContextSection>,
    pub omitted: Vec<String>,
    pub rendered: String,
}

#[derive(Debug, Clone)]
struct IndexedTest {
    title: String,
    file: String,
    line: u32,
    skipped: bool,
    tokens: HashSet<String>,
}

static JS_TEST_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?m)^\s*(?:it|test)(?:\.(skip|only))?\s*\(\s*['"`]([^'"`]+)['"`]"#).unwrap()
});
static RUST_TEST_FN_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\s*(?:pub\s+)?(?:async\s+)?fn\s+([a-zA-Z0-9_]+)\s*\(").unwrap());
static GUARD_TEST_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"<!--\s*openspec-guard:test="([^"]+)"\s*-->"#).unwrap());
static GUARD_SKIP_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"<!--\s*openspec-guard:non-testable\s+reason="([^"]+)"\s*-->"#).unwrap()
});
static REQ_ID_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(REQ-[A-Z0-9]+-[0-9]+)\b").unwrap());

fn tokenize(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| {
            w.len() >= 3
                && !matches!(
                    *w,
                    "the"
                        | "and"
                        | "for"
                        | "with"
                        | "from"
                        | "that"
                        | "this"
                        | "when"
                        | "then"
                        | "should"
                        | "must"
                        | "shall"
                        | "are"
                        | "not"
                )
        })
        .map(str::to_string)
        .collect()
}

fn jaccard_pct(a: &HashSet<String>, b: &HashSet<String>) -> u8 {
    if a.is_empty() || b.is_empty() {
        return 0;
    }
    let inter = a.intersection(b).count();
    let union = a.union(b).count();
    (inter * 100)
        .checked_div(union)
        .map_or(0, |v| v.min(100) as u8)
}

fn collect_files(root: &Path, predicate: &impl Fn(&Path) -> bool, out: &mut Vec<PathBuf>) {
    if out.len() >= MAX_TEST_FILES || !root.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_TEST_FILES {
            break;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if matches!(
            name,
            "node_modules" | "target" | ".git" | "dist" | "archive" | ".vitepress"
        ) {
            continue;
        }
        if path.is_dir() {
            collect_files(&path, predicate, out);
        } else if predicate(&path) {
            out.push(path);
        }
    }
}

fn index_project_tests(project_root: &Path) -> (u32, Vec<IndexedTest>) {
    let mut files = Vec::new();
    for sub in ["src", "tests", "src-tauri/src", "src-tauri/tests"] {
        collect_files(
            &project_root.join(sub),
            &|p| {
                let s = p.to_string_lossy();
                s.ends_with(".test.ts")
                    || s.ends_with(".test.tsx")
                    || s.ends_with(".test.js")
                    || s.ends_with(".spec.ts")
                    || s.ends_with(".rs")
            },
            &mut files,
        );
    }

    let mut tests = Vec::new();
    let mut scanned = 0u32;
    for path in files {
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if meta.len() > MAX_TEST_FILE_BYTES {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        scanned += 1;
        let rel = path
            .strip_prefix(project_root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");

        if rel.ends_with(".rs") {
            let mut pending_test = false;
            let mut pending_ignore = false;
            for (idx, line) in content.lines().enumerate() {
                let t = line.trim();
                if t.starts_with("#[test]") || t.starts_with("#[tokio::test") {
                    pending_test = true;
                } else if t.starts_with("#[ignore") {
                    pending_ignore = true;
                } else if pending_test {
                    if let Some(cap) = RUST_TEST_FN_RE.captures(line) {
                        let name = cap[1].to_string();
                        let readable = name.replace('_', " ");
                        tests.push(IndexedTest {
                            tokens: tokenize(&readable),
                            title: name,
                            file: rel.clone(),
                            line: (idx + 1) as u32,
                            skipped: pending_ignore,
                        });
                        pending_test = false;
                        pending_ignore = false;
                    } else if !t.is_empty() && !t.starts_with("#[") && !t.starts_with("//") {
                        pending_test = false;
                        pending_ignore = false;
                    }
                }
            }
        } else {
            for cap in JS_TEST_RE.captures_iter(&content) {
                let m = cap.get(0).unwrap();
                let line = content[..m.start()].bytes().filter(|&b| b == b'\n').count() as u32 + 1;
                let skipped = cap.get(1).is_some_and(|v| v.as_str() == "skip");
                let title = cap[2].trim().to_string();
                tests.push(IndexedTest {
                    tokens: tokenize(&title),
                    title,
                    file: rel.clone(),
                    line,
                    skipped,
                });
            }
        }
    }
    (scanned, tests)
}

fn load_baseline_ids(project_root: &Path) -> (bool, HashSet<String>) {
    let path = project_root.join(".openspec-guard-baseline.json");
    let Ok(raw) = fs::read_to_string(path) else {
        return (false, HashSet::new());
    };
    let mut ids = HashSet::new();
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
        if let Some(arr) = val
            .get("failures")
            .or_else(|| val.get("entries"))
            .and_then(|v| v.as_array())
        {
            for item in arr {
                if let Some(id) = item
                    .as_str()
                    .or_else(|| item.get("id").and_then(|v| v.as_str()))
                {
                    ids.insert(id.to_string());
                }
            }
        }
    }
    (true, ids)
}

/// Run deterministic scenario-to-test coverage analysis for all main specs
/// (when `change_slug` is `None`) or for a specific OpenSpec change's delta specs.
pub fn analyze_spec_coverage(
    project_root: &Path,
    change_slug: Option<&str>,
) -> Result<SpecCoverageReport, String> {
    let specs_dir = match change_slug {
        Some(slug) => project_root
            .join("openspec")
            .join("changes")
            .join(slug)
            .join("specs"),
        None => project_root.join("openspec").join("specs"),
    };

    let mut spec_files = Vec::new();
    collect_files(
        &specs_dir,
        &|p| p.extension().is_some_and(|e| e == "md"),
        &mut spec_files,
    );

    let (scanned_test_files, indexed) = index_project_tests(project_root);
    let (has_baseline, baseline_ids) = load_baseline_ids(project_root);

    let mut rows = Vec::new();
    for spec_path in spec_files {
        let Ok(content) = fs::read_to_string(&spec_path) else {
            continue;
        };
        let rel = spec_path
            .strip_prefix(project_root)
            .unwrap_or(&spec_path)
            .to_string_lossy()
            .replace('\\', "/");

        let mut current_req = String::from("General");
        let lines: Vec<&str> = content.lines().collect();
        let mut i = 0;
        while i < lines.len() {
            let trimmed = lines[i].trim();
            if let Some(rest) = trimmed.strip_prefix("### Requirement:") {
                current_req = rest.trim().to_string();
            } else if let Some(rest) = trimmed.strip_prefix("#### Scenario:") {
                let scenario = rest.trim().to_string();
                let mut block = String::new();
                let mut j = i + 1;
                while j < lines.len() {
                    let next = lines[j].trim();
                    if next.starts_with("### ")
                        || next.starts_with("#### ")
                        || next.starts_with("## ")
                    {
                        break;
                    }
                    block.push_str(lines[j]);
                    block.push('\n');
                    j += 1;
                }

                let selector = GUARD_TEST_RE
                    .captures(&block)
                    .map(|c| c[1].trim().to_string());
                let non_testable_reason = GUARD_SKIP_RE
                    .captures(&block)
                    .map(|c| c[1].trim().to_string());
                let id = format!("{rel}::{current_req}::{scenario}");

                let row = evaluate_scenario(
                    id,
                    rel.clone(),
                    current_req.clone(),
                    scenario,
                    selector,
                    non_testable_reason,
                    &indexed,
                    &baseline_ids,
                );
                rows.push(row);
                i = j;
                continue;
            }
            i += 1;
        }
    }

    let mut report = SpecCoverageReport {
        total: rows.len() as u32,
        pass_selector: 0,
        pass_similarity: 0,
        uncertain: 0,
        fail: 0,
        skip: 0,
        baselined_failures: 0,
        scanned_test_files,
        indexed_tests: indexed.len() as u32,
        has_baseline,
        rows,
    };

    for row in &report.rows {
        match row.verdict {
            CoverageVerdict::PassSelector => report.pass_selector += 1,
            CoverageVerdict::PassSimilarity => report.pass_similarity += 1,
            CoverageVerdict::Uncertain => report.uncertain += 1,
            CoverageVerdict::Fail => {
                report.fail += 1;
                if row.baselined {
                    report.baselined_failures += 1;
                }
            }
            CoverageVerdict::Skip => report.skip += 1,
        }
    }
    Ok(report)
}

#[allow(clippy::too_many_arguments)]
fn evaluate_scenario(
    id: String,
    spec_path: String,
    requirement: String,
    scenario: String,
    selector: Option<String>,
    non_testable_reason: Option<String>,
    indexed: &[IndexedTest],
    baseline_ids: &HashSet<String>,
) -> ScenarioCoverageRow {
    let baselined = baseline_ids.contains(&id);

    if let Some(reason) = non_testable_reason {
        return ScenarioCoverageRow {
            id,
            spec_path,
            requirement,
            scenario,
            verdict: CoverageVerdict::Skip,
            selector,
            non_testable_reason: Some(reason.clone()),
            matched_test: None,
            matched_file: None,
            matched_line: None,
            score_pct: 0,
            baselined: false,
            detail: format!("Non-testable: {reason}"),
        };
    }

    if let Some(sel) = selector {
        let leaf = sel.rsplit('>').next().unwrap_or(&sel).trim();
        let matches: Vec<&IndexedTest> = indexed
            .iter()
            .filter(|t| t.title == sel || t.title == leaf || t.title.replace('_', " ") == leaf)
            .collect();
        if let Some(hit) = matches.first() {
            if hit.skipped {
                return ScenarioCoverageRow {
                    id,
                    spec_path,
                    requirement,
                    scenario,
                    verdict: CoverageVerdict::Fail,
                    selector: Some(sel),
                    non_testable_reason: None,
                    matched_test: Some(hit.title.clone()),
                    matched_file: Some(hit.file.clone()),
                    matched_line: Some(hit.line),
                    score_pct: 100,
                    baselined,
                    detail: "selector-skipped: linked test is marked skipped/ignored".into(),
                };
            }
            return ScenarioCoverageRow {
                id,
                spec_path,
                requirement,
                scenario,
                verdict: CoverageVerdict::PassSelector,
                selector: Some(sel),
                non_testable_reason: None,
                matched_test: Some(hit.title.clone()),
                matched_file: Some(hit.file.clone()),
                matched_line: Some(hit.line),
                score_pct: 100,
                baselined: false,
                detail: "Linked by explicit openspec-guard selector".into(),
            };
        }
        return ScenarioCoverageRow {
            id,
            spec_path,
            requirement,
            scenario,
            verdict: CoverageVerdict::Fail,
            selector: Some(sel),
            non_testable_reason: None,
            matched_test: None,
            matched_file: None,
            matched_line: None,
            score_pct: 0,
            baselined,
            detail: "selector-unmatched: no test matches the selector".into(),
        };
    }

    let query_tokens = tokenize(&format!("{requirement} {scenario}"));
    let mut best: Option<(u8, &IndexedTest)> = None;
    for test in indexed {
        if test.skipped {
            continue;
        }
        let score = jaccard_pct(&query_tokens, &test.tokens);
        if best.is_none_or(|(b, _)| score > b) {
            best = Some((score, test));
        }
    }

    match best {
        Some((score, hit)) if score >= 50 => ScenarioCoverageRow {
            id,
            spec_path,
            requirement,
            scenario,
            verdict: CoverageVerdict::PassSimilarity,
            selector: None,
            non_testable_reason: None,
            matched_test: Some(hit.title.clone()),
            matched_file: Some(hit.file.clone()),
            matched_line: Some(hit.line),
            score_pct: score,
            baselined: false,
            detail: format!("Matched by title similarity ({score}%)"),
        },
        Some((score, hit)) if score >= 25 => ScenarioCoverageRow {
            id,
            spec_path,
            requirement,
            scenario,
            verdict: CoverageVerdict::Uncertain,
            selector: None,
            non_testable_reason: None,
            matched_test: Some(hit.title.clone()),
            matched_file: Some(hit.file.clone()),
            matched_line: Some(hit.line),
            score_pct: score,
            baselined: false,
            detail: format!("Possible candidate ({score}%) — add explicit selector to confirm"),
        },
        _ => ScenarioCoverageRow {
            id,
            spec_path,
            requirement,
            scenario,
            verdict: CoverageVerdict::Fail,
            selector: None,
            non_testable_reason: None,
            matched_test: None,
            matched_file: None,
            matched_line: None,
            score_pct: 0,
            baselined,
            detail: "No matching test found".into(),
        },
    }
}

/// Build a budgeted, task-scoped context pack (`spec-ctx` convention) for one task
/// in an OpenSpec change, naming every omitted section so there are no silent gaps.
pub fn build_task_context_pack(
    project_root: &Path,
    change_slug: &str,
    task_num: &str,
    budget_chars: Option<u32>,
) -> Result<TaskContextPack, String> {
    let budget = budget_chars
        .map(|b| (b as usize).clamp(1_000, 64_000))
        .unwrap_or(DEFAULT_CONTEXT_BUDGET);
    let change_dir = project_root
        .join("openspec")
        .join("changes")
        .join(change_slug);
    let tasks_path = change_dir.join("tasks.md");
    let tasks_md = fs::read_to_string(&tasks_path)
        .map_err(|e| format!("Could not read tasks.md for '{change_slug}': {e}"))?;

    let mut matched_line: Option<(usize, String)> = None;
    let needle = format!("{task_num} ");
    for (idx, line) in tasks_md.lines().enumerate() {
        let trimmed = line.trim();
        if (trimmed.starts_with("- [ ] ")
            || trimmed.starts_with("- [x] ")
            || trimmed.starts_with("- [X] "))
            && trimmed[6..].trim_start().starts_with(&needle)
        {
            matched_line = Some((idx + 1, trimmed.to_string()));
            break;
        }
    }
    let (task_line_no, task_line) = matched_line
        .ok_or_else(|| format!("Task '{task_num}' was not found in {change_slug}/tasks.md"))?;

    let mut req_ids: Vec<String> = REQ_ID_RE
        .captures_iter(&task_line)
        .map(|c| c[1].to_string())
        .collect();
    req_ids.sort();
    req_ids.dedup();

    let mut candidates: Vec<TaskContextSection> = vec![TaskContextSection {
        source: format!("openspec/changes/{change_slug}/tasks.md:{task_line_no}"),
        heading: format!("{change_slug}/{task_num}"),
        body: task_line.clone(),
    }];

    // Collect matching requirements from delta specs (or all requirements if no explicit REQ-* link)
    let specs_dir = change_dir.join("specs");
    let mut spec_files = Vec::new();
    collect_files(
        &specs_dir,
        &|p| p.extension().is_some_and(|e| e == "md"),
        &mut spec_files,
    );
    let mut req_blocks: BTreeMap<String, TaskContextSection> = BTreeMap::new();
    for spec_path in spec_files {
        let Ok(content) = fs::read_to_string(&spec_path) else {
            continue;
        };
        let rel = spec_path
            .strip_prefix(project_root)
            .unwrap_or(&spec_path)
            .to_string_lossy()
            .replace('\\', "/");
        let lines: Vec<&str> = content.lines().collect();
        let mut i = 0;
        while i < lines.len() {
            let t = lines[i].trim();
            if let Some(rest) = t.strip_prefix("### Requirement:") {
                let title = rest.trim().to_string();
                let mut body = format!("{}\n", lines[i]);
                let mut j = i + 1;
                while j < lines.len()
                    && !lines[j].trim().starts_with("### Requirement:")
                    && !lines[j].trim().starts_with("## ")
                {
                    body.push_str(lines[j]);
                    body.push('\n');
                    j += 1;
                }
                let matches_req = req_ids.is_empty()
                    || req_ids
                        .iter()
                        .any(|id| title.contains(id) || body.contains(id));
                if matches_req {
                    req_blocks.insert(
                        format!("{rel}:{}", i + 1),
                        TaskContextSection {
                            source: format!("{rel}:{}", i + 1),
                            heading: title,
                            body: body.trim().to_string(),
                        },
                    );
                }
                i = j;
                continue;
            }
            i += 1;
        }
    }
    candidates.extend(req_blocks.into_values());

    // Reverse-lookup source & test files referencing any REQ-* ID (spec-ctx convention)
    if !req_ids.is_empty() {
        let mut code_files = Vec::new();
        for sub in ["src", "tests", "src-tauri/src", "src-tauri/tests"] {
            collect_files(
                &project_root.join(sub),
                &|p| {
                    let s = p.to_string_lossy();
                    s.ends_with(".ts")
                        || s.ends_with(".tsx")
                        || s.ends_with(".js")
                        || s.ends_with(".rs")
                },
                &mut code_files,
            );
        }
        for path in code_files {
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            if meta.len() > MAX_TEST_FILE_BYTES {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            if !req_ids.iter().any(|id| content.contains(id.as_str())) {
                continue;
            }
            let rel = path
                .strip_prefix(project_root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let is_test = rel.contains(".test.")
                || rel.contains(".spec.")
                || rel.starts_with("tests/")
                || rel.starts_with("src-tauri/tests/");
            for (idx, line) in content.lines().enumerate() {
                for id in &req_ids {
                    if line.contains(id.as_str()) {
                        let role = if is_test || line.to_lowercase().contains("covers") {
                            "covers"
                        } else {
                            "implements"
                        };
                        candidates.push(TaskContextSection {
                            source: format!("{rel}:{}", idx + 1),
                            heading: format!("{role} {id}"),
                            body: line.trim().to_string(),
                        });
                    }
                }
            }
        }
    }

    // Include design.md excerpt if present
    let design_path = change_dir.join("design.md");
    if let Ok(design) = fs::read_to_string(&design_path) {
        let trimmed = design.trim();
        if !trimmed.is_empty() {
            candidates.push(TaskContextSection {
                source: format!("openspec/changes/{change_slug}/design.md:1"),
                heading: "Design".into(),
                body: trimmed.to_string(),
            });
        }
    }

    let mut sections = Vec::new();
    let mut omitted = Vec::new();
    let mut used = 0usize;
    let mut rendered = String::new();

    for sec in candidates {
        let chunk = format!("-- {} | {}\n{}\n\n", sec.heading, sec.source, sec.body);
        if used + chunk.len() <= budget || sections.is_empty() {
            used += chunk.len();
            rendered.push_str(&chunk);
            sections.push(sec);
        } else {
            omitted.push(format!(
                "{} ({}, {} chars)",
                sec.heading,
                sec.source,
                sec.body.len()
            ));
        }
    }

    if !omitted.is_empty() {
        rendered.push_str("-- Omitted (exceeded budget)\n");
        for item in &omitted {
            rendered.push_str(&format!("- {item}\n"));
        }
    }

    Ok(TaskContextPack {
        change_slug: change_slug.to_string(),
        task_num: task_num.to_string(),
        budget_chars: budget as u32,
        used_chars: used as u32,
        requirement_ids: req_ids,
        sections,
        omitted,
        rendered,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyzes_selector_similarity_skip_and_baseline_deterministically() {
        let tmp = tempfile::tempdir().unwrap();
        let specs = tmp.path().join("openspec/specs/auth");
        let src = tmp.path().join("src");
        fs::create_dir_all(&specs).unwrap();
        fs::create_dir_all(&src).unwrap();

        fs::write(
            specs.join("spec.md"),
            "## Requirements\n\n\
### Requirement: Email validation\n\
\n\
#### Scenario: Empty email is rejected\n\
<!-- openspec-guard:test=\"rejects an empty email\" -->\n\
- **WHEN** empty\n\
\n\
#### Scenario: Manual screen reader check\n\
<!-- openspec-guard:non-testable reason=\"Manual NVDA verification\" -->\n\
- **WHEN** tested\n\
\n\
#### Scenario: Missing linked test\n\
<!-- openspec-guard:test=\"deleted test\" -->\n\
- **WHEN** renamed\n",
        )
        .unwrap();

        fs::write(
            src.join("auth.test.ts"),
            "it('rejects an empty email', () => { expect(true).toBe(true) })\n",
        )
        .unwrap();

        let report = analyze_spec_coverage(tmp.path(), None).unwrap();
        assert_eq!(report.total, 3);
        assert_eq!(report.pass_selector, 1);
        assert_eq!(report.skip, 1);
        assert_eq!(report.fail, 1);
        assert_eq!(report.rows[0].verdict, CoverageVerdict::PassSelector);
        assert_eq!(report.rows[1].verdict, CoverageVerdict::Skip);
        assert_eq!(report.rows[2].verdict, CoverageVerdict::Fail);
        assert!(report.rows[2].detail.contains("selector-unmatched"));
    }

    #[test]
    fn builds_budgeted_task_context_pack_with_explicit_omissions() {
        let tmp = tempfile::tempdir().unwrap();
        let change = tmp.path().join("openspec/changes/free-delivery");
        fs::create_dir_all(change.join("specs/orders")).unwrap();
        fs::write(
            change.join("tasks.md"),
            "- [ ] 1.1 Lower free delivery threshold [REQ-ORD-002]\n",
        )
        .unwrap();
        fs::write(
            change.join("specs/orders/spec.md"),
            "## ADDED Requirements\n\n### Requirement: REQ-ORD-002 Free delivery\nOrders >= $35 ship free.\n",
        )
        .unwrap();
        fs::create_dir_all(tmp.path().join("src")).unwrap();
        fs::write(
            tmp.path().join("src/delivery.ts"),
            "// REQ-ORD-002 free delivery threshold\nexport const FREE_DELIVERY = 35\n",
        )
        .unwrap();
        fs::write(
            tmp.path().join("src/delivery.test.ts"),
            "// Covers: REQ-ORD-002\nit('delivers free at 35', () => {})\n",
        )
        .unwrap();
        fs::write(change.join("design.md"), "x".repeat(5_000)).unwrap();

        let pack =
            build_task_context_pack(tmp.path(), "free-delivery", "1.1", Some(2_000)).unwrap();
        assert_eq!(pack.requirement_ids, vec!["REQ-ORD-002"]);
        assert!(pack.rendered.contains("REQ-ORD-002 Free delivery"));
        assert!(pack.rendered.contains("implements REQ-ORD-002"));
        assert!(pack.rendered.contains("covers REQ-ORD-002"));
        assert!(!pack.omitted.is_empty());
        assert!(pack.rendered.contains("Omitted (exceeded budget)"));
    }
}
