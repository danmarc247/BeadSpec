//! Integration tests for the BeadSpec+ agent run engine using ONLY the local Fake Agent harness.
//! No real coding agent binary (claude, codex, gemini, opencode, copilot) is ever invoked.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use beadspec_lib::agent_runs::protocol::{
    AgentDriverKind, AgentRunAnswer, AgentRunEnvelope, AgentRunEvent, AgentRunMode, AgentRunStatus,
    PermissionMode, PolicyDecision, RunLimits, StartAgentRunRequest,
};
use beadspec_lib::agent_runs::{AgentRunManager, EventSink};

fn make_request(
    project: &std::path::Path,
    mode: AgentRunMode,
    permission_mode: PermissionMode,
    scenario: &str,
    limits: Option<RunLimits>,
) -> StartAgentRunRequest {
    StartAgentRunRequest {
        project_path: project.to_string_lossy().into_owned(),
        change_name: "cancel-berth".into(),
        worktree_path: None,
        mode,
        driver: AgentDriverKind::Fake,
        permission_mode,
        limits,
        prompt: "Review cancellation rules".into(),
        external_confirmed: false,
        scenario: Some(scenario.into()),
        custom_command: None,
    }
}

fn collector() -> (Arc<Mutex<Vec<AgentRunEnvelope>>>, EventSink) {
    let events = Arc::new(Mutex::new(Vec::new()));
    let cloned = events.clone();
    let sink: EventSink = Arc::new(move |env| {
        cloned.lock().unwrap().push(env);
    });
    (events, sink)
}

async fn wait_until<F>(timeout: Duration, mut predicate: F) -> bool
where
    F: FnMut() -> bool,
{
    let deadline = tokio::time::Instant::now() + timeout;
    while tokio::time::Instant::now() < deadline {
        if predicate() {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    predicate()
}

#[tokio::test]
async fn explore_streams_notes_questions_and_decisions_and_persists_log() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));
    let (events, sink) = collector();

    let started = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Explore,
                PermissionMode::PlanOnly,
                "explore",
                None,
            ),
            sink,
        )
        .unwrap();

    let finished = manager
        .wait_for_run(&started.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(finished.status, AgentRunStatus::Completed);
    assert_eq!(finished.turns, 1);
    assert!(finished.cost_usd_estimate > 0.0);

    let received = events.lock().unwrap().clone();
    assert!(received
        .iter()
        .any(|e| matches!(e.event, AgentRunEvent::Started { .. })));
    assert!(received.iter().any(|e| match &e.event {
        AgentRunEvent::Message { text, .. } => {
            text.contains("Explored") && !text.contains("beadspec-notes")
        }
        _ => false,
    }));
    assert!(received
        .iter()
        .any(|e| matches!(e.event, AgentRunEvent::Question { .. })));
    assert!(received.iter().any(|e| matches!(
        e.event,
        AgentRunEvent::Decision {
            confirmed_by_user: false,
            ..
        }
    )));

    let log = manager.get_run_log(&started.run_id).unwrap();
    assert_eq!(log.run.status, AgentRunStatus::Completed);
    assert!(!log.events.is_empty());

    let listed = manager
        .list_runs(&project.path().to_string_lossy(), Some("cancel-berth"))
        .unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].run_id, started.run_id);
}

#[tokio::test]
async fn draft_streams_draft_file_previews() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));
    let (events, sink) = collector();

    let started = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Draft,
                PermissionMode::PlanOnly,
                "draft",
                None,
            ),
            sink,
        )
        .unwrap();

    let finished = manager
        .wait_for_run(&started.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(finished.status, AgentRunStatus::Completed);

    let received = events.lock().unwrap();
    let draft = received.iter().find_map(|env| match &env.event {
        AgentRunEvent::Draft { files, .. } => Some(files),
        _ => None,
    });
    let files = draft.expect("expected Draft event");
    assert!(files.iter().any(|f| f.path == "proposal.md"));
    assert!(files.iter().any(|f| f.path == "tasks.md"));
}

