use super::session_log::MAX_LINE_BYTES;
use super::*;
use serde_json::{json, Value};
use std::io::Write;
use std::time::Duration;

const PROJECT: &str = "/workspace/harbor";

/// A home folder with invented logs.
struct Home {
    dir: tempfile::TempDir,
    scanner: Scanner,
}

impl Home {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
            scanner: Scanner::default(),
        }
    }

    fn write(&self, path: &str, lines: &[Value]) -> PathBuf {
        let text: String = lines.iter().map(|line| format!("{line}\n")).collect();
        self.write_text(path, &text)
    }

    fn write_text(&self, path: &str, text: &str) -> PathBuf {
        let path = self.dir.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, text).unwrap();
        path
    }

    fn scan(&mut self, project: &str) -> Vec<LocalAgentCost> {
        self.scanner.scan(self.dir.path(), project)
    }

    /// The only session of the project.
    fn session(&mut self) -> LocalAgentCost {
        let mut sessions = self.scan(PROJECT);
        assert_eq!(sessions.len(), 1, "{sessions:?}");
        sessions.remove(0)
    }
}

fn append(path: &Path, text: &str) {
    let mut file = fs::OpenOptions::new().append(true).open(path).unwrap();
    file.write_all(text.as_bytes()).unwrap();
}

/// Sets how long ago a log was changed.
fn age(path: &Path, minutes: u64) {
    let time = SystemTime::now() - Duration::from_secs(minutes * 60);
    let file = fs::OpenOptions::new().write(true).open(path).unwrap();
    file.set_modified(time).unwrap();
}

fn claude(session: &str, message: &str, usage: Value) -> Value {
    json!({
        "type": "assistant", "sessionId": session, "cwd": PROJECT,
        "message": {"id": message, "model": "claude-opus-4-5-20251101", "usage": usage},
    })
}

fn codex_meta(cwd: &str) -> [Value; 2] {
    [
        json!({"type": "session_meta", "payload": {"id": "codex-1", "cwd": cwd}}),
        json!({"type": "turn_context", "payload": {"model": "gpt-5"}}),
    ]
}

fn codex_count(info: Value) -> Value {
    json!({"type": "event_msg", "payload": {"type": "token_count", "info": info}})
}

fn codex_usage(input: u32, cached: u32, output: u32, reasoning: u32) -> Value {
    json!({
        "input_tokens": input, "cached_input_tokens": cached, "output_tokens": output,
        "reasoning_output_tokens": reasoning, "total_tokens": input + output,
    })
}

fn assert_usd(session: &LocalAgentCost, expected: f64) {
    let cost = session.cost_usd_estimate;
    assert!((cost - expected).abs() < 1e-9, "{cost} is not {expected}");
}

