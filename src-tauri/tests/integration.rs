//! The backend against a real project with the real bd and openspec programs.
//!
//! `bun run test:integration` creates the project (see scripts/test-data) and runs these
//! tests once with the embedded database and once with a Dolt server. They share the
//! project, so a test changes only issues that it created itself.

use beadspec_lib::bd::api::{BeadsDataSource, JournalRecord, LiveUpdateMode, Transport};
use beadspec_lib::commands::formulas::{self, FormulaValue, FormulaVariableKind};
use beadspec_lib::commands::issue_changes::{change_all, IssueChange, SeenIssue};
use beadspec_lib::commands::openspec::{
    get_change_progress, import, list_changes, read_change_artifact,
    reconcile_tasks_checkboxes_from_snapshot, validate_open_spec,
};
use beadspec_lib::commands::read::load_task_detail;
use beadspec_lib::commands::write::write_issue;
use beadspec_lib::db::sse::SseParser;
use beadspec_lib::needs_you::{needs_you, reminders, reminders::Reminders, NeedKind};
use chrono::Utc;
use serde_json::Value;
use std::path::Path;
use std::time::Duration;

const ACTOR: &str = "integration-test";

struct Project {
    path: String,
    source: BeadsDataSource,
    server: bool,
}

impl Project {
    async fn open() -> Self {
        let path = std::env::var("BEADSPEC_TEST_PROJECT").expect("run `bun run test:integration`");
        let marker = Path::new(&path).join("../../../.beadspec-test-data.json");
        assert!(marker.is_file(), "{path} is not a disposable test project");
        let server = match std::env::var("BEADSPEC_TEST_BACKEND").as_deref() {
            Ok("server") => true,
            Ok("embedded") => false,
            other => panic!("unknown BEADSPEC_TEST_BACKEND: {other:?}"),
        };
        let source = BeadsDataSource::connect(&path, "", ACTOR).await.unwrap();
        Self {
            path,
            source,
            server,
        }
    }

    async fn write(&self, args: &[&str]) -> String {
        write_issue(&self.source, args)
            .await
            .unwrap_or_else(|error| panic!("{args:?}: {error}"))
    }

    /// Creates an issue and returns its ID.
    async fn create(&self, title: &str) -> String {
        let title_arg = format!("--title={title}");
        let output = self
            .write(&["create", &title_arg, "--priority=0", "--type=task"])
            .await;
        let issues = self.source.list_issues().await.unwrap();
        let issue = issues
            .iter()
            .find(|issue| issue["title"] == title)
            .expect("created issue is listed");
        let id = text(issue, "id");
        assert!(
            output.contains(&id),
            "the interface reads the ID from: {output}"
        );
        id
    }

    async fn issue(&self, id: &str) -> Value {
        self.source.get_issue(id).await.unwrap()
    }

    async fn cli_json(&self, args: &[&str]) -> Value {
        serde_json::from_str(&self.source.run_cli(args).await.unwrap()).unwrap()
    }
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().unwrap_or_default().to_owned()
}

fn ids(values: &[Value]) -> Vec<String> {
    values.iter().map(|value| text(value, "id")).collect()
}

fn sorted(value: &Value) -> Vec<&str> {
    let mut items: Vec<_> = value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    items.sort_unstable();
    items
}

