//! Agent run engine: normalized event streaming, strict Rust permission enforcement,
//! configurable duration/cost/turn limits, clean process-group cancellation, and
//! persistent bounded logs.

pub mod driver;
pub mod fake_driver;
pub mod policy;
pub mod protocol;
pub mod store;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch};

use crate::openspec_worktrees::validate_change_slug;
use crate::process::{HideConsole, ProcessTree};
use crate::tool_privacy::WithoutStatistics;
use crate::tools::probe::TargetEnvironment;

use driver::{AgentDriver, DriverSignal, ExternalCliDriver};
use fake_driver::FakeAgentDriver;
use policy::decide_tool_action;
use protocol::{
    split_agent_reply, AgentDriverKind, AgentRunAnswer, AgentRunEnvelope, AgentRunEvent,
    AgentRunLog, AgentRunStatus, AgentRunSummary, PolicyDecision, RunLimits, StartAgentRunRequest,
    ToolAction,
};
use store::{sanitize_envelope, sanitize_text, RunStore};

/// Maximum tail of stderr kept for crash diagnostics (64 KiB).
const MAX_STDERR_BYTES: usize = 64 * 1024;
/// Maximum consecutive malformed stdout lines before aborting the run.
const MAX_CONSECUTIVE_BAD_LINES: u32 = 20;

/// How long to read the output of an ended agent. A background process that it
/// started may keep the pipes open for as long as it runs.
const PIPE_GRACE: Duration = Duration::from_secs(1);

static RUN_COUNTER: AtomicU32 = AtomicU32::new(1);
static ACTIVE_RUN_COUNT: AtomicUsize = AtomicUsize::new(0);

/// Returns true while at least one local agent run is active.
pub fn has_active_runs() -> bool {
    ACTIVE_RUN_COUNT.load(Ordering::Relaxed) > 0
}

/// Sink receiving sanitized normalized envelopes as a run progresses.
pub type EventSink = Arc<dyn Fn(AgentRunEnvelope) + Send + Sync>;

#[derive(Debug, Clone)]
struct PendingTool {
    tool_name: String,
    action: ToolAction,
    grant_key: Option<String>,
}

#[derive(Debug)]
enum ControlMessage {
    UserMessage {
        text: String,
    },
    QuestionAnswer {
        request_id: String,
        answer: String,
    },
    ToolApproval {
        request_id: String,
        allow: bool,
        allow_in_run: bool,
    },
    Stop {
        reason: String,
    },
}

struct ActiveRun {
    control_tx: mpsc::UnboundedSender<ControlMessage>,
    done_rx: watch::Receiver<bool>,
    summary: Arc<Mutex<AgentRunSummary>>,
}

/// Managed registry of live and persisted agent runs.
pub struct AgentRunManager {
    store: RunStore,
    active: Arc<Mutex<HashMap<String, ActiveRun>>>,
}

fn not_active(run_id: &str) -> String {
    format!("Agent run “{run_id}” is not currently active.")
}