#[test]
fn reads_claude_codex_and_opencode_logs_of_the_project() {
    let mut home = Home::new();
    home.write(
        ".claude/projects/-workspace-harbor/s1.jsonl",
        &[
            json!({
                "sessionId": "claude-1", "cwd": PROJECT, "gitBranch": "feat/harbor-9k2.2-berths",
                "message": {
                    "model": "claude-sonnet-4-5-20250929", "content": "SECRET_PROMPT",
                    "usage": {"input_tokens": 100_000, "output_tokens": 20_000, "cache_read_input_tokens": 50_000},
                },
            }),
            json!({
                "sessionId": "claude-1", "cwd": PROJECT,
                "message": {
                    "model": "claude-sonnet-4-5-20250929",
                    "usage": {"input_tokens": 50_000, "output_tokens": 10_000, "cache_creation_input_tokens": 10_000},
                },
            }),
        ],
    );
    home.write(
        ".claude/projects/-workspace-other/s2.jsonl",
        &[json!({
            "sessionId": "other", "cwd": "/workspace/other",
            "message": {"model": "claude-opus-4-1", "usage": {"input_tokens": 9, "output_tokens": 9}},
        })],
    );
    home.write(
        ".codex/sessions/2026/12/25/rollout-1.jsonl",
        &[
            json!({
                "type": "session_meta",
                "payload": {"id": "codex-1", "cwd": "/workspace/harbor/packages/api", "git": {"branch": "fix/harbor-4fd"}},
            }),
            json!({"type": "turn_context", "payload": {"model": "o3"}}),
            codex_count(json!({"last_token_usage": codex_usage(200_000, 100_000, 25_000, 5_000)})),
        ],
    );
    home.write(
        ".local/share/opencode/storage/message/ses_1/msg_1.json",
        &[json!({
            "sessionID": "opencode-1", "directory": PROJECT, "modelID": "gemini-2.5-pro",
            "tokens": {"input": 80_000, "output": 10_000, "cache": {"read": 40_000, "write": 0}},
        })],
    );

    let sessions = home.scan(PROJECT);
    assert_eq!(sessions.len(), 3);
    let of = |agent: &str| sessions.iter().find(|s| s.agent == agent).unwrap();

    let claude = of("claude-code");
    assert_eq!(claude.session_id, "claude-1");
    assert_eq!(claude.issue_id.as_deref(), Some("harbor-9k2.2"));
    assert_eq!(claude.input_tokens, 150_000.0);
    assert_eq!(claude.output_tokens, 30_000.0);
    assert_eq!(claude.cache_tokens, 60_000.0);
    assert_eq!((claude.model_calls, claude.unpriced), (2, 0));
    // 150k at $3, 30k at $15, 50k read at $0.30, 10k written at $3.75
    assert_usd(claude, 0.45 + 0.45 + 0.015 + 0.0375);

    let codex = of("codex");
    assert_eq!(codex.session_id, "codex-1");
    assert_eq!(codex.issue_id.as_deref(), Some("harbor-4fd"));
    assert_eq!(codex.model.as_deref(), Some("o3"));
    assert_usd(codex, 0.2 + 0.05 + 0.2);

    let opencode = of("opencode");
    assert_eq!(opencode.session_id, "opencode-1");
    assert_usd(opencode, 0.1 + 0.1 + 0.005);

    assert!(!serde_json::to_string(&sessions)
        .unwrap()
        .contains("SECRET_PROMPT"));
}

#[test]
fn a_claude_message_counts_once_with_its_last_usage() {
    let mut home = Home::new();
    let first = home.write(
        ".claude/projects/p/first.jsonl",
        &[
            claude(
                "s1",
                "msg_1",
                json!({"input_tokens": 1000, "output_tokens": 1}),
            ),
            claude(
                "s1",
                "msg_1",
                json!({"input_tokens": 1000, "output_tokens": 1}),
            ),
            claude(
                "s1",
                "msg_1",
                json!({"input_tokens": 1000, "output_tokens": 200}),
            ),
            claude(
                "s1",
                "msg_2",
                json!({"input_tokens": 10, "output_tokens": 20}),
            ),
        ],
    );
    age(&first, 10);
    // A forked session starts with a copy of the messages.
    home.write(
        ".claude/projects/p/fork.jsonl",
        &[
            claude(
                "s2",
                "msg_1",
                json!({"input_tokens": 1000, "output_tokens": 200}),
            ),
            claude(
                "s2",
                "msg_3",
                json!({"input_tokens": 5, "output_tokens": 6}),
            ),
        ],
    );

    let sessions = home.scan(PROJECT);
    let of = |id: &str| sessions.iter().find(|s| s.session_id == id).unwrap();
    let counts = |s: &LocalAgentCost| (s.model_calls, s.input_tokens, s.output_tokens);
    assert_eq!(counts(of("s1")), (2, 1010.0, 220.0));
    assert_eq!(counts(of("s2")), (1, 5.0, 6.0));
}

#[test]
fn claude_cache_writes_have_the_price_of_their_duration() {
    let mut home = Home::new();
    home.write(
        ".claude/projects/p/s.jsonl",
        &[claude(
            "s",
            "msg_1",
            json!({
                "input_tokens": 0, "output_tokens": 0,
                "cache_creation_input_tokens": 300_000,
                "cache_creation": {"ephemeral_5m_input_tokens": 100_000, "ephemeral_1h_input_tokens": 200_000},
            }),
        )],
    );
    let session = home.session();
    assert_eq!(session.cache_tokens, 300_000.0);
    assert_usd(&session, 0.625 + 2.0);
}

#[test]
fn fast_answers_have_no_price() {
    let mut home = Home::new();
    home.write(
        ".claude/projects/p/s.jsonl",
        &[claude(
            "s",
            "msg_1",
            json!({"input_tokens": 10, "output_tokens": 5, "speed": "fast"}),
        )],
    );
    let session = home.session();
    assert_eq!((session.model_calls, session.unpriced), (1, 1));
    assert_eq!(session.cost_usd_estimate, 0.0);
}