/// The issues the project was created from.
fn sample_issues() -> Vec<Value> {
    include_str!("../../test-data/harbor/issues.jsonl")
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn uses_the_transport_that_fits_the_backend() {
    let project = Project::open().await;
    let id = project.create("Transport check").await;
    let status = project.source.status().await;
    let expected = if project.server {
        Transport::Http
    } else {
        Transport::Cli
    };
    assert_eq!(status.read_transport, expected);
    assert_eq!(status.write_transport, expected, "{:?}", status.reason);
    project.write(&["delete", &id, "--force"]).await;
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn lists_every_sample_issue_with_its_fields() {
    let project = Project::open().await;
    let issues = project.source.list_issues().await.unwrap();
    for expected in sample_issues() {
        let id = text(&expected, "id");
        let issue = issues
            .iter()
            .find(|issue| issue["id"] == expected["id"])
            .unwrap_or_else(|| panic!("{id} is missing"));
        for field in ["title", "status", "priority", "issue_type", "assignee"] {
            assert_eq!(issue[field], expected[field], "{field} of {id}");
        }
        assert_eq!(
            sorted(&issue["labels"]),
            sorted(&expected["labels"]),
            "labels of {id}"
        );
    }
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn shows_details_with_dependencies_in_both_directions() {
    let project = Project::open().await;
    let detail = load_task_detail(&project.source, "harbor-9k2.2")
        .await
        .unwrap();
    assert!(detail.description.unwrap().contains("EXCLUDE USING gist"));
    let mut dependencies = detail.dependencies;
    dependencies.sort();
    assert_eq!(dependencies, ["harbor-9k2", "harbor-9k2.1"]);
    let mut dependents = detail.dependents;
    dependents.sort();
    assert_eq!(dependents, ["harbor-9k2.4", "harbor-9k2.5"]);

    assert!(project.source.get_issue("harbor-nope").await.is_err());
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn ready_leaves_out_blocked_and_closed_issues() {
    let project = Project::open().await;
    let ready = ids(&project.source.ready(None).await.unwrap());
    for id in ["harbor-4fd", "harbor-9k2.3", "harbor-k4p"] {
        assert!(ready.iter().any(|r| r == id), "{id} is ready: {ready:?}");
    }
    for id in ["harbor-9k2.1", "harbor-9k2.4", "harbor-j7n", "harbor-c0e"] {
        assert!(!ready.iter().any(|r| r == id), "{id} is not ready");
    }
    let in_epic = ids(&project.source.ready(Some("harbor-9k2")).await.unwrap());
    assert_eq!(in_epic, ["harbor-9k2.3"]);
    let (explained_ready, explained_blocked) = project.source.ready_explained().await.unwrap();
    assert!(
        !explained_ready
            .iter()
            .any(|row| row["id"] == "harbor-9k2.4"),
        "blocked issue is not in ready_explained"
    );
    if project
        .source
        .run_cli(&["ready", "--explain", "--json", "--limit", "1"])
        .await
        .is_ok()
    {
        assert!(explained_ready
            .iter()
            .any(|row| row["id"] == "harbor-4fd" && row["reason"].is_string()));
        assert!(explained_blocked
            .iter()
            .any(|row| row["id"] == "harbor-9k2.4"));
    }
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn creates_edits_closes_and_deletes_an_issue() {
    let project = Project::open().await;
    // Text that a shell or an option parser would change.
    let title = "Quote \"this\" & keep $HOME, 100% -- ümläut";
    let id = project.create(title).await;
    assert_eq!(project.issue(&id).await["priority"], 0);

    let description = "First line\n\n- [ ] `code`\n--force";
    project
        .write(&["update", &id, &format!("--description={description}")])
        .await;
    project.write(&["update", &id, "--priority=3"]).await;
    project
        .write(&["update", &id, "--status=in_progress"])
        .await;
    project.write(&["tag", &id, "area:web"]).await;
    project.write(&["tag", &id, "area:api"]).await;
    project
        .write(&["update", &id, "--remove-label=area:web"])
        .await;
    let issue = project.issue(&id).await;
    assert_eq!(issue["title"], title);
    assert_eq!(issue["description"], description);
    assert_eq!(issue["priority"], 3);
    assert_eq!(issue["status"], "in_progress");
    assert_eq!(sorted(&issue["labels"]), ["area:api"]);

    project.write(&["close", &id]).await;
    assert_eq!(project.issue(&id).await["status"], "closed");
    project.write(&["reopen", &id]).await;
    assert_eq!(project.issue(&id).await["status"], "open");

    project.write(&["delete", &id, "--force"]).await;
    let issues = project.source.list_issues().await.unwrap();
    assert!(!ids(&issues).contains(&id));
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn an_open_dependency_blocks_closing() {
    let project = Project::open().await;
    let blocked = project.create("Blocked issue").await;
    let blocker = project.create("Blocking issue").await;
    project.write(&["dep", "add", &blocked, &blocker]).await;
    let detail = load_task_detail(&project.source, &blocked).await.unwrap();
    assert_eq!(detail.dependencies, [blocker.as_str()]);
    let detail = load_task_detail(&project.source, &blocker).await.unwrap();
    assert_eq!(detail.dependents, [blocked.as_str()]);

    // The interface reads the blocking issues from this message.
    let error = write_issue(&project.source, &["close", &blocked])
        .await
        .unwrap_err();
    assert_eq!(error, format!("blocked by open issues [{blocker}]"));

    project.write(&["dep", "remove", &blocked, &blocker]).await;
    project.write(&["close", &blocked]).await;
    for id in [&blocked, &blocker] {
        project.write(&["delete", id, "--force"]).await;
    }
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn keeps_and_adds_comments() {
    let project = Project::open().await;
    let comments = project
        .cli_json(&["comments", "harbor-9k2.2", "--json"])
        .await;
    assert_eq!(comments[0]["author"], "priya");
    assert_eq!(
        comments[1]["text"],
        "Constraint is in. Next: map the error to a 409."
    );

    let id = project.create("Issue with a comment").await;
    let body = "--looks like an option\nsecond line";
    project.write(&["comment", &id, "--", body]).await;
    let comments = project.cli_json(&["comments", &id, "--json"]).await;
    assert_eq!(comments[0]["text"], body);
    assert_eq!(comments[0]["author"], ACTOR);
    project.write(&["delete", &id, "--force"]).await;
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn answers_a_human_decision() {
    let project = Project::open().await;
    let waiting = project.cli_json(&["human", "list", "--json"]).await;
    let waiting = ids(waiting.as_array().unwrap());
    assert!(waiting.contains(&"harbor-n3v".to_owned()), "{waiting:?}");

    let id = project.create("Decide something").await;
    project.write(&["tag", &id, "human"]).await;
    project
        .source
        .run_cli(&["human", "respond", &id, "Go ahead"])
        .await
        .unwrap();
    let comments = project.cli_json(&["comments", &id, "--json"]).await;
    assert!(comments.to_string().contains("Go ahead"), "{comments}");
    assert_eq!(project.issue(&id).await["status"], "closed");
    project.write(&["delete", &id, "--force"]).await;
    project.source.stop().await;
}

/// The journal records that `db::poller` turns into `tasks_changed` events.
/// bd opens a deferred issue and removes its date as soon as something asks for ready work.
#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn work_that_was_put_off_comes_back_after_bd_has_opened_it() {
    let project = Project::open().await;
    let source = &project.source;
    let id = project.create("Look at this again later").await;
    project.write(&["update", &id, "--status=blocked"]).await;
    let folder = tempfile::tempdir().unwrap();
    let reminders = Reminders::new(Some(folder.path()));

    // Put off in the main folder, looked at in a worktree.
    let worktree = folder.path().join("worktree");
    let git = std::process::Command::new("git")
        .args([
            "-C",
            &project.path,
            "worktree",
            "add",
            "--quiet",
            "--detach",
        ])
        .arg(&worktree)
        .status();
    assert!(git.unwrap().success());
    let other_path = worktree.to_str().unwrap();
    let other = BeadsDataSource::connect(other_path, "", ACTOR)
        .await
        .unwrap();
    assert_eq!(other.workspace(), source.workspace());
    let main = reminders::Project {
        workspace: source.workspace(),
        folder: &project.path,
    };
    let in_worktree = reminders::Project {
        workspace: other.workspace(),
        folder: other_path,
    };

    let now = Utc::now();
    let until = now + Duration::from_secs(8);
    let until = until.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();
    let change = IssueChange::PutOff { until: Some(until) };
    let seen = SeenIssue {
        id: id.clone(),
        status: "blocked".into(),
        priority: 0,
        assignee: None,
        value: None,
        shown: None,
    };
    let results = change_all(source, &[seen], &change, now.fixed_offset())
        .await
        .unwrap();
    reminders.after_change(main, &change, &Default::default(), &results);
    assert_eq!(
        project.issue(&id).await["status"],
        "deferred",
        "{results:?}"
    );

    tokio::time::sleep(Duration::from_secs(9)).await;
    project.cli_json(&["ready", "--json"]).await;
    let opened = project.issue(&id).await;
    assert_eq!(opened["status"], "open");
    assert!(opened["defer_until"].is_null(), "{opened}");

    // The list of issues follows changes from outside after a few seconds.
    let mut found = None;
    for _ in 0..30 {
        let snapshot = source.snapshot().await.unwrap();
        if snapshot
            .get(&id)
            .is_some_and(|row| row.task.status == "open")
        {
            let now_ms = Utc::now().timestamp_millis() as f64;
            let due = reminders.due(in_worktree, &snapshot, now_ms);
            let needs = needs_you(&snapshot, &due, now_ms);
            found = needs.items.into_iter().find(|item| item.id == id);
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    assert_eq!(found.map(|item| item.kind), Some(NeedKind::Due));
    other.stop().await;
    let git = std::process::Command::new("git")
        .args(["-C", &project.path, "worktree", "remove", "--force"])
        .arg(&worktree)
        .status();
    assert!(git.unwrap().success());
    project.write(&["delete", &id, "--force"]).await;
    source.stop().await;
}

fn formula_values(values: &[(&str, &str)]) -> Vec<FormulaValue> {
    values
        .iter()
        .map(|(name, value)| FormulaValue {
            name: (*name).into(),
            value: (*value).into(),
        })
        .collect()
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn a_formula_with_values_is_previewed_and_started() {
    let project = Project::open().await;
    let folder = Path::new(&project.path).join(".beads/formulas");
    std::fs::create_dir_all(&folder).unwrap();
    let files = [
        (
            "berth-inspection.formula.toml",
            include_str!("fixtures/berth-inspection.formula.toml"),
        ),
        (
            "winter-inspection.formula.toml",
            "formula = \"winter-inspection\"\nextends = [\"berth-inspection\"]\ntype = \"workflow\"\nversion = 1\n",
        ),
    ];
    for (file, text) in files {
        std::fs::write(folder.join(file), text).unwrap();
    }

    // The variables come from the formula it extends.
    let form = formulas::read(&project.source, "winter-inspection")
        .await
        .unwrap();
    let variable = |name: &str| {
        form.variables
            .iter()
            .find(|variable| variable.name == name)
            .unwrap()
    };
    assert_eq!(variable("berth").description, "Number of the berth");
    assert_eq!(variable("berth").pattern.as_deref(), Some("^[A-Z][0-9]+$"));
    assert_eq!(variable("season").choices, ["spring", "autumn"]);
    assert_eq!(variable("days").kind, FormulaVariableKind::Number);
    assert_eq!(variable("days").default.as_deref(), Some("14"));
    assert_eq!(variable("diver").kind, FormulaVariableKind::YesNo);
    assert!(!variable("signer").declared);

    // What the form calls required is what bd refuses to go without.
    let required: Vec<_> = form
        .variables
        .iter()
        .filter(|variable| variable.required)
        .map(|variable| variable.name.as_str())
        .collect();
    assert_eq!(required, ["berth", "notes"]);
    let error = formulas::preview(&project.source, "winter-inspection", &[])
        .await
        .unwrap_err();
    assert!(
        error.contains("berth") && error.contains("notes"),
        "{error}"
    );
    assert!(!error.contains("signer"), "{error}");

    let name = "berth-inspection";
    let wrong = formula_values(&[("berth", "a7"), ("notes", "x")]);
    let error = formulas::preview(&project.source, name, &wrong)
        .await
        .unwrap_err();
    assert!(error.contains("does not match pattern"), "{error}");

    // Text that a shell, an option parser or the parser of the preview could trip over.
    let notes = "--dry-run \"quoted\" $HOME `id`\n  - second (from here)";
    let values = formula_values(&[
        ("berth", "A7"),
        ("notes", notes),
        ("diver", "true"),
        ("season", ""),
    ]);
    let before = project.source.list_issues().await.unwrap().len();
    let preview = formulas::preview(&project.source, name, &values)
        .await
        .unwrap();
    assert_eq!(preview.output, None);
    let titles: Vec<_> = preview
        .issues
        .iter()
        .map(|issue| (issue.depth, issue.title.as_str()))
        .collect();
    let noted = format!("Note: {notes}");
    assert_eq!(titles[0], (0, name));
    for expected in [
        (1, "Inspect berth A7 for spring"),
        (1, "Send a diver to berth A7"),
        (1, noted.as_str()),
        (2, "Write the report within 14 days"),
    ] {
        assert!(titles.contains(&expected), "{expected:?} in {titles:?}");
    }
    let after = project.source.list_issues().await.unwrap().len();
    assert_eq!(after, before, "a preview creates nothing");

    let labels = ["branch:main".to_owned(), "repo:harbor".to_owned()];
    let started = formulas::start(&project.source, name, &values, &labels)
        .await
        .unwrap();
    assert_eq!(started.label_problem, None);
    assert_eq!(started.issues as usize, preview.issues.len());

    // The list folds them under one row, because they all name the same run.
    let snapshot = project.source.snapshot().await.unwrap();
    let run: Vec<_> = snapshot
        .rows()
        .filter(|row| row.task.run_id.as_deref() == Some(started.id.as_str()))
        .collect();
    let mut expected: Vec<_> = preview.issues.iter().map(|issue| &issue.title).collect();
    let mut created: Vec<_> = run.iter().map(|row| &row.task.title).collect();
    expected.sort();
    created.sort();
    assert_eq!(created, expected);
    for row in &run {
        for label in &labels {
            assert!(row.task.labels.contains(label), "{} {label}", row.task.id);
        }
    }

    // The other tests expect the issues of the sample only.
    let mut ids: Vec<&str> = run.iter().map(|row| row.task.id.as_str()).collect();
    ids.sort_by_key(|id| *id == started.id);
    for id in ids {
        project.write(&["delete", id, "--force"]).await;
    }
    std::fs::remove_dir_all(&folder).unwrap();
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn live_updates_report_a_change() {
    let project = Project::open().await;
    let source = &project.source;
    let status = source.enable_journal().await.unwrap();
    assert!(status.journal_enabled);
    assert_ne!(status.live_update_mode, LiveUpdateMode::Disabled);

    if project.server {
        let head = source.events_page(i64::MAX, 1).await.unwrap().head;
        let mut stream = source.open_event_stream(head).await.unwrap();
        let id = project.create("Streamed issue").await;
        let record = tokio::time::timeout(Duration::from_secs(20), async {
            let mut parser = SseParser::default();
            loop {
                let chunk = stream.chunk().await.unwrap().expect("stream stays open");
                for frame in parser.push(&chunk).unwrap() {
                    let record: JournalRecord = serde_json::from_str(&frame.data).unwrap();
                    if record.issue_id == id {
                        return record;
                    }
                }
            }
        })
        .await
        .expect("the stream reports the new issue");
        assert!(record.seq > head);
        assert_eq!(record.op, "create");
        project.write(&["delete", &id, "--force"]).await;
    } else {
        let id = project.create("Polled issue").await;
        let output = source
            .run_cli(&[
                "events", "tail", "--since", "0", "--limit", "1000", "--json",
            ])
            .await
            .unwrap();
        let records: Vec<JournalRecord> = output
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert!(records
            .iter()
            .any(|record| record.issue_id == id && record.op == "create"));
        project.write(&["delete", &id, "--force"]).await;
    }
    source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn lists_and_reads_openspec_changes() {
    let project = Project::open().await;
    let changes = list_changes(project.path.clone()).await.unwrap();
    let names: Vec<_> = changes
        .iter()
        .map(|change| (change.slug.as_str(), change.is_archived))
        .collect();
    assert_eq!(
        names,
        [
            ("add-berth-reservations", false),
            ("board-update-time", false),
            ("offline-tablets", false),
            ("rotate-webhook-keys", false),
            ("upgrade-postgres", false),
            ("wind-warnings", false),
            ("remove-soap-endpoint", true),
            ("vessel-history-pages", true),
        ]
    );
    let berths = &changes[0];
    assert!(berths.has_proposal && berths.has_design && berths.has_tasks);
    assert_eq!(berths.specs, ["berth-reservations", "notifications"]);
    assert!(!changes[2].has_tasks && !changes[2].has_design);

    let progress = get_change_progress(project.path.clone(), "add-berth-reservations".into())
        .await
        .unwrap();
    assert_eq!((progress.done, progress.total), (4, 11));
    let spec = read_change_artifact(
        project.path.clone(),
        "2025-10-14-vessel-history-pages".into(),
        "specs/vessel-history/spec.md".into(),
    )
    .await
    .unwrap();
    assert!(spec.contains("### Requirement: Page through visits"));
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn validates_openspec_changes() {
    let project = Project::open().await;
    let valid = validate_open_spec(&project.path, "add-berth-reservations")
        .await
        .unwrap();
    assert!(valid.valid, "{:?}", valid.errors);
    let invalid = validate_open_spec(&project.path, "upgrade-postgres")
        .await
        .unwrap();
    assert!(!invalid.valid);
    assert!(
        invalid.errors[0].contains("must include at least one scenario"),
        "{:?}",
        invalid.errors
    );
    project.source.stop().await;
}

#[tokio::test]
#[ignore = "run `bun run test:integration`"]
async fn imports_a_change_once_and_syncs_its_checkboxes() {
    let project = Project::open().await;
    let change = "rotate-webhook-keys";
    let preview = import::preview(&project.source, change).await.unwrap();
    let result = import::run(&project.source, change, &preview.default_choices())
        .await
        .unwrap();
    assert_eq!(result.created.len(), 6);
    assert!(result.problems.is_empty(), "{:?}", result.problems);
    let again = import::preview(&project.source, change).await.unwrap();
    assert!(again.default_choices().create.is_empty());

    let issues = project.source.list_issues().await.unwrap();
    let first = issues
        .iter()
        .find(|issue| text(issue, "title").starts_with("1.1 Store the previous signing key"))
        .expect("imported task");
    assert_eq!(
        sorted(&first["labels"]),
        [
            "branch:main",
            "openspec:rotate-webhook-keys",
            "repo:harbor",
            "worktree:harbor"
        ]
    );

    project.write(&["close", &text(first, "id")]).await;
    let snapshot = project.source.snapshot().await.unwrap();
    let report = reconcile_tasks_checkboxes_from_snapshot(&project.path, &snapshot, None).await;
    assert!(report.errors.is_empty(), "{:?}", report.errors);
    let progress = get_change_progress(project.path.clone(), change.into())
        .await
        .unwrap();
    assert_eq!((progress.done, progress.total), (1, 6));
    project.source.stop().await;
}