impl AgentRunManager {
    pub fn new(app_data_dir: Option<PathBuf>) -> Self {
        let base = app_data_dir
            .or_else(crate::paths::app_data_dir)
            .unwrap_or_else(std::env::temp_dir);
        Self {
            store: RunStore::new(base),
            active: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn store(&self) -> &RunStore {
        &self.store
    }

    fn live_ids(&self) -> HashSet<String> {
        self.active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .keys()
            .cloned()
            .collect()
    }

    /// Lists saved and active runs for a project (optionally filtered to one change).
    pub fn list_runs(
        &self,
        project_path: &str,
        change_name: Option<&str>,
    ) -> Result<Vec<AgentRunSummary>, String> {
        let live = self.live_ids();
        let mut runs = self.store.list_runs(project_path, change_name, &live)?;
        let active_guard = self.active.lock().unwrap_or_else(|e| e.into_inner());
        for run in &mut runs {
            if let Some(live_entry) = active_guard.get(&run.run_id) {
                *run = live_entry
                    .summary
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .clone();
            }
        }
        Ok(runs)
    }

    /// Reads the persisted bounded log and current summary for `run_id`.
    pub fn get_run_log(&self, run_id: &str) -> Result<AgentRunLog, String> {
        let live = self.live_ids();
        let mut log = self.store.get_run_log(run_id, &live)?;
        if let Some(live_entry) = self
            .active
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(run_id)
        {
            log.run = live_entry
                .summary
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone();
        }
        Ok(log)
    }

    /// Starts a new agent run, enforcing driver opt-in confirmation, workspace bounds,
    /// permission policy, and hard duration/cost/turn limits.
    pub fn start_run(
        &self,
        req: StartAgentRunRequest,
        sink: EventSink,
    ) -> Result<AgentRunSummary, String> {
        let _slug = validate_change_slug(&req.change_name)?;
        match TargetEnvironment::resolve(Some(&req.project_path)) {
            Ok(TargetEnvironment::Local) => {}
            Ok(_) => {
                return Err("Local agent runs are not available for remote projects yet.".into());
            }
            Err(error) => return Err(error),
        }

        let project_root = dunce::canonicalize(&req.project_path)
            .map_err(|_| format!("Project folder not found: {}", req.project_path))?;
        if !project_root.is_dir() {
            return Err(format!("Not a folder: {}", req.project_path));
        }

        let workspace_root = match req
            .worktree_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(wt) => {
                let path = dunce::canonicalize(wt)
                    .map_err(|_| format!("Worktree folder not found: {wt}"))?;
                if !path.is_dir() {
                    return Err(format!("Worktree path is not a folder: {wt}"));
                }
                path
            }
            None => project_root.clone(),
        };

        if req.driver.is_external() && !req.external_confirmed {
            return Err(
                "External coding agents require explicit user confirmation before starting.".into(),
            );
        }

        let limits = req
            .limits
            .clone()
            .unwrap_or_else(|| RunLimits::defaults_for(req.mode))
            .validated()?;

        let driver: Box<dyn AgentDriver> = match req.driver {
            AgentDriverKind::Fake => {
                Box::new(FakeAgentDriver::new(self.store.root().join("harness")))
            }
            other => Box::new(ExternalCliDriver::new(other)),
        };

        let command_spec = driver.build_command(&workspace_root, &req)?;

        let run_id = next_run_id();
        let started_at_ms = now_ms();
        let initial_summary = AgentRunSummary {
            run_id: run_id.clone(),
            project_path: req.project_path.clone(),
            change_name: req.change_name.clone(),
            worktree_path: req.worktree_path.clone(),
            driver: req.driver,
            mode: req.mode,
            permission_mode: req.permission_mode,
            limits: limits.clone(),
            status: AgentRunStatus::Running,
            started_at_ms,
            ended_at_ms: None,
            turns: 0,
            input_tokens: 0,
            output_tokens: 0,
            cost_usd_estimate: 0.0,
            pending_requests: 0,
            last_message: None,
            stop_reason: None,
        };
        self.store.save_summary(&initial_summary)?;

        let mut cmd = Command::new(&command_spec.program);
        cmd.without_statistics()
            .args(&command_spec.args)
            .current_dir(&command_spec.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (k, v) in &command_spec.env {
            cmd.env(k, v);
        }
        cmd.hide_console();

        let (child, tree) = ProcessTree::spawn(&mut cmd)
            .map_err(|error| format!("Could not start agent process: {error}"))?;

        let (control_tx, control_rx) = mpsc::unbounded_channel();
        let (done_tx, done_rx) = watch::channel(false);
        let summary_arc = Arc::new(Mutex::new(initial_summary.clone()));

        {
            let mut active = self.active.lock().unwrap_or_else(|e| e.into_inner());
            active.insert(
                run_id.clone(),
                ActiveRun {
                    control_tx,
                    done_rx,
                    summary: summary_arc.clone(),
                },
            );
        }
        ACTIVE_RUN_COUNT.fetch_add(1, Ordering::Relaxed);

        let manager_active = self.active.clone();
        let store = self.store.clone();
        let run_id_task = run_id.clone();
        let summary_task = summary_arc.clone();

        tokio::spawn(async move {
            run_driver_loop(RunTaskContext {
                run_id: run_id_task.clone(),
                req,
                limits,
                workspace_root,
                driver,
                child,
                tree,
                control_rx,
                summary: summary_task,
                store,
                sink,
            })
            .await;

            {
                let mut active = manager_active.lock().unwrap_or_else(|e| e.into_inner());
                active.remove(&run_id_task);
            }
            ACTIVE_RUN_COUNT.fetch_sub(1, Ordering::Relaxed);
            let _ = done_tx.send(true);
        });

        Ok(initial_summary)
    }

    /// The project in which an active run works.
    pub fn project_of(&self, run_id: &str) -> Result<String, String> {
        let active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        let handle = active.get(run_id).ok_or_else(|| not_active(run_id))?;
        let summary = handle.summary.lock().unwrap_or_else(|e| e.into_inner());
        Ok(summary.project_path.clone())
    }

    /// Sends a user answer, tool approval/denial, or follow-up message to an active run.
    pub fn answer_run(
        &self,
        run_id: &str,
        answer: AgentRunAnswer,
    ) -> Result<AgentRunSummary, String> {
        let active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        let handle = active.get(run_id).ok_or_else(|| not_active(run_id))?;

        let msg = match answer {
            AgentRunAnswer::QuestionAnswer { request_id, answer } => {
                ControlMessage::QuestionAnswer { request_id, answer }
            }
            AgentRunAnswer::ToolApproval {
                request_id,
                allow,
                allow_in_run,
            } => ControlMessage::ToolApproval {
                request_id,
                allow,
                allow_in_run,
            },
            AgentRunAnswer::UserMessage { text } => ControlMessage::UserMessage { text },
        };
        handle
            .control_tx
            .send(msg)
            .map_err(|_| "Agent run has already finished.".to_owned())?;
        let summary = handle
            .summary
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        Ok(summary)
    }

    /// Stops an active agent run and cleanly terminates its entire process tree.
    pub async fn stop_run(&self, run_id: &str) -> Result<AgentRunSummary, String> {
        let (tx, mut done_rx, summary_arc) = {
            let active = self.active.lock().unwrap_or_else(|e| e.into_inner());
            let Some(handle) = active.get(run_id) else {
                drop(active);
                let log = self.get_run_log(run_id)?;
                return Ok(log.run);
            };
            (
                handle.control_tx.clone(),
                handle.done_rx.clone(),
                handle.summary.clone(),
            )
        };

        let _ = tx.send(ControlMessage::Stop {
            reason: "Stopped by user.".into(),
        });
        let _ = tokio::time::timeout(Duration::from_secs(8), async {
            while !*done_rx.borrow() {
                if done_rx.changed().await.is_err() {
                    break;
                }
            }
        })
        .await;

        let summary = summary_arc
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        Ok(summary)
    }

    /// Waits for a run to finish up to `timeout` (useful in tests and orderly shutdown).
    pub async fn wait_for_run(
        &self,
        run_id: &str,
        timeout: Duration,
    ) -> Result<AgentRunSummary, String> {
        let done_rx = {
            let active = self.active.lock().unwrap_or_else(|e| e.into_inner());
            active.get(run_id).map(|h| h.done_rx.clone())
        };
        if let Some(mut rx) = done_rx {
            let _ = tokio::time::timeout(timeout, async {
                while !*rx.borrow() {
                    if rx.changed().await.is_err() {
                        break;
                    }
                }
            })
            .await;
        }
        Ok(self.get_run_log(run_id)?.run)
    }

    /// Terminates all active agent runs cleanly on application exit.
    pub async fn stop_all(&self) {
        let run_ids: Vec<String> = self.live_ids().into_iter().collect();
        for run_id in run_ids {
            let _ = self.stop_run(&run_id).await;
        }
    }
}

struct RunTaskContext {
    run_id: String,
    req: StartAgentRunRequest,
    limits: RunLimits,
    workspace_root: PathBuf,
    driver: Box<dyn AgentDriver>,
    child: tokio::process::Child,
    tree: ProcessTree,
    control_rx: mpsc::UnboundedReceiver<ControlMessage>,
    summary: Arc<Mutex<AgentRunSummary>>,
    store: RunStore,
    sink: EventSink,
}

async fn run_driver_loop(mut ctx: RunTaskContext) {
    let mut seq: u32 = 0;
    let started = Instant::now();
    let mut stdin = ctx.child.stdin.take();
    let stdout = ctx.child.stdout.take();
    let stderr = ctx.child.stderr.take();

    // Drain stderr concurrently so full pipes never deadlock the agent.
    let stderr_tail = Arc::new(Mutex::new(Vec::<u8>::new()));
    let stderr_buf = stderr_tail.clone();
    let stderr_task = tokio::spawn(async move {
        if let Some(mut err_pipe) = stderr {
            let mut chunk = [0u8; 4096];
            while let Ok(read) = err_pipe.read(&mut chunk).await {
                if read == 0 {
                    break;
                }
                let mut guard = stderr_buf.lock().unwrap_or_else(|e| e.into_inner());
                guard.extend_from_slice(&chunk[..read]);
                if guard.len() > MAX_STDERR_BYTES {
                    let excess = guard.len() - MAX_STDERR_BYTES;
                    guard.drain(..excess);
                }
            }
        }
    });

    // Helper to record, persist, and emit each normalized event.
    let emit = |seq: &mut u32,
                event: AgentRunEvent,
                store: &RunStore,
                project_path: &str,
                run_id: &str,
                sink: &EventSink| {
        *seq += 1;
        let envelope = sanitize_envelope(&AgentRunEnvelope {
            run_id: run_id.to_owned(),
            seq: *seq,
            event,
        });
        let _ = store.append_event(project_path, &envelope);
        (sink)(envelope);
    };

    // Send initial handshake + first prompt over stdin.
    let init_lines = ctx
        .driver
        .init_messages(&ctx.run_id, &ctx.workspace_root, &ctx.req);
    if !write_lines(&mut stdin, &init_lines).await {
        emit(
            &mut seq,
            AgentRunEvent::Failed {
                message: "Could not send initial message to agent.".into(),
                exit_code: None,
                ts_ms: now_ms(),
            },
            &ctx.store,
            &ctx.req.project_path,
            &ctx.run_id,
            &ctx.sink,
        );
        finalize_summary(
            &ctx.summary,
            &ctx.store,
            AgentRunStatus::Failed,
            Some("Could not send initial message to agent.".into()),
        );
        ctx.tree.stop(&mut ctx.child).await;
        finish_stderr(stderr_task).await;
        return;
    }

    let mut lines = stdout.map(|out| BufReader::new(out).lines());
    let mut pending_questions: HashSet<String> = HashSet::new();
    let mut pending_tools: HashMap<String, PendingTool> = HashMap::new();
    let mut allowed_in_run: HashSet<String> = HashSet::new();
    let mut bad_lines: u32 = 0;
    let mut terminal_emitted = false;
    let mut stop_requested: Option<String> = None;

    let deadline = tokio::time::sleep(Duration::from_secs(u64::from(ctx.limits.max_duration_secs)));
    tokio::pin!(deadline);
    let mut agent_ended = false;
    let output_deadline = tokio::time::sleep(PIPE_GRACE);
    tokio::pin!(output_deadline);

    loop {
        tokio::select! {
            _ = ctx.child.wait(), if !agent_ended => {
                agent_ended = true;
                output_deadline
                    .as_mut()
                    .reset(tokio::time::Instant::now() + PIPE_GRACE);
            }
            _ = &mut output_deadline, if agent_ended => {
                break;
            }
            _ = &mut deadline => {
                let reason = format!(
                    "Time limit reached ({} seconds).",
                    ctx.limits.max_duration_secs
                );
                emit(
                    &mut seq,
                    AgentRunEvent::Warning {
                        message: reason.clone(),
                        ts_ms: now_ms(),
                    },
                    &ctx.store,
                    &ctx.req.project_path,
                    &ctx.run_id,
                    &ctx.sink,
                );
                stop_requested = Some(reason);
                break;
            }
            control = ctx.control_rx.recv() => {
                let Some(control) = control else {
                    continue;
                };
                match control {
                    ControlMessage::Stop { reason } => {
                        stop_requested = Some(reason);
                        break;
                    }
                    ControlMessage::UserMessage { text } => {
                        let out = ctx.driver.user_message(&text);
                        let user_msg_id = format!("user-{}", seq + 1);
                        emit(
                            &mut seq,
                            AgentRunEvent::Message {
                                id: user_msg_id,
                                role: "user".into(),
                                text,
                                streaming: false,
                                ts_ms: now_ms(),
                            },
                            &ctx.store,
                            &ctx.req.project_path,
                            &ctx.run_id,
                            &ctx.sink,
                        );
                        let _ = write_lines(&mut stdin, &out).await;
                    }
                    ControlMessage::QuestionAnswer { request_id, answer } => {
                        pending_questions.remove(&request_id);
                        let out = ctx.driver.answer_question(&request_id, &answer);
                        emit(
                            &mut seq,
                            AgentRunEvent::Question {
                                request_id: request_id.clone(),
                                question_id: request_id,
                                prompt: String::new(),
                                why: None,
                                options: Vec::new(),
                                recommended: None,
                                answered: Some(answer),
                                ts_ms: now_ms(),
                            },
                            &ctx.store,
                            &ctx.req.project_path,
                            &ctx.run_id,
                            &ctx.sink,
                        );
                        update_pending_state(&ctx.summary, &ctx.store, pending_questions.len() + pending_tools.len());
                        let _ = write_lines(&mut stdin, &out).await;
                    }
                    ControlMessage::ToolApproval { request_id, allow, allow_in_run } => {
                        let pending = pending_tools.remove(&request_id);
                        let (tool_name, action, grant_key) = match pending {
                            Some(item) => (item.tool_name, item.action, item.grant_key),
                            None => (
                                "tool".to_owned(),
                                ToolAction::Other {
                                    name: "tool".into(),
                                    detail: request_id.clone(),
                                },
                                None,
                            ),
                        };
                        if allow && allow_in_run {
                            if let Some(key) = grant_key {
                                allowed_in_run.insert(key);
                            }
                        }
                        let reason = if allow {
                            if allow_in_run {
                                "Approved by user for this run.".to_owned()
                            } else {
                                "Approved once by user.".to_owned()
                            }
                        } else {
                            "Denied by user.".to_owned()
                        };
                        let out = ctx.driver.answer_tool(&request_id, allow, &reason);
                        emit(
                            &mut seq,
                            AgentRunEvent::ToolRequest {
                                request_id,
                                tool_name,
                                action,
                                decision: if allow { PolicyDecision::Allow } else { PolicyDecision::Deny },
                                reason,
                                resolved: Some(allow),
                                ts_ms: now_ms(),
                            },
                            &ctx.store,
                            &ctx.req.project_path,
                            &ctx.run_id,
                            &ctx.sink,
                        );
                        update_pending_state(&ctx.summary, &ctx.store, pending_questions.len() + pending_tools.len());
                        let _ = write_lines(&mut stdin, &out).await;
                    }
                }
            }
            next_line = async {
                match lines.as_mut() {
                    Some(reader) => reader.next_line().await,
                    None => Ok(None),
                }
            } => {
                match next_line {
                    Ok(Some(raw)) => {
                        let trimmed = raw.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        match ctx.driver.parse_line(trimmed) {
                            Err(err) => {
                                bad_lines += 1;
                                emit(
                                    &mut seq,
                                    AgentRunEvent::Warning {
                                        message: format!("Skipped malformed agent output: {err}"),
                                        ts_ms: now_ms(),
                                    },
                                    &ctx.store,
                                    &ctx.req.project_path,
                                    &ctx.run_id,
                                    &ctx.sink,
                                );
                                if bad_lines >= MAX_CONSECUTIVE_BAD_LINES {
                                    stop_requested = Some("Stopped after 20 malformed output lines in a row.".into());
                                    break;
                                }
                            }
                            Ok(signal) => {
                                bad_lines = 0;
                                match signal {
                                    DriverSignal::Ignore => {}
                                    DriverSignal::Started { session_id, model } => {
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Started {
                                                run_id: ctx.run_id.clone(),
                                                session_id,
                                                driver: ctx.req.driver,
                                                mode: ctx.req.mode,
                                                permission_mode: ctx.req.permission_mode,
                                                model,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                    }
                                    DriverSignal::Message { id, text, streaming } => {
                                        let split = split_agent_reply(&text);
                                        if !split.visible_text.is_empty() {
                                            {
                                                let mut guard = ctx.summary.lock().unwrap_or_else(|e| e.into_inner());
                                                guard.last_message = Some(sanitize_text(&split.visible_text));
                                            }
                                            emit(
                                                &mut seq,
                                                AgentRunEvent::Message {
                                                    id,
                                                    role: "assistant".into(),
                                                    text: split.visible_text,
                                                    streaming,
                                                    ts_ms: now_ms(),
                                                },
                                                &ctx.store,
                                                &ctx.req.project_path,
                                                &ctx.run_id,
                                                &ctx.sink,
                                            );
                                        }
                                        for warning in split.warnings {
                                            emit(
                                                &mut seq,
                                                AgentRunEvent::Warning {
                                                    message: warning,
                                                    ts_ms: now_ms(),
                                                },
                                                &ctx.store,
                                                &ctx.req.project_path,
                                                &ctx.run_id,
                                                &ctx.sink,
                                            );
                                        }
                                        for item in split.notes_items {
                                            match item.kind.as_str() {
                                                "question" => {
                                                    emit(
                                                        &mut seq,
                                                        AgentRunEvent::Question {
                                                            request_id: format!("note-q-{}", item.id),
                                                            question_id: item.id,
                                                            prompt: item.title,
                                                            why: item.why,
                                                            options: item.options,
                                                            recommended: item.recommended,
                                                            answered: None,
                                                            ts_ms: now_ms(),
                                                        },
                                                        &ctx.store,
                                                        &ctx.req.project_path,
                                                        &ctx.run_id,
                                                        &ctx.sink,
                                                    );
                                                }
                                                "decision" => {
                                                    emit(
                                                        &mut seq,
                                                        AgentRunEvent::Decision {
                                                            id: item.id,
                                                            title: item.title,
                                                            why: item.why,
                                                            confirmed_by_user: false,
                                                            ts_ms: now_ms(),
                                                        },
                                                        &ctx.store,
                                                        &ctx.req.project_path,
                                                        &ctx.run_id,
                                                        &ctx.sink,
                                                    );
                                                }
                                                _ => {
                                                    emit(
                                                        &mut seq,
                                                        AgentRunEvent::Note {
                                                            id: item.id,
                                                            title: item.title,
                                                            body: item.why,
                                                            status: item.status,
                                                            source: "agent".into(),
                                                            ts_ms: now_ms(),
                                                        },
                                                        &ctx.store,
                                                        &ctx.req.project_path,
                                                        &ctx.run_id,
                                                        &ctx.sink,
                                                    );
                                                }
                                            }
                                        }
                                        if let Some(draft) = split.draft {
                                            let draft_id = format!("draft-{}", seq + 1);
                                            emit(
                                                &mut seq,
                                                AgentRunEvent::Draft {
                                                    id: draft_id,
                                                    summary: draft.summary,
                                                    files: draft.files,
                                                    ts_ms: now_ms(),
                                                },
                                                &ctx.store,
                                                &ctx.req.project_path,
                                                &ctx.run_id,
                                                &ctx.sink,
                                            );
                                        }
                                    }
                                    DriverSignal::Note { id, title, body, status } => {
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Note {
                                                id,
                                                title,
                                                body,
                                                status,
                                                source: "agent".into(),
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                    }
                                    DriverSignal::Decision { id, title, why } => {
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Decision {
                                                id,
                                                title,
                                                why,
                                                confirmed_by_user: false,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                    }
                                    DriverSignal::Question { request_id, question_id, prompt, why, options, recommended } => {
                                        pending_questions.insert(request_id.clone());
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Question {
                                                request_id,
                                                question_id,
                                                prompt,
                                                why,
                                                options,
                                                recommended,
                                                answered: None,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                        update_pending_state(&ctx.summary, &ctx.store, pending_questions.len() + pending_tools.len());
                                    }
                                    DriverSignal::Draft { id, summary, files } => {
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Draft {
                                                id,
                                                summary,
                                                files,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                    }
                                    DriverSignal::ToolRequest { request_id, tool_name, action } => {
                                        let eval = decide_tool_action(
                                            &action,
                                            ctx.req.permission_mode,
                                            &ctx.workspace_root,
                                            &allowed_in_run,
                                        );
                                        match eval.decision {
                                            PolicyDecision::Allow => {
                                                let out = ctx.driver.answer_tool(&request_id, true, &eval.reason);
                                                emit(
                                                    &mut seq,
                                                    AgentRunEvent::ToolRequest {
                                                        request_id,
                                                        tool_name,
                                                        action,
                                                        decision: PolicyDecision::Allow,
                                                        reason: eval.reason,
                                                        resolved: Some(true),
                                                        ts_ms: now_ms(),
                                                    },
                                                    &ctx.store,
                                                    &ctx.req.project_path,
                                                    &ctx.run_id,
                                                    &ctx.sink,
                                                );
                                                let _ = write_lines(&mut stdin, &out).await;
                                            }
                                            PolicyDecision::Deny => {
                                                let out = ctx.driver.answer_tool(&request_id, false, &eval.reason);
                                                emit(
                                                    &mut seq,
                                                    AgentRunEvent::ToolRequest {
                                                        request_id,
                                                        tool_name,
                                                        action,
                                                        decision: PolicyDecision::Deny,
                                                        reason: eval.reason,
                                                        resolved: Some(false),
                                                        ts_ms: now_ms(),
                                                    },
                                                    &ctx.store,
                                                    &ctx.req.project_path,
                                                    &ctx.run_id,
                                                    &ctx.sink,
                                                );
                                                let _ = write_lines(&mut stdin, &out).await;
                                            }
                                            PolicyDecision::Ask => {
                                                pending_tools.insert(
                                                    request_id.clone(),
                                                    PendingTool {
                                                        tool_name: tool_name.clone(),
                                                        action: action.clone(),
                                                        grant_key: eval.grant_key,
                                                    },
                                                );
                                                emit(
                                                    &mut seq,
                                                    AgentRunEvent::ToolRequest {
                                                        request_id,
                                                        tool_name,
                                                        action,
                                                        decision: PolicyDecision::Ask,
                                                        reason: eval.reason,
                                                        resolved: None,
                                                        ts_ms: now_ms(),
                                                    },
                                                    &ctx.store,
                                                    &ctx.req.project_path,
                                                    &ctx.run_id,
                                                    &ctx.sink,
                                                );
                                                update_pending_state(&ctx.summary, &ctx.store, pending_questions.len() + pending_tools.len());
                                            }
                                        }
                                    }
                                    DriverSignal::Usage { turns, input_tokens, output_tokens, cost_usd_estimate } => {
                                        let duration_secs = u32::try_from(started.elapsed().as_secs()).unwrap_or(u32::MAX);
                                        {
                                            let mut guard = ctx.summary.lock().unwrap_or_else(|e| e.into_inner());
                                            guard.turns = turns;
                                            guard.input_tokens = input_tokens;
                                            guard.output_tokens = output_tokens;
                                            guard.cost_usd_estimate = cost_usd_estimate;
                                            let _ = ctx.store.save_summary(&guard);
                                        }
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Usage {
                                                turns,
                                                input_tokens,
                                                output_tokens,
                                                cost_usd_estimate,
                                                duration_secs,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                        if cost_usd_estimate >= ctx.limits.max_cost_usd_estimate {
                                            let reason = format!(
                                                "Budget limit reached (${cost_usd_estimate:.2} of ${:.2}).",
                                                ctx.limits.max_cost_usd_estimate
                                            );
                                            emit(
                                                &mut seq,
                                                AgentRunEvent::Warning {
                                                    message: reason.clone(),
                                                    ts_ms: now_ms(),
                                                },
                                                &ctx.store,
                                                &ctx.req.project_path,
                                                &ctx.run_id,
                                                &ctx.sink,
                                            );
                                            stop_requested = Some(reason);
                                            break;
                                        }
                                        if turns >= ctx.limits.max_turns {
                                            let reason = format!(
                                                "Turn limit reached ({turns} of {}).",
                                                ctx.limits.max_turns
                                            );
                                            emit(
                                                &mut seq,
                                                AgentRunEvent::Warning {
                                                    message: reason.clone(),
                                                    ts_ms: now_ms(),
                                                },
                                                &ctx.store,
                                                &ctx.req.project_path,
                                                &ctx.run_id,
                                                &ctx.sink,
                                            );
                                            stop_requested = Some(reason);
                                            break;
                                        }
                                    }
                                    DriverSignal::Warning { message } => {
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Warning {
                                                message,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                    }
                                    DriverSignal::Completed { summary } => {
                                        terminal_emitted = true;
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Completed {
                                                summary: summary.clone(),
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                        finalize_summary(&ctx.summary, &ctx.store, AgentRunStatus::Completed, Some(summary));
                                        break;
                                    }
                                    DriverSignal::Stopped { reason } => {
                                        terminal_emitted = true;
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Stopped {
                                                reason: reason.clone(),
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                        finalize_summary(&ctx.summary, &ctx.store, AgentRunStatus::Stopped, Some(reason));
                                        break;
                                    }
                                    DriverSignal::Failed { message } => {
                                        terminal_emitted = true;
                                        emit(
                                            &mut seq,
                                            AgentRunEvent::Failed {
                                                message: message.clone(),
                                                exit_code: None,
                                                ts_ms: now_ms(),
                                            },
                                            &ctx.store,
                                            &ctx.req.project_path,
                                            &ctx.run_id,
                                            &ctx.sink,
                                        );
                                        finalize_summary(&ctx.summary, &ctx.store, AgentRunStatus::Failed, Some(message));
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    Ok(None) | Err(_) => {
                        break;
                    }
                }
            }
        }
    }

    if let Some(reason) = stop_requested {
        let interrupt_lines = ctx.driver.interrupt_messages();
        let _ = write_lines(&mut stdin, &interrupt_lines).await;
        drop(stdin);
        // Always terminate the full process group so spawned tool descendants never survive.
        ctx.tree.stop(&mut ctx.child).await;
        if !terminal_emitted {
            emit(
                &mut seq,
                AgentRunEvent::Stopped {
                    reason: reason.clone(),
                    ts_ms: now_ms(),
                },
                &ctx.store,
                &ctx.req.project_path,
                &ctx.run_id,
                &ctx.sink,
            );
            finalize_summary(
                &ctx.summary,
                &ctx.store,
                AgentRunStatus::Stopped,
                Some(reason),
            );
        }
        finish_stderr(stderr_task).await;
        return;
    }

    drop(stdin);
    let status = tokio::time::timeout(Duration::from_secs(2), ctx.child.wait()).await;
    let exit_code = match status {
        Ok(Ok(exit)) => {
            ctx.tree.finished();
            exit.code()
        }
        _ => {
            ctx.tree.stop(&mut ctx.child).await;
            None
        }
    };
    finish_stderr(stderr_task).await;

    if !terminal_emitted {
        let stderr_text = {
            let bytes = stderr_tail.lock().unwrap_or_else(|e| e.into_inner());
            sanitize_text(String::from_utf8_lossy(&bytes).trim())
        };
        if exit_code == Some(0) {
            let summary = "Agent run completed.".to_owned();
            emit(
                &mut seq,
                AgentRunEvent::Completed {
                    summary: summary.clone(),
                    ts_ms: now_ms(),
                },
                &ctx.store,
                &ctx.req.project_path,
                &ctx.run_id,
                &ctx.sink,
            );
            finalize_summary(
                &ctx.summary,
                &ctx.store,
                AgentRunStatus::Completed,
                Some(summary),
            );
        } else {
            let message = if !stderr_text.is_empty() {
                format!("Agent exited unexpectedly: {stderr_text}")
            } else if let Some(code) = exit_code {
                format!("Agent exited unexpectedly with code {code}.")
            } else {
                "Agent exited unexpectedly.".into()
            };
            emit(
                &mut seq,
                AgentRunEvent::Failed {
                    message: message.clone(),
                    exit_code,
                    ts_ms: now_ms(),
                },
                &ctx.store,
                &ctx.req.project_path,
                &ctx.run_id,
                &ctx.sink,
            );
            finalize_summary(
                &ctx.summary,
                &ctx.store,
                AgentRunStatus::Failed,
                Some(message),
            );
        }
    }
}

async fn finish_stderr(mut task: tokio::task::JoinHandle<()>) {
    if tokio::time::timeout(PIPE_GRACE, &mut task).await.is_err() {
        task.abort();
    }
}

async fn write_lines(stdin: &mut Option<tokio::process::ChildStdin>, lines: &[String]) -> bool {
    let Some(pipe) = stdin.as_mut() else {
        return false;
    };
    for line in lines {
        if pipe.write_all(line.as_bytes()).await.is_err() {
            return false;
        }
        if pipe.write_all(b"\n").await.is_err() {
            return false;
        }
    }
    pipe.flush().await.is_ok()
}

fn update_pending_state(
    summary: &Arc<Mutex<AgentRunSummary>>,
    store: &RunStore,
    pending_count: usize,
) {
    let mut guard = summary.lock().unwrap_or_else(|e| e.into_inner());
    guard.pending_requests = u32::try_from(pending_count).unwrap_or(u32::MAX);
    if guard.status.is_active() {
        guard.status = if pending_count > 0 {
            AgentRunStatus::WaitingForInput
        } else {
            AgentRunStatus::Running
        };
    }
    let _ = store.save_summary(&guard);
}

fn finalize_summary(
    summary: &Arc<Mutex<AgentRunSummary>>,
    store: &RunStore,
    status: AgentRunStatus,
    stop_reason: Option<String>,
) {
    let mut guard = summary.lock().unwrap_or_else(|e| e.into_inner());
    guard.status = status;
    guard.pending_requests = 0;
    guard.ended_at_ms = Some(now_ms());
    guard.stop_reason = stop_reason;
    let _ = store.save_summary(&guard);
}

fn next_run_id() -> String {
    let seq = RUN_COUNTER.fetch_add(1, Ordering::Relaxed);
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    format!("run-{ms}-{}-{seq}", std::process::id())
}

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

/// Validates that `path` stays inside `root` for helper callers.
pub fn check_workspace_path(path: &str, root: &Path) -> Result<PathBuf, String> {
    policy::resolve_within_workspace(path, root)
}
