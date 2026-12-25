//! Tests with `tests/fixtures/fake-cass.sh`, which prints the documented forms. The real
//! program was never run for them.
use super::*;
use std::path::Path;

struct Fake {
    folder: tempfile::TempDir,
}

const PROGRAM: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/fake-cass.sh");

const STATUS: &str = r#"{"healthy":true,"index":{"exists":true,"fresh":true,"status":"fresh"},
    "source_scan":{"last_completed_at_ms":1798046856990,"age_seconds":60,"overdue":false},
    "recommended_action":null,"a_later_field":{"x":1}}"#;

const HITS: &str = r#"{"query":"lock","limit":20,"count":2,"total_matches":31,
  "hits":[
    {"source_path":"/home/dev/.claude/projects/harbor/a.jsonl","line_number":14,
     "agent":"claude_code","source_id":"local","conversation_id":7,"title":"Fix the lock",
     "score":12.5,"snippet":"the **lock** is held","content":"the lock is held by hb-12",
     "workspace":"/home/dev/harbor","created_at":1798046856990,"match_type":"exact",
     "origin_kind":"local","unknown":[1]},
    {"source_path":"/home/dev/.codex/sessions/b.jsonl","origin_kind":"remote",
     "created_at":"2026-12-24T10:00:00Z","content":"another lock"},
    {"agent":"cursor","content":"without a path"}],
  "_meta":{"elapsed_ms":9,"next_cursor":"abc=","wildcard_fallback":false,
     "cursor_manifest":{"count_precision":"lower_bound"}}}"#;

impl Fake {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join(".fake-cass")).unwrap();
        let fake = Self { folder };
        fake.answer("version", "cass 0.12.0\n");
        fake.answer("status", STATUS);
        fake.answer(
            "capabilities",
            r#"{"version":"0.12.0","connectors":["codex","claude_code","codex","--bad"]}"#,
        );
        fake.answer("search", HITS);
        fake
    }

    fn file(&self, name: &str) -> std::path::PathBuf {
        self.folder.path().join(".fake-cass").join(name)
    }

    fn answer(&self, name: &str, text: &str) {
        std::fs::write(self.file(name), text).unwrap();
    }

    fn fails(&self, command: &str, code: i32, stderr: &str) {
        self.answer(command, "");
        self.answer(&format!("{command}.error"), stderr);
        self.answer(&format!("{command}.exit"), &code.to_string());
    }

    fn folder(&self) -> &Path {
        self.folder.path()
    }

    fn cass(&self) -> Cass {
        self.cass_at(Path::new(PROGRAM))
    }

    fn cass_at(&self, program: &Path) -> Cass {
        Cass::for_project(&self.folder().to_string_lossy(), &program.to_string_lossy()).unwrap()
    }

    /// A program that no other test uses.
    fn own_program(&self) -> std::path::PathBuf {
        let program = self.folder().join("cass");
        std::os::unix::fs::symlink(PROGRAM, &program).unwrap();
        program
    }

    /// The arguments of each call. All of them must keep CASS from updating anything.
    fn calls(&self) -> Vec<String> {
        std::fs::read_to_string(self.file("calls"))
            .unwrap_or_default()
            .lines()
            .map(|line| {
                line.strip_prefix("refresh=0|update=1|prompt=1|")
                    .expect("updates must stay off")
                    .trim_end_matches('|')
                    .to_owned()
            })
            .collect()
    }
}

fn query(text: &str) -> SessionQuery {
    SessionQuery {
        text: text.into(),
        agent: None,
        days: None,
        this_project: false,
        limit: 20,
        cursor: None,
    }
}

fn place() -> SessionPlace {
    SessionPlace {
        source_path: "/s/a.jsonl".into(),
        source_id: Some("local".into()),
        conversation_id: Some("7".into()),
        message_index: 14,
    }
}

fn envelope(kind: &str) -> String {
    format!(
        r#"{{"error":{{"code":9,"kind":"{kind}","message":"It did not work","hint":"Run cass doctor","retryable":false}}}}"#
    )
}