#[test]
fn codex_counts_cached_input_and_reasoning_once() {
    let mut home = Home::new();
    let [meta, turn] = codex_meta(PROJECT);
    let first = codex_usage(100_000, 80_000, 10_000, 4_000);
    let second = codex_usage(50_000, 40_000, 2_000, 1_000);
    let both = codex_usage(150_000, 120_000, 12_000, 5_000);
    home.write(
        ".codex/sessions/r.jsonl",
        &[
            meta,
            turn,
            codex_count(Value::Null),
            codex_count(json!({"total_token_usage": first, "last_token_usage": first})),
            codex_count(json!({"total_token_usage": both, "last_token_usage": second})),
            // Codex repeats the counters when its rate limits change.
            codex_count(json!({"total_token_usage": both, "last_token_usage": second})),
        ],
    );
    let session = home.session();
    assert_eq!(session.input_tokens, 30_000.0);
    assert_eq!(session.cache_tokens, 120_000.0);
    assert_eq!(session.output_tokens, 12_000.0);
    assert_eq!(session.model_calls, 2);
    assert_usd(&session, 0.0375 + 0.015 + 0.12);
}

#[test]
fn codex_totals_alone_are_not_added_up() {
    let mut home = Home::new();
    let [meta, turn] = codex_meta(PROJECT);
    let total = |usage| codex_count(json!({"total_token_usage": usage}));
    home.write(
        ".codex/sessions/r.jsonl",
        &[
            meta,
            turn,
            total(codex_usage(100, 50, 10, 0)),
            total(codex_usage(300, 150, 30, 0)),
            // The counters started again.
            total(codex_usage(40, 0, 4, 0)),
        ],
    );
    let session = home.session();
    assert_eq!(session.input_tokens, 150.0 + 40.0);
    assert_eq!(session.cache_tokens, 150.0);
    assert_eq!(session.output_tokens, 34.0);
}

#[test]
fn unknown_models_return_zero_cost_with_unpriced_count() {
    let mut home = Home::new();
    home.write(
        ".claude/projects/p/s.jsonl",
        &[json!({
            "sessionId": "s", "cwd": PROJECT,
            "message": {"model": "mystery-local-llm-7b", "usage": {"input_tokens": 5000, "output_tokens": 1000}},
        })],
    );
    let session = home.session();
    assert_eq!((session.cost_usd_estimate, session.unpriced), (0.0, 1));
    assert_eq!(session.input_tokens, 5_000.0);
}

#[test]
fn missing_folders_broken_lines_and_huge_lines_do_not_stop_the_scan() {
    let mut home = Home::new();
    assert!(home.scan(PROJECT).is_empty());

    let usage = json!({"input_tokens": 1, "output_tokens": 1});
    let huge = "x".repeat(MAX_LINE_BYTES as usize);
    home.write_text(
        ".claude/projects/p/s.jsonl",
        &format!(
            "not json\n{{broken\n\n{}\n{{\"text\":\"{huge}\"}}\n{}",
            claude("s", "msg_1", usage.clone()),
            // No line break at the end.
            claude("s", "msg_2", usage),
        ),
    );
    assert_eq!(home.session().model_calls, 2);
}

#[test]
fn a_refresh_reads_only_what_was_added() {
    let mut home = Home::new();
    let usage = json!({"input_tokens": 100, "output_tokens": 10});
    let line = format!("{}\n", claude("s", "msg_1", usage.clone()));
    let path = home.write_text(".claude/projects/p/s.jsonl", &line.repeat(3));
    assert_eq!(home.session().input_tokens, 100.0);

    // Damage a part that was read. A second look at it would lose the message.
    let mut text = fs::read(&path).unwrap();
    let kept = text.len() - 64;
    text[..kept].fill(b' ');
    let modified = fs::metadata(&path).unwrap().modified().unwrap();
    fs::write(&path, &text).unwrap();
    let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
    file.set_modified(modified).unwrap();
    assert_eq!(home.session().input_tokens, 100.0);

    // The agent writes a line in two steps, and another usage for a known message.
    let next = format!("{}\n", claude("s", "msg_2", usage));
    let (start, end) = next.split_at(40);
    append(&path, start);
    assert_eq!(home.session().model_calls, 1);
    append(&path, end);
    let last = claude(
        "s",
        "msg_1",
        json!({"input_tokens": 100, "output_tokens": 50}),
    );
    append(&path, &format!("{last}\n"));
    let session = home.session();
    assert_eq!((session.model_calls, session.output_tokens), (2, 60.0));
}