#[tokio::test]
async fn answering_question_settles_decision_and_completes() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));
    let (events, sink) = collector();

    let started = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Explore,
                PermissionMode::PlanOnly,
                "question",
                None,
            ),
            sink,
        )
        .unwrap();

    let got_question = wait_until(Duration::from_secs(5), || {
        events
            .lock()
            .unwrap()
            .iter()
            .any(|env| matches!(env.event, AgentRunEvent::Question { answered: None, .. }))
    })
    .await;
    assert!(got_question, "expected pending Question event");

    let req_id = events
        .lock()
        .unwrap()
        .iter()
        .find_map(|env| match &env.event {
            AgentRunEvent::Question {
                request_id,
                answered: None,
                ..
            } => Some(request_id.clone()),
            _ => None,
        })
        .unwrap();

    manager
        .answer_run(
            &started.run_id,
            AgentRunAnswer::QuestionAnswer {
                request_id: req_id,
                answer: "Up to 24 hours before arrival".into(),
            },
        )
        .unwrap();

    let finished = manager
        .wait_for_run(&started.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(finished.status, AgentRunStatus::Completed);

    let received = events.lock().unwrap();
    assert!(received.iter().any(|env| match &env.event {
        AgentRunEvent::Decision { title, .. } => title.contains("24 hours"),
        _ => false,
    }));
}

#[tokio::test]
async fn permission_policy_denies_in_plan_only_and_enforces_approvals_in_workspace_write() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    std::fs::write(project.path().join("README.md"), "hello").unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));

    // 1. PlanOnly denies all writes and commands automatically without waiting.
    let (plan_events, plan_sink) = collector();
    let plan_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Explore,
                PermissionMode::PlanOnly,
                "permission",
                None,
            ),
            plan_sink,
        )
        .unwrap();
    let plan_done = manager
        .wait_for_run(&plan_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(plan_done.status, AgentRunStatus::Completed);
    let plan_msg = plan_events
        .lock()
        .unwrap()
        .iter()
        .find_map(|env| match &env.event {
            AgentRunEvent::Message { text, .. } if text.starts_with("Policy results:") => {
                Some(text.clone())
            }
            _ => None,
        })
        .unwrap();
    assert!(plan_msg.contains("tool-read=allow"), "{plan_msg}");
    assert!(plan_msg.contains("tool-write-ok=deny"), "{plan_msg}");
    assert!(plan_msg.contains("tool-write-escape=deny"), "{plan_msg}");
    assert!(plan_msg.contains("tool-write-git=deny"), "{plan_msg}");
    assert!(plan_msg.contains("tool-cmd-chain=deny"), "{plan_msg}");

    // 2. WorkspaceWrite allows normal write, denies path escape, and asks for .git/config & chained cmd.
    let (ws_events, ws_sink) = collector();
    let ws_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Build,
                PermissionMode::WorkspaceWrite,
                "permission",
                None,
            ),
            ws_sink,
        )
        .unwrap();

    // Wait for `.git/config` approval prompt and deny it.
    let asked_git = wait_until(Duration::from_secs(5), || {
        ws_events.lock().unwrap().iter().any(|env| {
            matches!(
                &env.event,
                AgentRunEvent::ToolRequest {
                    request_id,
                    decision: PolicyDecision::Ask,
                    resolved: None,
                    ..
                } if request_id == "tool-write-git"
            )
        })
    })
    .await;
    assert!(asked_git, "expected Ask for .git/config");
    manager
        .answer_run(
            &ws_run.run_id,
            AgentRunAnswer::ToolApproval {
                request_id: "tool-write-git".into(),
                allow: false,
                allow_in_run: false,
            },
        )
        .unwrap();

    // Wait for chained shell command approval prompt and allow it.
    let asked_cmd = wait_until(Duration::from_secs(5), || {
        ws_events.lock().unwrap().iter().any(|env| {
            matches!(
                &env.event,
                AgentRunEvent::ToolRequest {
                    request_id,
                    decision: PolicyDecision::Ask,
                    resolved: None,
                    ..
                } if request_id == "tool-cmd-chain"
            )
        })
    })
    .await;
    assert!(asked_cmd, "expected Ask for chained shell command");
    manager
        .answer_run(
            &ws_run.run_id,
            AgentRunAnswer::ToolApproval {
                request_id: "tool-cmd-chain".into(),
                allow: true,
                allow_in_run: false,
            },
        )
        .unwrap();

    let ws_done = manager
        .wait_for_run(&ws_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(ws_done.status, AgentRunStatus::Completed);
    let ws_msg = ws_events
        .lock()
        .unwrap()
        .iter()
        .find_map(|env| match &env.event {
            AgentRunEvent::Message { text, .. } if text.starts_with("Policy results:") => {
                Some(text.clone())
            }
            _ => None,
        })
        .unwrap();
    assert!(ws_msg.contains("tool-read=allow"), "{ws_msg}");
    assert!(ws_msg.contains("tool-write-ok=allow"), "{ws_msg}");
    assert!(ws_msg.contains("tool-write-escape=deny"), "{ws_msg}");
    assert!(ws_msg.contains("tool-write-git=deny"), "{ws_msg}");
    assert!(ws_msg.contains("tool-cmd-chain=allow"), "{ws_msg}");
}