#[tokio::test]
async fn the_status_reads_only_what_cass_noted_about_itself() {
    let fake = Fake::new();
    let status = fake.cass().status().await.unwrap();
    assert_eq!(status.version.as_deref(), Some("0.12.0"));
    assert_eq!(status.index, CassIndexState::Ready);
    assert_eq!(status.indexed_at, Some(1_798_046_856_990.0));
    assert_eq!(status.agents, ["claude_code", "codex"]);
    assert_eq!(status.building_for, None);
    let mut calls = fake.calls();
    calls.sort();
    assert_eq!(calls, ["--version", "capabilities|--json", "status|--json"]);
}

#[tokio::test]
async fn an_index_can_be_old_missing_or_unknown() {
    let fake = Fake::new();
    let cases = [
        (
            r#"{"healthy":false,"index":{"fresh":false}}"#,
            CassIndexState::Old,
        ),
        (
            r#"{"healthy":true,"index":{"fresh":true},"source_scan":{"overdue":true}}"#,
            CassIndexState::Old,
        ),
        (
            r#"{"healthy":false,"index":{"exists":false,"fresh":false}}"#,
            CassIndexState::Missing,
        ),
        (r#"{"healthy":true}"#, CassIndexState::Ready),
        (r#"{"something":"else"}"#, CassIndexState::Unknown),
        ("no JSON", CassIndexState::Unknown),
    ];
    for (answer, state) in cases {
        fake.answer("status", answer);
        let status = fake.cass().status().await.unwrap();
        assert_eq!(status.index, state, "{answer}");
    }
    // An unhealthy index has an exit code of its own.
    fake.answer("status", r#"{"healthy":false,"index":{"fresh":false}}"#);
    fake.answer("status.exit", "1");
    let status = fake.cass().status().await.unwrap();
    assert_eq!(status.index, CassIndexState::Old);

    fake.fails("status", 3, &envelope("missing-index"));
    let status = fake.cass().status().await.unwrap();
    assert_eq!(status.index, CassIndexState::Missing);

    fake.fails("status", 5, &envelope("maintenance-required"));
    let status = fake.cass().status().await.unwrap();
    assert_eq!(status.index, CassIndexState::Unknown);
    assert_eq!(status.advice.as_deref(), Some("Run cass doctor"));
}

#[tokio::test]
async fn an_older_cass_without_capabilities_still_has_a_status() {
    let fake = Fake::new();
    fake.fails("capabilities", 2, "error: unrecognized subcommand");
    let status = fake.cass().status().await.unwrap();
    assert!(status.agents.is_empty());
    assert_eq!(status.index, CassIndexState::Ready);
}

#[tokio::test]
async fn a_search_returns_hits_and_how_exact_the_count_is() {
    let fake = Fake::new();
    let found = fake.cass().search(&query("lock")).await.unwrap();
    assert_eq!(found.total, Some(31));
    assert!(found.total_is_minimum);
    assert_eq!(found.next_cursor.as_deref(), Some("abc="));
    assert!(!found.timed_out && !found.is_loose);

    // The one without a path cannot be opened and is left out.
    let [first, second] = &found.hits[..] else {
        panic!("{found:?}");
    };
    assert_eq!(first.message_index, Some(14));
    assert_eq!(first.conversation_id.as_deref(), Some("7"));
    assert_eq!(first.snippet, "the **lock** is held");
    assert_eq!(first.created_at, Some(1_798_046_856_990.0));
    assert!(!first.is_remote);
    assert_eq!(second.snippet, "another lock");
    assert_eq!(second.created_at, Some(1_798_106_400_000.0));
    assert_eq!(second.agent, None);
    assert!(second.is_remote);
}

#[tokio::test]
async fn a_search_never_updates_the_index_and_keeps_the_words_together() {
    let fake = Fake::new();
    let words = "it's  $HOME;\n`ls` \"a b\"";
    let mut wanted = query(words);
    fake.cass().search(&wanted).await.unwrap();
    wanted.text = "lock".into();
    wanted.this_project = true;
    wanted.agent = Some("codex".into());
    wanted.days = Some(7);
    wanted.cursor = Some("abc=".into());
    wanted.limit = 5000;
    fake.cass().search(&wanted).await.unwrap();

    let options = "--robot|--robot-meta|--mode|lexical|--no-maintenance|--timeout|20000|--max-content-length|4000";
    assert_eq!(
        fake.calls(),
        [
            format!("search|it's $HOME; `ls` \"a b\"|{options}|--limit|20"),
            format!(
                "search|lock|{options}|--limit|100|--workspace|{}|--agent|codex|--days|7|--cursor|abc=",
                fake.folder().display()
            ),
        ]
    );
}

#[tokio::test]
async fn texts_that_cass_would_read_as_options_are_not_sent() {
    let fake = Fake::new();
    let long = "x".repeat(501);
    for text in ["", "  \n", "--help", "-lock", "a\0b", &long] {
        let error = fake.cass().search(&query(text)).await.unwrap_err();
        assert_eq!(error.kind, CassErrorKind::Query, "{text:?}");
    }
    let mut wanted = query("lock");
    wanted.agent = Some("--all".into());
    assert!(fake.cass().search(&wanted).await.is_err());
    wanted.agent = None;
    wanted.cursor = Some("--all".into());
    assert!(fake.cass().search(&wanted).await.is_err());

    let from = |change: fn(&mut SessionPlace)| {
        let mut place = place();
        change(&mut place);
        place
    };
    for place in [
        from(|place| place.source_path = "--output".into()),
        from(|place| place.source_id = Some("-x".into())),
        from(|place| place.conversation_id = Some("-x".into())),
    ] {
        assert!(fake.cass().read(&place).await.is_err());
    }
    assert!(fake.calls().is_empty());
}

#[tokio::test]
async fn an_empty_answer_after_a_timeout_is_marked() {
    let fake = Fake::new();
    fake.answer("search", r#"{"hits":[],"budget":{"timed_out":true}}"#);
    let found = fake.cass().search(&query("lock")).await.unwrap();
    assert!(found.timed_out);
    assert_eq!(found.total, None);

    fake.answer("search", r#"{"hits":[],"total_matches":0,"_meta":{}}"#);
    let found = fake.cass().search(&query("lock")).await.unwrap();
    assert!(!found.timed_out);
    assert_eq!(found.total, Some(0));
}

#[tokio::test]
async fn an_answer_in_another_form_is_an_error() {
    let fake = Fake::new();
    for answer in ["", "Found 3 sessions", "[]", r#"{"results":[]}"#] {
        fake.answer("search", answer);
        let error = fake.cass().search(&query("lock")).await.unwrap_err();
        assert_eq!(error.kind, CassErrorKind::Unsupported, "{answer:?}");
    }
}

#[tokio::test]
async fn failures_are_told_apart() {
    use CassErrorKind::*;
    let fake = Fake::new();
    let cases = [
        // The kind in the answer is more exact than the code.
        (9, envelope("missing-index"), NoIndex),
        (9, envelope("missing_db"), NoIndex),
        (9, envelope("lock-busy"), Busy),
        (10, envelope("timeout"), Timeout),
        (9, envelope("maintenance-required"), Maintenance),
        (9, envelope("not-found"), NotFound),
        (9, envelope("something-new"), Other),
        // Only the code.
        (1, String::new(), Other),
        (
            2,
            "error: unexpected argument '--no-maintenance' found\n\nUsage: cass".into(),
            Unsupported,
        ),
        (2, envelope("usage"), Query),
        (3, String::new(), NoIndex),
        (4, String::new(), Other),
        (5, String::new(), Maintenance),
        (6, String::new(), NotFound),
        (7, String::new(), Busy),
        (8, String::new(), Other),
        (9, String::new(), Other),
        (13, String::new(), NotFound),
        (15, String::new(), Other),
        (70, String::new(), Other),
        (130, String::new(), Other),
    ];
    for (code, stderr, kind) in cases {
        fake.fails("search", code, &stderr);
        let error = fake.cass().search(&query("lock")).await.unwrap_err();
        assert_eq!(error.kind, kind, "{code} {stderr}");
        assert!(!error.message.is_empty());
    }
    // A log line in front does not hide the reason.
    fake.fails(
        "search",
        7,
        &format!("WARN slow disk\n{}\n", envelope("lock-busy")),
    );
    let error = fake.cass().search(&query("lock")).await.unwrap_err();
    assert_eq!(error.message, "It did not work");
    assert_eq!(error.hint.as_deref(), Some("Run cass doctor"));
}

#[tokio::test]
async fn the_messages_around_a_hit_are_read_in_every_likely_form() {
    let fake = Fake::new();
    let list = r#"{"messages":[
        {"message_index":13,"role":"user","content":"Why is it locked?"},
        {"message_index":14,"role":"assistant","content":[{"type":"text","text":"It is held"},{"type":"tool"}]},
        {"message_index":15,"role":"tool","content":""}]}"#;
    let sides = r#"{"context":{"before":[{"role":"user","text":"Why is it locked?","index":13}],
        "target":{"role":"assistant","text":"It is held"},"after":[]}}"#;
    for answer in [list, sides] {
        fake.answer("expand", answer);
        let messages = fake.cass().read(&place()).await.unwrap();
        let read: Vec<_> = messages
            .iter()
            .map(|m| (m.role.as_deref(), m.text.as_str(), m.is_hit))
            .collect();
        assert_eq!(
            read,
            [
                (Some("user"), "Why is it locked?", false),
                (Some("assistant"), "It is held", true)
            ],
            "{answer}"
        );
    }
    assert_eq!(
        fake.calls()[0],
        "expand|/s/a.jsonl|--message-index|14|-C|5|--json|--source|local|--conversation-id|7"
    );
    fake.answer("expand", r#"{"unknown":true}"#);
    let error = fake.cass().read(&place()).await.unwrap_err();
    assert_eq!(error.kind, CassErrorKind::Unsupported);
}

#[tokio::test]
async fn long_messages_are_cut_and_huge_answers_refused() {
    let fake = Fake::new();
    let hit = |chars: usize| {
        let text = "é".repeat(chars);
        format!(r#"{{"hits":[{{"source_path":"/s/a","content":"{text}"}}]}}"#)
    };
    fake.answer("search", &hit(50_000));
    let found = fake.cass().search(&query("lock")).await.unwrap();
    assert_eq!(found.hits[0].text.chars().count(), 20_000);
    fake.answer("search", &hit(9 * 1024 * 1024));
    let error = fake.cass().search(&query("lock")).await.unwrap_err();
    assert_eq!(error.message, "CASS returned more than 16 MiB of data.");
}

#[tokio::test]
async fn a_call_that_takes_too_long_is_ended_and_its_output_is_not_repeated() {
    let fake = Fake::new();
    fake.answer("search.wait", "a private line of a session");
    let limit = Duration::from_millis(300);
    let error = fake.cass().run(&["search", "lock"], limit).await;
    let error = error.err().unwrap();
    assert_eq!(error.kind, CassErrorKind::Timeout);
    assert!(!format!("{error:?}").contains("private"));
}

#[tokio::test]
async fn a_program_that_is_gone_counts_as_not_installed() {
    let fake = Fake::new();
    let program = fake.own_program();
    let cass = fake.cass_at(&program);
    std::fs::remove_file(&program).unwrap();
    let error = cass.status().await.unwrap_err();
    assert_eq!(error.kind, CassErrorKind::NotInstalled);
}

#[tokio::test]
async fn only_one_index_is_built_at_a_time() {
    let fake = Fake::new();
    fake.answer("index.hold", "");
    let cass = fake.cass_at(&fake.own_program());
    let first = tokio::spawn({
        let cass = cass.clone();
        async move { cass.build_index().await }
    });
    while fake.calls().is_empty() {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(cass.status().await.unwrap().building_for.is_some());
    let second = cass.build_index().await.unwrap_err();
    assert_eq!(second.kind, CassErrorKind::Busy);
    std::fs::remove_file(fake.file("index.hold")).unwrap();
    first.await.unwrap().unwrap();
    assert_eq!(cass.status().await.unwrap().building_for, None);
    let builds = |calls: Vec<String>| {
        calls
            .iter()
            .filter(|call| call.starts_with("index"))
            .count()
    };
    assert_eq!(fake.calls()[0], "index|--full|--json");
    assert_eq!(builds(fake.calls()), 1);
}
