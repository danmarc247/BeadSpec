use super::super::detect::CityFiles;
use super::super::host::{Host, LocalTools};
use super::*;
use serde_json::json;

macro_rules! items {
    ($name:literal) => {
        items(include_str!(concat!(
            "../../tests/fixtures/gascity/api/",
            $name
        )))
    };
}

fn items(answer: &str) -> Vec<Value> {
    let answer: Value = serde_json::from_str(answer).unwrap();
    list(&answer, "items").to_vec()
}

#[derive(Default)]
struct Case {
    open: Vec<Value>,
    in_progress: Vec<Value>,
    sessions: Vec<Value>,
    pending: Vec<Value>,
    no_claim: Vec<Value>,
    unfinished: Vec<Value>,
    mail: Vec<Value>,
    suspended: bool,
    /// The beads in progress could not be read.
    unreadable: bool,
}

impl Case {
    fn at(&self, now: &str) -> Vec<AttentionItem> {
        let city = CityFiles {
            name: "demo-city".into(),
            path: "/work/demo-city".into(),
            registered: true,
            exists: true,
            prefix: None,
            rigs: Vec::new(),
            problems: Vec::new(),
        };
        let host = Host::Local(LocalTools::default());
        let signals = WorkerSignals {
            open: self.open.clone(),
            no_claim: self.no_claim.clone(),
            unfinished: self.unfinished.clone(),
        };
        let reader = Reader {
            city: &city,
            host: &host,
        };
        let rows = reader.sessions(&self.sessions, &self.pending, &Default::default());
        stuck_workers(
            &WorkerInput {
                reader: &reader,
                signals: &signals,
                in_progress: (!self.unreadable).then_some(&self.in_progress),
                sessions: &self.sessions,
                rows: &rows,
                mail: &self.mail,
                suspended: self.suspended,
            },
            DateTime::parse_from_rfc3339(now).unwrap().to_utc(),
        )
    }
}

fn only(items: Vec<AttentionItem>) -> (AttentionItem, StuckWorker) {
    assert_eq!(items.len(), 1, "{items:?}");
    let item = items.into_iter().next().unwrap();
    let worker = item.worker.clone().unwrap();
    (item, worker)
}

/// One routed task and one worker that is up, as in the first minutes of the real run.
fn idle() -> Case {
    Case {
        open: items!("beads-open.json")[..1].to_vec(),
        sessions: items!("sessions-codex.json"),
        ..Case::default()
    }
}

#[test]
fn a_running_worker_that_never_claims_its_task_is_found_after_a_while() {
    let case = idle();
    assert!(
        case.at("2026-12-23T07:26:00Z").is_empty(),
        "a worker needs a moment to start"
    );
    let (item, worker) = only(case.at("2026-12-23T07:27:00Z"));
    assert_eq!(item.kind, AttentionKind::Worker);
    assert_eq!(item.bead.unwrap().id, "al-t1d");
    assert_eq!(item.at.as_deref(), Some("2026-12-23T07:23:10Z"));
    assert_eq!(item.target.as_deref(), Some("dc-wisp-5dy"));
    assert_eq!(worker.problem, WorkerProblem::Idle);
    assert_eq!(worker.agent, "alpha/codex");
    assert_eq!(worker.is_codex, Some(true));
    assert_eq!(worker.model.as_deref(), Some("gpt-5.5"));
    assert_eq!(worker.sandboxed, Some(true));
    assert!(worker.evidence.is_empty(), "nothing is proven here");
}

#[test]
fn work_that_may_wait_is_not_stuck() {
    let later = "2026-12-23T09:00:00Z";
    let mut others = idle();
    // Blocked by another task, put off, and never given to anybody.
    others.open = items!("beads-open.json")[2..].to_vec();
    assert!(others.at(later).is_empty());

    let mut taken = idle();
    taken.open[0]["assignee"] = json!("somebody");
    assert!(taken.at(later).is_empty());

    let mut busy = idle();
    busy.in_progress = items!("beads-claimed-codex.json");
    assert!(busy.at(later).is_empty(), "it works on another task");
    let mut busy = idle();
    busy.sessions[0]["active_bead"] = json!("al-c7m");
    assert!(busy.at(later).is_empty());

    let mut asleep = idle();
    asleep.sessions[0]["running"] = json!(false);
    assert!(asleep.at(later).is_empty(), "gc starts it when it wants to");

    let mut asking = idle();
    asking.pending = vec![json!({"session_id": "dc-wisp-5dy", "kind": "approval"})];
    assert!(asking.at(later).is_empty(), "the question is listed itself");

    let mut unknown = idle();
    unknown.unreadable = true;
    assert!(unknown.at(later).is_empty(), "it may work on another task");

    let mut paused = idle();
    paused.suspended = true;
    assert!(paused.at(later).is_empty());
}

