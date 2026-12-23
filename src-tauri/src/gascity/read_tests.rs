use super::super::detect::RigFiles;
use super::super::host::LocalTools;
use super::*;

fn fixture(content: &str) -> Value {
    serde_json::from_str(content).unwrap()
}

macro_rules! recorded {
    ($name:literal) => {
        fixture(include_str!(concat!(
            "../../tests/fixtures/gascity/",
            $name
        )))
    };
}

fn demo_city() -> CityFiles {
    let rig = |name: &str, prefix: &str| RigFiles {
        name: name.into(),
        path: Some(format!("/work/{name}")),
        prefix: Some(prefix.into()),
        default_branch: None,
        suspended: false,
        exists: true,
        has_beads: true,
    };
    CityFiles {
        name: "demo-city".into(),
        path: "/work/demo-city".into(),
        registered: true,
        exists: true,
        prefix: Some("dc".into()),
        rigs: vec![rig("alpha", "al"), rig("beta", "bt")],
        problems: Vec::new(),
    }
}

fn with_reader<T>(test: impl FnOnce(Reader<'_>) -> T) -> T {
    let host = Host::Local(LocalTools::default());
    let city = demo_city();
    test(Reader {
        city: &city,
        host: &host,
    })
}

#[test]
fn live_sessions_outrank_an_outdated_agent_list() {
    with_reader(|reader| {
        // Recorded one minute after a start: /agents still said "stopped" for all.
        let agents = recorded!("api/agents.json");
        assert!(list(&agents, "items").iter().all(|a| !flag(a, "running")));
        let beads = recorded!("api/beads-in-progress.json");
        let titles = list(&beads, "items")
            .iter()
            .filter_map(|bead| reader.bead_from(bead))
            .map(|bead| (bead.id.clone(), bead))
            .collect();
        let sessions = recorded!("api/sessions.json");
        let sessions = reader.sessions(list(&sessions, "items"), &[], &titles);
        let status = recorded!("api/status.json");
        let (rows, others) = reader.agents(
            status_agents(&status),
            list(&agents, "items"),
            sessions,
            CityState::Running,
        );
        let state = |name: &str| rows.iter().find(|a| a.name == name).unwrap().state;
        assert_eq!(state("alpha/worker-1"), AgentState::Working);
        assert_eq!(state("alpha/worker-2"), AgentState::Idle);
        assert_eq!(state("beta/core.control-dispatcher"), AgentState::Stopped);
        assert!(others.is_empty(), "{others:?}");

        let worker = rows.iter().find(|a| a.name == "alpha/worker-1").unwrap();
        let bead = worker
            .session
            .as_ref()
            .unwrap()
            .active_bead
            .as_ref()
            .unwrap();
        assert_eq!(bead.id, "al-di9");
        assert_eq!(bead.title.as_deref(), Some("Refactor session store"));
        assert_eq!(bead.project_path.as_deref(), Some("/work/alpha"));
        assert_eq!(worker.rig.as_deref(), Some("alpha"));
        assert!(!worker.housekeeping);
        assert!(
            rows.iter()
                .find(|a| a.name == "bd.dog-1")
                .unwrap()
                .housekeeping
        );
    });
}

#[test]
fn rig_counts_come_from_the_city_status() {
    // /rigs timed out in this recording and claimed that nothing runs.
    let rigs = recorded!("api/rigs.json");
    assert_eq!(rigs["items"][0]["running_count"], 0);
    let counts = agents_by_rig(&recorded!("api/status.json"));
    assert_eq!(counts["alpha"], (3, 3));
    assert_eq!(counts["beta"], (0, 1));
    // The complete /rigs answer agrees.
    let complete = recorded!("api/rigs-complete.json");
    assert_eq!(complete["items"][0]["running_count"], 3);
}

#[test]
fn agents_the_status_leaves_out_are_added_from_the_setup() {
    // Neither `gc status` nor /status lists an agent that runs only on demand
    // and has no session, even when it is suspended.
    let sessions = recorded!("api/sessions.json");
    let names = |status: &Value, configured: &Value, sessions: &[Value]| {
        unlisted_agents(
            status_agents(status),
            configured_agents(list(configured, "agents")),
            sessions,
        )
        .iter()
        .map(|agent| {
            (
                text(agent, "qualified_name").unwrap(),
                flag(agent, "suspended"),
            )
        })
        .collect::<Vec<_>>()
    };
    // The session "sky" is a helper, so helper is not missing here.
    assert_eq!(
        names(
            &recorded!("api/status.json"),
            &recorded!("api/config.json"),
            list(&sessions, "items")
        ),
        [("beta/reviewer".to_owned(), true)]
    );
    assert_eq!(
        names(
            &recorded!("cli/status.json"),
            &recorded!("cli/agent-list.json"),
            list(&recorded!("cli/session-list.json"), "sessions")
        ),
        [
            ("beta/reviewer".to_owned(), true),
            ("helper".to_owned(), false),
            ("mayor".to_owned(), false)
        ]
    );
}

#[test]
fn a_stopped_city_shows_configured_agents_without_provider_entries() {
    with_reader(|reader| {
        let agents = recorded!("cli/agent-list.json");
        let configured = configured_agents(list(&agents, "agents"));
        let (rows, _) = reader.agents(
            &configured,
            list(&agents, "agents"),
            Vec::new(),
            CityState::Stopped,
        );
        let names: Vec<_> = rows.iter().map(|agent| agent.name.as_str()).collect();
        assert!(names.contains(&"alpha/worker") && names.contains(&"mayor"));
        assert!(
            !names.iter().any(|name| name.ends_with("fakeai")),
            "{names:?}"
        );
        let worker = rows.iter().find(|a| a.name == "alpha/worker").unwrap();
        assert_eq!(worker.state, AgentState::Stopped);
        assert_eq!(worker.scale.as_deref(), Some("scaled (min=0, max=2)"));
        let reviewer = rows.iter().find(|a| a.name == "beta/reviewer").unwrap();
        assert_eq!(reviewer.state, AgentState::Suspended);
    });
}

#[test]
fn cli_sessions_drop_the_never_active_date() {
    with_reader(|reader| {
        let sessions = recorded!("cli/session-list.json");
        let sessions = reader.sessions(list(&sessions, "sessions"), &[], &HashMap::new());
        assert_eq!(sessions.len(), 7);
        assert!(sessions.iter().all(|s| s.last_active.is_none() && !s.live));
        let pending = [serde_json::json!({"session_id":"dc-wisp-4fw","kind":"tool-approval"})];
        let raw = recorded!("api/sessions.json");
        let sessions = reader.sessions(list(&raw, "items"), &pending, &HashMap::new());
        let mayor = sessions.iter().find(|s| s.id == "dc-wisp-4fw").unwrap();
        assert_eq!(mayor.waiting_for.as_deref(), Some("tool-approval"));
    });
}

#[test]
fn claims_separate_running_agents_from_people() {
    with_reader(|reader| {
        let sessions = recorded!("api/sessions.json");
        let sessions = reader.sessions(list(&sessions, "items"), &[], &HashMap::new());
        let beads = recorded!("api/beads-in-progress.json");
        let status = recorded!("api/status.json");
        let mut beads = list(&beads, "items").to_vec();
        beads.push(
            serde_json::json!({"id":"al-1","title":"Dead","status":"in_progress",
            "assignee":"worker-old","metadata":{"gc.session_name":"worker-old"}}),
        );
        let working = reader.working(&beads, Some(&sessions), status_agents(&status));
        let by_id = |id: &str| working.iter().find(|item| item.bead.id == id).unwrap();
        assert_eq!(by_id("al-di9").live, Some(true));
        assert_eq!(
            by_id("al-di9").agent_name.as_deref(),
            Some("alpha/worker-1")
        );
        // Not an agent of this city, so it may be a person.
        assert_eq!(by_id("al-j91").agent_name, None);
        assert_eq!(by_id("al-1").live, Some(false));
        assert_eq!(by_id("al-1").agent_name.as_deref(), Some("worker-old"));
    });
}

#[test]
fn convoy_progress_is_unknown_until_every_member_is_known() {
    with_reader(|reader| {
        let convoys = recorded!("api/convoys.json");
        let convoys = list(&convoys, "items");
        let mut statuses: HashMap<String, String> = [("al-di9", "open"), ("al-ss7", "open")]
            .map(|(id, status)| (id.into(), status.into()))
            .into();
        let sprint = |statuses: &HashMap<String, String>| {
            let rows = reader.convoys(convoys, Some(statuses));
            let row = rows.iter().find(|c| c.bead.id == "al-adz").unwrap();
            (row.closed, row.total)
        };
        assert_eq!(sprint(&statuses), (None, 3));
        statuses.insert("al-2rg".into(), "closed".into());
        assert_eq!(sprint(&statuses), (Some(1), 3));

        let cli = recorded!("cli/convoy-list.json");
        let rows = reader.convoys(list(&cli, "convoys"), None);
        assert_eq!((rows[0].closed, rows[0].total), (Some(0), 3));
        for detail in [
            recorded!("api/convoy.json"),
            recorded!("cli/convoy-status.json"),
        ] {
            let members = reader.members(&detail);
            assert_eq!(members.len(), 3);
            assert_eq!(members[0].bead.issue_type.as_deref(), Some("task"));
        }
    });
}

#[test]
fn orders_put_the_users_own_first_and_merge_results() {
    let own: HashSet<String> = ["fails", "hello", "nightly"].map(str::to_owned).into();
    let checks = recorded!("api/orders-check.json");
    let api = recorded!("api/orders.json");
    let rows = orders(list(&api, "orders"), list(&checks, "checks"), &own);
    assert_eq!(rows.len(), 25);
    let names: Vec<_> = rows[..3].iter().map(|order| order.name.as_str()).collect();
    assert_eq!(names, ["fails", "hello", "nightly"]);
    assert!(rows[3..].iter().all(|order| order.from_pack));
    assert_eq!(rows[1].when.as_deref(), Some("1m"));
    assert_eq!(rows[1].last_outcome.as_deref(), Some("success"));
    assert_eq!(rows[2].formula.as_deref(), Some("tiny"));
    assert_eq!(rows[2].when.as_deref(), Some("0 3 * * *"));

    let cli = recorded!("cli/order-list.json");
    let rows = orders(list(&cli, "orders"), &[], &own);
    assert_eq!((rows.len(), rows[0].due), (25, None));
}

#[test]
fn mail_marks_what_is_for_the_user() {
    with_reader(|reader| {
        let api = recorded!("api/mail.json");
        let mail = reader.mail(list(&api, "items"));
        assert_eq!(mail.len(), 3);
        assert_eq!(mail.iter().filter(|message| message.for_you).count(), 2);
        assert_eq!(mail[0].subject, "Second", "newest first");
        let cli = recorded!("cli/mail-inbox.json");
        assert!(reader
            .mail(list(&cli, "messages"))
            .iter()
            .all(|m| m.for_you));
    });
}

#[test]
fn activity_hides_housekeeping_but_never_failures() {
    with_reader(|reader| {
        let api = recorded!("api/events.json");
        let log: Vec<Value> = include_str!("../../tests/fixtures/gascity/files/events.jsonl")
            .lines()
            .map(fixture)
            .collect();
        for events in [list(&api, "items"), log.as_slice()] {
            let (rows, hidden) = reader.events(events, false);
            assert_eq!(rows.len() + hidden as usize, events.len());
            assert!(hidden > 0);
            let kinds: HashSet<_> = rows.iter().map(|row| row.kind.as_str()).collect();
            for shown in ["order.failed", "session.stopped", "session.woke"] {
                assert!(kinds.contains(shown), "{shown} missing from {kinds:?}");
            }
            for noise in ["order.fired", "bead.updated", "worker.operation"] {
                assert!(!kinds.contains(noise), "{noise} shown");
            }
            assert!(
                rows.iter()
                    .find(|r| r.kind == "order.failed")
                    .unwrap()
                    .failure
            );
            let (all, hidden) = reader.events(events, true);
            assert_eq!((all.len(), hidden), (events.len(), 0));
        }
        let (rows, _) = reader.events(&log, false);
        let mail = rows.iter().find(|row| row.kind == "mail.sent").unwrap();
        assert_eq!(mail.detail.as_deref(), Some("To mayor: Status please"));
        let sequence: Vec<u32> = rows.iter().map(|row| row.key.parse().unwrap()).collect();
        assert!(sequence.is_sorted_by(|a, b| a > b), "newest first");
    });
}

#[test]
fn runs_and_usage_are_read_from_recorded_answers() {
    with_reader(|reader| {
        let runs = recorded!("api/runs.json");
        let runs = reader.runs(list(&runs, "runs"));
        assert_eq!(runs.len(), 2);
        assert_eq!(runs[0].bead.rig.as_deref(), Some("alpha"));
    });
    let usage = usage_window(&recorded!("api/usage.json"), "today").unwrap();
    assert!(usage.compute_seconds > 0.0);
    assert_eq!(usage.model_calls, 0);
}

#[test]
fn counts_are_read_from_both_status_shapes() {
    let api = agent_counts(&recorded!("api/status.json")).unwrap();
    assert_eq!((api.running, api.total), (7, 9));
    let cli = agent_counts(&recorded!("cli/status.json")).unwrap();
    assert_eq!((cli.running, cli.total), (0, 7));
}

#[test]
fn missing_null_and_odd_fields_are_tolerated() {
    with_reader(|reader| {
        let odd = [
            serde_json::json!({}),
            Value::Null,
            serde_json::json!("text"),
            serde_json::json!({"id":"dc-1","state":null,"rig":7,"last_active":false}),
        ];
        assert_eq!(reader.sessions(&odd, &odd, &HashMap::new()).len(), 1);
        assert_eq!(reader.mail(&odd).len(), 1);
        assert_eq!(reader.convoys(&odd, None).len(), 1);
        assert_eq!(reader.runs(&odd).len(), 0);
        assert_eq!(reader.events(&odd, true).0.len(), 0);
        assert!(orders(&odd, &odd, &HashSet::new()).is_empty());
        assert!(agent_counts(&Value::Null).is_none());
        let long = serde_json::json!({ "body": "é".repeat(MAX_TEXT + 5) });
        assert_eq!(text(&long, "body").unwrap().chars().count(), MAX_TEXT + 1);
    });
}