#[tokio::test]
async fn hard_limits_stop_cost_turn_and_duration_runs() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));

    // Cost limit ($0.75 vs $0.40/step -> stops on step 2 at $0.80)
    let (_, sink1) = collector();
    let cost_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Build,
                PermissionMode::PlanOnly,
                "cost-limit",
                Some(RunLimits {
                    max_duration_secs: 30,
                    max_cost_usd_estimate: 0.75,
                    max_turns: 20,
                }),
            ),
            sink1,
        )
        .unwrap();
    let cost_done = manager
        .wait_for_run(&cost_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(cost_done.status, AgentRunStatus::Stopped);
    assert!(cost_done
        .stop_reason
        .as_deref()
        .unwrap_or("")
        .contains("Budget limit"));

    // Turn limit (3 turns)
    let (_, sink2) = collector();
    let turn_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Build,
                PermissionMode::PlanOnly,
                "turn-limit",
                Some(RunLimits {
                    max_duration_secs: 30,
                    max_cost_usd_estimate: 10.0,
                    max_turns: 3,
                }),
            ),
            sink2,
        )
        .unwrap();
    let turn_done = manager
        .wait_for_run(&turn_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(turn_done.status, AgentRunStatus::Stopped);
    assert_eq!(turn_done.turns, 3);
    assert!(turn_done
        .stop_reason
        .as_deref()
        .unwrap_or("")
        .contains("Turn limit"));

    // Duration limit (1 second on hanging scenario)
    let (_, sink3) = collector();
    let dur_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Build,
                PermissionMode::PlanOnly,
                "duration-limit",
                Some(RunLimits {
                    max_duration_secs: 1,
                    max_cost_usd_estimate: 10.0,
                    max_turns: 20,
                }),
            ),
            sink3,
        )
        .unwrap();
    let dur_done = manager
        .wait_for_run(&dur_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(dur_done.status, AgentRunStatus::Stopped);
    assert!(dur_done
        .stop_reason
        .as_deref()
        .unwrap_or("")
        .contains("Time limit"));
}

#[tokio::test]
async fn stop_agent_run_kills_process_tree_including_grandchild() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));
    let (events, sink) = collector();

    let run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Build,
                PermissionMode::PlanOnly,
                "spawn-child",
                Some(RunLimits {
                    max_duration_secs: 60,
                    max_cost_usd_estimate: 5.0,
                    max_turns: 10,
                }),
            ),
            sink,
        )
        .unwrap();

    let got_pid = wait_until(Duration::from_secs(5), || {
        events.lock().unwrap().iter().any(|env| match &env.event {
            AgentRunEvent::Message { text, .. } => text.starts_with("grandchild_pid:"),
            _ => false,
        })
    })
    .await;
    assert!(got_pid, "expected grandchild_pid message");

    let grandchild_pid: i32 = events
        .lock()
        .unwrap()
        .iter()
        .find_map(|env| match &env.event {
            AgentRunEvent::Message { text, .. } => {
                text.strip_prefix("grandchild_pid:")?.trim().parse().ok()
            }
            _ => None,
        })
        .unwrap();
    assert!(grandchild_pid > 0, "expected positive grandchild pid");

    #[cfg(unix)]
    {
        // Confirm grandchild is running before Stop.
        assert_eq!(unsafe { libc::kill(grandchild_pid, 0) }, 0);
    }

    let stopped = manager.stop_run(&run.run_id).await.unwrap();
    assert_eq!(stopped.status, AgentRunStatus::Stopped);

    #[cfg(unix)]
    {
        // Confirm grandchild died with the process group.
        let dead = wait_until(Duration::from_secs(5), || unsafe {
            libc::kill(grandchild_pid, 0) != 0
        })
        .await;
        assert!(
            dead,
            "grandchild pid {grandchild_pid} survived stop_agent_run"
        );
    }
}