#[test]
fn one_free_worker_of_a_pool_is_enough_to_expect_a_claim() {
    let mut pool = idle();
    let mut second = pool.sessions[0].clone();
    for (key, value) in [
        ("id", "dc-wisp-6ab"),
        ("session_name", "codex-dc-wisp-6ab"),
        ("alias", ""),
        ("title", "alpha/codex-2"),
    ] {
        second[key] = json!(value);
    }
    pool.sessions[0]["active_bead"] = json!("al-zzz");
    pool.sessions.push(second);
    let (item, _) = only(pool.at("2026-12-23T09:00:00Z"));
    assert_eq!(item.target.as_deref(), Some("dc-wisp-6ab"));
}

#[test]
fn a_worker_that_is_replaced_again_and_again_is_listed_once_per_task() {
    let case = Case {
        open: items!("beads-open.json"),
        sessions: items!("sessions-codex.json"),
        no_claim: items!("events-no-claim.json"),
        ..Case::default()
    };
    // Too early for the other rule, so only the events speak.
    let (item, worker) = only(case.at("2026-12-23T07:24:00Z"));
    assert_eq!(item.bead.unwrap().id, "al-t1d");
    assert_eq!(worker.problem, WorkerProblem::Replaced);
    assert_eq!(worker.stops, 3);
    assert_eq!(worker.evidence, [WorkerEvidence::TaskUnreadable]);

    // Now the other rule fits too, and for one more task of the same agent.
    assert_eq!(case.at("2026-12-23T09:00:00Z").len(), 1);
}

#[test]
fn several_tasks_that_wait_for_one_idle_agent_are_one_entry() {
    let mut case = idle();
    case.open = items!("beads-open.json");
    let (item, worker) = only(case.at("2026-12-23T09:00:00Z"));
    assert_eq!(item.bead.unwrap().id, "al-b9n", "the oldest that can start");
    assert_eq!(worker.waiting, 1);
    assert!(item
        .detail
        .unwrap()
        .ends_with("One more task waits for it."));
}

#[test]
fn one_failed_start_or_a_task_that_was_taken_since_is_nothing() {
    let mut case = Case {
        open: items!("beads-open.json")[..1].to_vec(),
        no_claim: items!("events-no-claim.json")[..1].to_vec(),
        ..Case::default()
    };
    assert!(case.at("2026-12-23T07:33:00Z").is_empty());
    case.no_claim = items!("events-no-claim.json");
    assert_eq!(case.at("2026-12-23T07:33:00Z").len(), 1);
    case.open.clear();
    assert!(case.at("2026-12-23T07:33:00Z").is_empty());
}

#[test]
fn a_worker_that_stops_with_an_unfinished_task_is_found_with_the_reason_it_wrote() {
    let mut case = Case {
        in_progress: items!("beads-claimed-codex.json"),
        sessions: items!("sessions-codex.json"),
        unfinished: items!("events-unfinished.json"),
        mail: items!("mail-repeated.json"),
        ..Case::default()
    };
    let now = "2026-12-23T07:51:00Z";
    let (item, worker) = only(case.at(now));
    assert_eq!(worker.problem, WorkerProblem::Unfinished);
    assert_eq!(worker.stops, 3);
    assert_eq!(worker.evidence, [WorkerEvidence::GitReadOnly]);
    // Not the last change, or the entry would look new after every restart.
    assert_eq!(item.at.as_deref(), Some("2026-12-23T07:40:45Z"));

    // Mail from before this task was claimed is about something else.
    for message in &mut case.mail {
        message["created_at"] = json!("2026-12-23T07:30:00Z");
    }
    assert!(only(case.at(now)).1.evidence.is_empty());
    case.mail = items!("mail-repeated.json");
    for message in &mut case.mail {
        message["from"] = json!("mayor");
    }
    assert!(only(case.at(now)).1.evidence.is_empty());
}

#[test]
fn only_what_gc_says_about_the_worker_is_known() {
    let mut case = idle();
    case.no_claim = items!("events-no-claim.json");
    case.sessions.clear();
    let (item, worker) = only(case.at("2026-12-23T07:33:00Z"));
    assert_eq!((worker.is_codex, worker.sandboxed), (None, None));
    assert_eq!(item.target, None);

    let mut free = idle();
    free.sessions[0]["options"]["permission_mode"] = json!("unrestricted");
    assert_eq!(
        only(free.at("2026-12-23T07:33:00Z")).1.sandboxed,
        Some(false)
    );
    let mut claude = idle();
    claude.sessions[0]["provider"] = json!("claude");
    claude.sessions[0]["display_name"] = json!("Claude Code");
    let (_, worker) = only(claude.at("2026-12-23T07:33:00Z"));
    assert_eq!((worker.is_codex, worker.sandboxed), (Some(false), None));
}