#[test]
fn a_replaced_or_deleted_log_is_not_mixed_with_the_old_one() {
    let mut home = Home::new();
    let line = |message, output| {
        claude(
            "s",
            message,
            json!({"input_tokens": 1, "output_tokens": output}),
        )
    };
    let name = ".claude/projects/p/s.jsonl";
    let path = home.write(name, &[line("msg_1", 10), line("msg_2", 10)]);
    assert_eq!(home.session().output_tokens, 20.0);

    home.write(name, &[line("msg_3", 30)]);
    assert_eq!(home.session().output_tokens, 30.0);

    let longer = [line("msg_4", 40), line("msg_5", 1), line("msg_6", 1)];
    home.write(name, &longer);
    assert_eq!(home.session().output_tokens, 42.0);

    // The same size at another time.
    home.write(
        name,
        &[line("msg_4", 50), line("msg_5", 1), line("msg_6", 1)],
    );
    age(&path, 5);
    assert_eq!(home.session().output_tokens, 52.0);

    fs::remove_file(&path).unwrap();
    assert!(home.scan(PROJECT).is_empty());
    assert!(home.scanner.logs.is_empty());
}

#[test]
fn newer_logs_of_other_projects_do_not_use_up_the_limit() {
    let mut home = Home::new();
    let line = |session: &str, cwd: &str| {
        json!({
            "sessionId": session, "cwd": cwd,
            "message": {"model": "gpt-5-mini", "usage": {"input_tokens": 100, "output_tokens": 50}},
        })
    };
    for index in 0..MAX_FILES + 15 {
        let id = format!("ours-{index:04}");
        let path = home.write(
            &format!(".claude/projects/p/{id}.jsonl"),
            &[line(&id, PROJECT)],
        );
        age(&path, 1000 + index as u64);
        let id = format!("other-{index:04}");
        home.write(
            &format!(".claude/projects/q/{id}.jsonl"),
            &[line(&id, "/workspace/other")],
        );
    }
    let sessions = home.scan(PROJECT);
    assert_eq!(sessions.len(), MAX_FILES);
    // The oldest ones are left out.
    let last = format!("ours-{:04}", MAX_FILES - 1);
    assert_eq!(sessions.last().unwrap().session_id, last);
}

#[test]
fn an_opencode_session_with_many_messages_is_one_log() {
    let mut home = Home::new();
    for index in 0..MAX_FILES + 5 {
        home.write(
            &format!(".local/share/opencode/storage/message/ses_1/msg_{index}.json"),
            &[json!({
                "id": format!("msg_{index}"), "sessionID": "ses_1", "path": {"cwd": PROJECT},
                "modelID": "gpt-5", "tokens": {"input": 1, "output": 1},
            })],
        );
    }
    assert_eq!(home.session().model_calls as usize, MAX_FILES + 5);
}

#[test]
fn projects_with_the_same_folder_name_stay_apart_but_worktrees_belong_together() {
    let mut home = Home::new();
    let places = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(places.path()).unwrap();
    let project = root.join("work/harbor");
    let namesake = root.join("private/harbor");
    let worktree = root.join("trees/harbor-fix");
    let neighbour = root.join("work/harbor-old");
    fs::create_dir_all(project.join(".git/worktrees/harbor-fix")).unwrap();
    for folder in [&namesake, &worktree, &neighbour] {
        fs::create_dir_all(folder).unwrap();
    }
    fs::write(
        project.join(".git/worktrees/harbor-fix/gitdir"),
        format!("{}\n", worktree.join(".git").display()),
    )
    .unwrap();
    for (id, cwd) in [
        ("own", project.join("src")),
        ("namesake", namesake.clone()),
        ("worktree", worktree),
        ("neighbour", neighbour),
    ] {
        home.write(
            &format!(".claude/projects/p/{id}.jsonl"),
            &[json!({
                "sessionId": id, "cwd": cwd,
                "message": {"model": "gpt-5", "usage": {"input_tokens": 1, "output_tokens": 1}},
            })],
        );
    }
    let mut ids = |project: &Path| {
        let sessions = home.scan(&project.to_string_lossy());
        let mut ids: Vec<String> = sessions.into_iter().map(|s| s.session_id).collect();
        ids.sort();
        ids
    };
    assert_eq!(ids(&project), ["own", "worktree"]);
    assert_eq!(ids(&namesake), ["namesake"]);
}