#[tokio::test]
async fn a_run_ends_with_its_agent_when_a_background_process_keeps_the_pipes_open() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));

    // With and without a final message of the agent.
    for prompt in ["finish and exit", "just exit"] {
        let (events, sink) = collector();
        let mut request = make_request(
            project.path(),
            AgentRunMode::Build,
            PermissionMode::PlanOnly,
            "leave-child",
            None,
        );
        request.prompt = prompt.into();
        let run = manager.start_run(request, sink).unwrap();
        let ended = wait_until(Duration::from_secs(10), || {
            let runs = manager.list_runs(&project.path().to_string_lossy(), None);
            runs.unwrap()
                .iter()
                .any(|r| r.run_id == run.run_id && r.status == AgentRunStatus::Completed)
        })
        .await;
        // An active run accepts answers, a finished one does not.
        let released = wait_until(Duration::from_secs(5), || {
            let answer = AgentRunAnswer::UserMessage { text: "hi".into() };
            manager.answer_run(&run.run_id, answer).is_err()
        })
        .await;

        #[cfg(unix)]
        for envelope in events.lock().unwrap().iter() {
            if let AgentRunEvent::Message { text, .. } = &envelope.event {
                if let Some(pid) = text.strip_prefix("grandchild_pid:") {
                    let pid: i32 = pid.parse().unwrap();
                    // The service was alive the whole time, so it really held the pipes.
                    assert_eq!(unsafe { libc::kill(pid, libc::SIGKILL) }, 0);
                }
            }
        }
        assert!(
            ended && released,
            "{prompt}: ended {ended}, released {released}"
        );
        drop(events);
    }
}

#[tokio::test]
async fn crash_and_bad_notes_are_handled_safely() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));

    // Crash scenario surfaces exit code 7.
    let (crash_events, crash_sink) = collector();
    let crash_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Explore,
                PermissionMode::PlanOnly,
                "crash",
                None,
            ),
            crash_sink,
        )
        .unwrap();
    let crash_done = manager
        .wait_for_run(&crash_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(crash_done.status, AgentRunStatus::Failed);
    assert!(crash_events.lock().unwrap().iter().any(|env| matches!(
        env.event,
        AgentRunEvent::Failed {
            exit_code: Some(7),
            ..
        }
    )));

    // Broken beadspec-notes JSON emits warning without failing the run.
    let (bad_events, bad_sink) = collector();
    let bad_run = manager
        .start_run(
            make_request(
                project.path(),
                AgentRunMode::Explore,
                PermissionMode::PlanOnly,
                "bad-notes",
                None,
            ),
            bad_sink,
        )
        .unwrap();
    let bad_done = manager
        .wait_for_run(&bad_run.run_id, Duration::from_secs(10))
        .await
        .unwrap();
    assert_eq!(bad_done.status, AgentRunStatus::Completed);
    assert!(bad_events
        .lock()
        .unwrap()
        .iter()
        .any(|env| match &env.event {
            AgentRunEvent::Warning { message, .. } => message.contains("beadspec-notes"),
            _ => false,
        }));
}

#[tokio::test]
async fn drivers_that_cannot_work_are_refused_with_and_without_consent() {
    let data_dir = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let manager = AgentRunManager::new(Some(data_dir.path().to_path_buf()));
    assert_eq!(AgentDriverKind::WORKING, [AgentDriverKind::Fake]);

    for (driver, name) in [
        (AgentDriverKind::Claude, "Claude Code"),
        (AgentDriverKind::Codex, "Codex"),
        (AgentDriverKind::Acp, "ACP"),
        (AgentDriverKind::Custom, "your own agent command"),
    ] {
        for confirmed in [false, true] {
            let mut request = make_request(
                project.path(),
                AgentRunMode::Explore,
                PermissionMode::PlanOnly,
                "explore",
                None,
            );
            request.driver = driver;
            request.external_confirmed = confirmed;
            // Would prove a start, and is no coding agent.
            request.custom_command = Some("beadspec-no-such-program".into());
            let error = manager.start_run(request, collector().1).unwrap_err();
            assert!(
                error.contains("cannot run") && error.contains(name),
                "{error}"
            );
        }
    }
    let project = project.path().to_string_lossy().into_owned();
    assert!(manager.list_runs(&project, None).unwrap().is_empty());
}
