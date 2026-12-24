use super::*;
#[cfg(unix)]
use crate::test_programs::write_program;
use std::fs;
use std::sync::{Arc, Mutex as SyncMutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Serves recorded answers and remembers what was asked.
struct FakeSupervisor {
    port: u16,
    requests: Arc<SyncMutex<Vec<String>>>,
    /// Path with query, and body, of everything that was not a GET.
    changes: Arc<SyncMutex<Vec<(String, Value)>>>,
    /// Answers like a supervisor after `gc stop`: it no longer knows the city.
    #[cfg_attr(windows, allow(dead_code))]
    city_stopped: Arc<SyncMutex<bool>>,
}

type Routes = Vec<(&'static str, u16, String)>;

impl FakeSupervisor {
    async fn start(routes: Routes) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let requests = Arc::new(SyncMutex::new(Vec::new()));
        let seen = requests.clone();
        let changes = Arc::new(SyncMutex::new(Vec::new()));
        let changed = changes.clone();
        let city_stopped = Arc::new(SyncMutex::new(false));
        let stopped = city_stopped.clone();
        let routes = Arc::new(routes);
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let (routes, seen) = (routes.clone(), seen.clone());
                let changed = changed.clone();
                let stopped = stopped.clone();
                tokio::spawn(async move {
                    let mut buffer = Vec::new();
                    let mut chunk = [0; 1024];
                    while !buffer.windows(4).any(|part| part == b"\r\n\r\n") {
                        match stream.read(&mut chunk).await {
                            Ok(read) if read > 0 => buffer.extend_from_slice(&chunk[..read]),
                            _ => return,
                        }
                    }
                    let head = String::from_utf8_lossy(&buffer).into_owned();
                    let line = head.lines().next().unwrap_or_default();
                    let target = line.split(' ').nth(1).unwrap_or_default();
                    seen.lock().unwrap().push(target.to_owned());
                    if !line.starts_with("GET ") {
                        let header = |name: &str| {
                            let lines = head.lines().map(|line| line.split_once(": "));
                            let mut found = lines
                                .flatten()
                                .filter(|(key, _)| key.eq_ignore_ascii_case(name));
                            found.next().map(|(_, value)| value.to_owned())
                        };
                        assert!(header("x-gc-request").is_some(), "gc refuses this: {line}");
                        let length = header("content-length").map_or(0, |n| n.parse().unwrap());
                        let start = buffer.windows(4).position(|part| part == b"\r\n\r\n");
                        let start = start.unwrap() + 4;
                        while buffer.len() < start + length {
                            let read = stream.read(&mut chunk).await.unwrap();
                            buffer.extend_from_slice(&chunk[..read]);
                        }
                        let body = serde_json::from_slice(&buffer[start..]).unwrap_or_default();
                        changed.lock().unwrap().push((target.to_owned(), body));
                    }
                    let path = target.split('?').next().unwrap_or_default();
                    let gone = *stopped.lock().unwrap();
                    let (status, body) = routes
                        .iter()
                        .find(|(route, ..)| *route == target || *route == path)
                        .map_or((404, "{}"), |(_, status, body)| (*status, body.as_str()));
                    let (status, body) = match path {
                        "/v0/cities" if gone => (200, r#"{"items":[],"total":0}"#),
                        path if gone && path.starts_with("/v0/city/") => (
                            404,
                            include_str!("../../tests/fixtures/gascity/api/unknown-city.json"),
                        ),
                        _ => (status, body),
                    };
                    let answer = format!(
                        "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    stream.write_all(answer.as_bytes()).await.ok();
                });
            }
        });
        Self {
            port,
            requests,
            changes,
            city_stopped,
        }
    }
}

struct Machine {
    _temp: tempfile::TempDir,
    root: PathBuf,
}

impl Machine {
    /// One city with an existing rig `alpha` and a missing rig `beta`.
    fn new(port: u16, registered: bool) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        let machine = Self { _temp: temp, root };
        for folder in [
            "home",
            "town/.gc",
            "town/orders",
            "town/.beads",
            "alpha/.beads",
        ] {
            fs::create_dir_all(machine.path(folder)).unwrap();
        }
        let site = include_str!("../../tests/fixtures/gascity/files/site.toml")
            .replace("\"/work/alpha\"", &format!("'{}'", machine.path("alpha")))
            .replace("\"/work/beta\"", &format!("'{}'", machine.path("beta")));
        machine.write("town/.gc/site.toml", &site);
        machine.write(
            "town/city.toml",
            include_str!("../../tests/fixtures/gascity/files/city.toml"),
        );
        machine.write(
            "town/.gc/events.jsonl",
            include_str!("../../tests/fixtures/gascity/files/events.jsonl"),
        );
        machine.write(
            "town/orders/hello.toml",
            "[order]\ndescription = \"Say hello every minute\"\ntrigger = \"cooldown\"\ninterval = \"1m\"\nexec = \"echo hello\"\n",
        );
        machine.write(
            "town/.beads/routes.jsonl",
            include_str!("../../tests/fixtures/gascity/files/routes.jsonl"),
        );
        machine.write(
            "home/supervisor.toml",
            &format!("[supervisor]\nport = {port}\n"),
        );
        if registered {
            machine.write(
                "home/cities.toml",
                &format!(
                    "[[cities]]\nname = 'demo-city'\npath = '{}'\n",
                    machine.city()
                ),
            );
        }
        machine
    }
    fn path(&self, name: &str) -> String {
        detect::join(&self.root.to_string_lossy(), name)
    }
    fn city(&self) -> String {
        self.path("town")
    }
    fn write(&self, name: &str, content: &str) {
        fs::write(self.path(name), content).unwrap();
    }
    fn gas_city(&self) -> GasCity {
        GasCity::new(LocalTools {
            gc_home: Some(self.root.join("home")),
            gc: Some(self.root.join("gc")),
        })
    }
    /// A `gc` that logs its arguments and prints recorded answers.
    #[cfg(unix)]
    fn install_gc(&self, supervisor: &str) {
        let cli = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/gascity/cli");
        write_program(
            &self.root.join("gc"),
            format!(
                r#"#!/bin/sh
echo "$DO_NOT_TRACK $GC_HOME $*" >> '{log}'
[ "$1" = --city ] && shift 2
case "$1 $2" in
  "version --json") cat '{cli}/version.json';;
  "supervisor status") cat '{cli}/{supervisor}.json';;
  "status --json") cat '{cli}/status.stderr' >&2; cat '{cli}/status.json';;
  "agent list") cat '{cli}/agent-list.json';;
  "session list") cat '{cli}/session-list.json';;
  "order list") cat '{cli}/order-list.json';;
  "convoy list") cat '{cli}/convoy-list.json';;
  "convoy status") cat '{cli}/convoy-status.json';;
  "mail inbox") cat '{cli}/mail-inbox.json';;
  "import status") cat '{packs}/import-status.json';;
  "import check") cat '{packs}/check-dirty.txt'; exit 1;;
  *) echo '{{"ok":false}}'; exit 1;;
esac
"#,
                packs = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/gascity/packs"),
                log = self.path("gc.log"),
            ),
        );
    }
    #[cfg(unix)]
    fn gc_calls(&self) -> Vec<String> {
        fs::read_to_string(self.root.join("gc.log"))
            .unwrap_or_default()
            .lines()
            .map(str::to_owned)
            .collect()
    }
}

macro_rules! api {
    ($name:literal) => {
        include_str!(concat!("../../tests/fixtures/gascity/api/", $name)).to_owned()
    };
}

fn cities(path: &str) -> String {
    serde_json::json!({"items":[{"name":"demo-city","path":path,"running":true}],"total":1})
        .to_string()
}

fn running_city() -> Routes {
    vec![
        ("/health", 200, api!("health.json")),
        (
            "/v0/city/demo-city/events?type=execution.step_stalled&since=30m&limit=50",
            200,
            api!("events-stalled.json"),
        ),
        ("/v0/city/demo-city/status", 200, api!("status.json")),
        ("/v0/city/demo-city/sessions", 200, api!("sessions.json")),
        ("/v0/city/demo-city/agents", 200, api!("agents.json")),
        ("/v0/city/demo-city/config", 200, api!("config.json")),
        ("/v0/city/demo-city/mail", 200, api!("mail.json")),
        ("/v0/city/demo-city/pending", 200, api!("pending.json")),
        ("/v0/city/demo-city/orders", 200, api!("orders.json")),
        (
            "/v0/city/demo-city/orders/check",
            200,
            api!("orders-check.json"),
        ),
        ("/v0/city/demo-city/runs", 200, api!("runs-warming.json")),
        ("/v0/city/demo-city/usage", 200, api!("usage.json")),
        ("/v0/city/demo-city/events", 200, api!("events.json")),
        (
            "/v0/city/demo-city/beads",
            200,
            api!("beads-in-progress.json"),
        ),
        ("/v0/city/demo-city/convoys", 200, api!("convoys.json")),
        ("/v0/city/demo-city/convoy/al-adz", 200, api!("convoy.json")),
    ]
}

/// The machine must exist before the server can name its city.
async fn live_machine(routes: Routes) -> (Machine, FakeSupervisor) {
    let machine = Machine::new(1, true);
    let mut all = vec![("/v0/cities", 200, cities(&machine.city()))];
    all.extend(routes);
    let server = FakeSupervisor::start(all).await;
    machine.write(
        "home/supervisor.toml",
        &format!("[supervisor]\nport = {}\n", server.port),
    );
    (machine, server)
}

#[tokio::test]
async fn a_running_city_is_read_through_the_api_alone() {
    // There is no gc on this machine, so any use of the CLI would fail.
    let (machine, server) = live_machine(running_city()).await;
    let gas = machine.gas_city();
    let overview = gas.overview(&machine.city(), false).await.unwrap();
    assert_eq!(overview.info.state, CityState::Running);
    assert_eq!(overview.info.source, CitySource::Api);
    assert_eq!(overview.agents.unwrap().running, 7);
    assert_eq!(overview.work.unwrap().ready, 9);
    assert_eq!(
        overview.unread_mail,
        Some(2),
        "mail to other agents is not yours"
    );
    assert_eq!(overview.needs_you[0].title, "Second");
    assert_eq!(overview.working.len(), 2);
    assert!(overview
        .stuck
        .iter()
        .any(|item| item.kind == AttentionKind::Rig && item.title.contains("beta")));
    let stalled = overview
        .stuck
        .iter()
        .find(|s| s.kind == AttentionKind::Claim);
    assert_eq!(stalled.unwrap().bead.as_ref().unwrap().id, "al-di9");
    // The status and the run list were both incomplete in the recordings.
    assert!(overview.info.partial && !overview.info.needs_details);
    assert!(overview.info.problems.iter().any(|p| p.contains("warming")));

    let before = server.requests.lock().unwrap().len();
    let agents = gas.agents(&machine.city(), false).await.unwrap();
    assert_eq!(agents.agents.len(), 10);
    let reviewer = agents.agents.iter().find(|a| a.name == "beta/reviewer");
    assert_eq!(reviewer.unwrap().state, AgentState::Suspended);
    let asked = server.requests.lock().unwrap()[before..].to_vec();
    assert!(
        !asked
            .iter()
            .any(|path| path == "/health" || path == "/v0/cities"),
        "each request is logged by gc, so one look at the supervisor is shared: {asked:?}"
    );
    let rigs = gas.rigs(&machine.city(), false).await.unwrap().rigs;
    assert!(rigs[0].hq);
    assert_eq!(rigs[1].agents_running, Some(3));
    assert!(rigs[1].exists && !rigs[2].exists);
    let convoy = gas.convoy(&machine.city(), "al-adz", false).await.unwrap();
    assert_eq!((convoy.closed, convoy.total), (Some(1), Some(3)));
    let list = gas.cities(None).await.unwrap();
    assert!(!list.gc.found);
    assert_eq!(list.cities[0].state, CityState::Running);
    assert!(list.supervisor.dashboard_url.is_some());
    let orders = gas.orders(&machine.city(), true).await.unwrap().orders;
    let own: Vec<_> = orders.iter().filter(|order| !order.from_pack).collect();
    assert_eq!(own.len(), 1, "orders/hello.toml is the city's own");
    let usage = gas.usage(&machine.city()).await.unwrap();
    assert!(usage.available && usage.today.is_some());
}

#[tokio::test]
async fn a_failed_part_leaves_the_rest_usable() {
    let mut routes = running_city();
    routes.retain(|(path, ..)| !path.ends_with("/mail"));
    routes.push((
        "/v0/city/demo-city/mail",
        500,
        r#"{"title":"Broken","detail":"store is locked"}"#.into(),
    ));
    let (machine, _server) = live_machine(routes).await;
    let overview = machine
        .gas_city()
        .overview(&machine.city(), false)
        .await
        .unwrap();
    assert_eq!(overview.unread_mail, None, "unknown, not zero");
    assert!(overview.info.partial);
    assert!(overview
        .info
        .problems
        .iter()
        .any(|p| p.contains("store is locked")));
    assert!(overview.agents.is_some());
}

#[tokio::test]
async fn unreadable_sessions_do_not_make_claims_look_stuck() {
    let mut routes = running_city();
    routes.retain(|(path, ..)| !path.ends_with("/sessions") && !path.contains("stalled"));
    let (machine, _server) = live_machine(routes).await;
    let overview = machine
        .gas_city()
        .overview(&machine.city(), false)
        .await
        .unwrap();
    assert_eq!(overview.working.len(), 2);
    assert!(overview.working.iter().all(|item| item.live.is_none()));
    assert!(
        !overview
            .stuck
            .iter()
            .any(|item| item.kind == AttentionKind::Claim),
        "whether an agent runs is unknown: {:?}",
        overview.stuck
    );
}

#[tokio::test]
async fn an_incomplete_status_does_not_turn_unknown_agents_into_none() {
    let mut status: Value = serde_json::from_str(&api!("status.json")).unwrap();
    assert!(flag(&status, "partial"));
    status["agent_details"]
        .as_array_mut()
        .unwrap()
        .retain(|agent| !text(agent, "qualified_name").unwrap().starts_with("beta/"));
    for (partial, expected) in [(true, None), (false, Some(0))] {
        status["partial"] = partial.into();
        let mut routes = running_city();
        routes.retain(|(path, ..)| !path.ends_with("/status"));
        routes.push(("/v0/city/demo-city/status", 200, status.to_string()));
        let (machine, _server) = live_machine(routes).await;
        let rigs = machine.gas_city().rigs(&machine.city(), false).await;
        let rigs = rigs.unwrap().rigs;
        assert_eq!(rigs[1].agents_running, Some(3));
        assert_eq!(
            (rigs[2].agents_running, rigs[2].agents_total),
            (expected, expected)
        );
    }
}

/// What was learned about a running city is up to five seconds old. When the
/// city stops in that time, gc would start its databases again.
#[cfg(unix)]
#[tokio::test]
async fn a_city_that_stops_between_two_reads_is_not_read_with_gc() {
    let (machine, server) = live_machine(running_city()).await;
    machine.install_gc("supervisor-status");
    let gas = machine.gas_city();
    gas.overview(&machine.city(), false).await.unwrap();
    let harmless = machine.gc_calls().len();
    *server.city_stopped.lock().unwrap() = true;
    let overview = gas.overview(&machine.city(), false).await.unwrap();
    assert!(overview.info.partial);
    assert_eq!(machine.gc_calls()[harmless..], [] as [String; 0]);
}

#[cfg(unix)]
#[tokio::test]
async fn a_broken_answer_of_a_running_city_is_read_with_gc() {
    let mut routes = running_city();
    routes.retain(|(path, ..)| !path.ends_with("/mail"));
    let (machine, _server) = live_machine(routes).await;
    machine.install_gc("supervisor-status-running");
    let mail = machine
        .gas_city()
        .mail(&machine.city(), false)
        .await
        .unwrap();
    assert_eq!(mail.info.source, CitySource::Cli);
    assert!(mail.only_yours && !mail.messages.is_empty());
}

#[cfg(unix)]
#[tokio::test]
async fn gc_is_found_again_after_one_failed_answer() {
    let machine = Machine::new(1, true);
    write_program(&machine.root.join("gc"), "#!/bin/sh\nexit 1\n");
    let gas = machine.gas_city();
    assert!(!gas.cities(None).await.unwrap().gc.found);
    machine.install_gc("supervisor-status");
    assert!(gas.cities(None).await.unwrap().gc.found);
}

#[tokio::test]
async fn convoy_ids_cannot_smuggle_paths_or_flags() {
    let machine = Machine::new(1, false);
    for id in ["", "-x", "a/b", "a b", "../x"] {
        assert!(machine
            .gas_city()
            .convoy(&machine.city(), id, true)
            .await
            .is_err());
    }
}

#[tokio::test]
async fn an_unreadable_event_log_reports_a_problem_instead_of_looking_empty() {
    let machine = Machine::new(1, true);
    let log = machine.root.join("town").join(".gc").join("events.jsonl");
    fs::remove_file(&log).unwrap();
    fs::create_dir(&log).unwrap();
    let activity = machine
        .gas_city()
        .activity(&machine.city(), false, false)
        .await
        .unwrap();
    assert!(activity.info.partial, "{:?}", activity.info);
    assert!(!activity.info.problems.is_empty(), "{:?}", activity.info);
}

/// The commands that BeadSpec+ runs before the person agrees to more, with an installed gc:
///
/// BEADSPEC_TEST_GC=/path/to/gc cargo test --lib real_gc -- --ignored
///
/// The city is never started, and gc's own files are in a temporary home.
#[cfg(unix)]
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_GC set to an installed gc"]
async fn real_gc_reads_a_stopped_city_and_leaves_it_alone() {
    let gc = std::env::var("BEADSPEC_TEST_GC").expect("path of gc");
    let machine = Machine::new(1, true);
    let log = machine.path("gc.log");
    let home = machine.path("home");
    write_program(
        &machine.root.join("gc"),
        format!("#!/bin/sh\necho \"$DO_NOT_TRACK $GC_HOME $*\" >> '{log}'\nHOME='{home}' exec '{gc}' \"$@\"\n"),
    );
    let files = || {
        let mut files: Vec<_> = files_below(&machine.root.join("town"));
        // gc 1.5.3 puts a generated script there with every command, even one that only reads.
        files.retain(|(path, _)| !path.starts_with(machine.root.join("town/.gc/scripts")));
        files.sort();
        files
    };
    let before = files();
    let gas = machine.gas_city();
    let city = machine.city();
    let cities = gas.cities(Some(&machine.path("alpha"))).await.unwrap();
    assert!(cities.gc.found, "{cities:?}");
    assert!(cities.gc.version.is_some(), "{cities:?}");
    let overview = gas.overview(&city, false).await.unwrap();
    assert_eq!(overview.info.state, CityState::SupervisorOff);
    let orders = gas.orders(&city, true).await.unwrap();
    assert!(orders.orders.iter().any(|order| order.name == "hello"));
    assert!(machine.gc_calls().len() >= 3, "{:?}", machine.gc_calls());
    assert_eq!(files(), before);
}

/// Every file below a folder with its content.
#[cfg(unix)]
fn files_below(folder: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    fs::read_dir(folder)
        .unwrap()
        .flat_map(|entry| {
            let path = entry.unwrap().path();
            if path.is_dir() {
                files_below(&path)
            } else {
                vec![(path.clone(), fs::read(&path).unwrap())]
            }
        })
        .collect()
}

#[cfg(unix)]
#[tokio::test]
async fn a_stopped_city_starts_nothing_until_details_are_requested() {
    let machine = Machine::new(1, true);
    machine.install_gc("supervisor-status");
    let gas = machine.gas_city();
    let city = machine.city();
    let overview = gas.overview(&city, false).await.unwrap();
    assert_eq!(overview.info.state, CityState::SupervisorOff);
    assert!(overview.info.needs_details && !overview.info.partial);
    assert!(overview.agents.is_none());
    for info in [
        gas.agents(&city, false).await.unwrap().info,
        gas.rigs(&city, false).await.unwrap().info,
        gas.convoys(&city, false).await.unwrap().info,
        gas.mail(&city, false).await.unwrap().info,
    ] {
        assert!(info.needs_details, "{info:?}");
    }
    let orders = gas.orders(&city, true).await.unwrap();
    assert_eq!(
        orders
            .orders
            .iter()
            .filter(|order| !order.from_pack)
            .count(),
        1
    );
    assert!(!orders.info.needs_details);
    let activity = gas.activity(&city, false, false).await.unwrap();
    assert!(!activity.events.is_empty() && activity.info.source == CitySource::Files);
    gas.usage(&city).await.unwrap();
    gas.runs(&city).await.unwrap();
    gas.cities(Some(&machine.path("alpha"))).await.unwrap();

    // Only commands that were observed to start and change nothing.
    let harmless = [
        "version ",
        "supervisor status ",
        "agent list ",
        "order list ",
    ];
    for call in machine.gc_calls() {
        let (tracking, command) = call.split_once(' ').unwrap();
        assert_eq!(tracking, "1", "usage metrics must be off: {call}");
        assert!(
            harmless.iter().any(|allowed| command.contains(allowed)),
            "{call}"
        );
    }

    let details = gas.overview(&city, true).await.unwrap();
    assert_eq!(details.info.source, CitySource::Cli);
    assert_eq!(details.agents.unwrap().total, 7);
    assert_eq!(details.unread_mail, Some(2));
    assert_eq!(gas.convoys(&city, true).await.unwrap().convoys.len(), 4);
    assert!(gas.mail(&city, true).await.unwrap().only_yours);
    let agents = gas.agents(&city, true).await.unwrap();
    assert_eq!(agents.agents.len(), 10);
    assert!(!agents
        .agents
        .iter()
        .any(|agent| matches!(agent.state, AgentState::Idle | AgentState::Working)));
}

#[cfg(unix)]
#[tokio::test]
async fn supervisor_states_are_told_apart() {
    let unreachable = Machine::new(1, true);
    unreachable.install_gc("supervisor-status-running");
    let list = unreachable.gas_city().cities(None).await.unwrap();
    assert_eq!(list.cities[0].state, CityState::ApiUnreachable);
    assert_eq!(list.gc.version.as_deref(), Some("1.5.3"));

    let stopped = Machine::new(1, false);
    stopped.install_gc("supervisor-status-running");
    stopped.write(
        "alpha/.beads/.env",
        &format!("GT_ROOT={}\n", stopped.city()),
    );
    let alpha = stopped.path("alpha");
    let list = stopped.gas_city().cities(Some(&alpha)).await.unwrap();
    assert_eq!(list.cities[0].state, CityState::Stopped);
    assert!(!list.cities[0].registered);
}

#[cfg(unix)]
#[tokio::test]
async fn another_program_named_gc_is_not_gas_city() {
    let machine = Machine::new(1, true);
    write_program(&machine.root.join("gc"), "#!/bin/sh\necho '  12 nodes'\n");
    let list = machine.gas_city().cities(None).await.unwrap();
    assert!(!list.gc.found);
    assert!(list.gc.note.unwrap().contains("Graphviz"));
}

#[cfg(unix)]
#[tokio::test]
async fn gc_is_never_pointed_at_a_folder_without_city_toml() {
    let machine = Machine::new(1, true);
    machine.install_gc("supervisor-status");
    fs::create_dir_all(machine.root.join("alpha/.gc")).unwrap();
    let gas = machine.gas_city();
    let rig = machine.path("alpha");
    let agents = gas.agents(&rig, true).await.unwrap();
    assert_eq!(agents.info.state, CityState::Missing);
    assert!(agents.info.problems[0].contains("no city.toml"));
    gas.orders(&rig, true).await.unwrap();
    gas.overview(&rig, true).await.unwrap();
    assert!(!machine
        .gc_calls()
        .iter()
        .any(|call| call.contains("--city")));
}

#[cfg(unix)]
#[tokio::test]
async fn remote_rig_discovery_reads_files_and_refuses_a_rig_folder() {
    let machine = Machine::new(1, true);
    let host = Host::TestShell;
    let city = detect::city(&host, &machine.city()).await.unwrap();
    let rigs = remote_rigs(&host, &city).unwrap();
    let names: Vec<_> = rigs.iter().map(|rig| rig.name.as_str()).collect();
    // beta has no Beads database, so it cannot be opened.
    assert!(
        names.contains(&"alpha") && !names.contains(&"beta"),
        "{names:?}"
    );
    assert_eq!(rigs[0].prefix, "dc");

    fs::create_dir_all(machine.root.join("alpha/.gc")).unwrap();
    let rig = detect::city(&host, &machine.path("alpha")).await.unwrap();
    let error = remote_rigs(&host, &rig).unwrap_err();
    assert!(error.contains("no city.toml"), "{error}");
}

#[test]
fn remote_addresses_keep_host_and_port() {
    let address = "ssh://dev@host:2222/srv/city";
    let (host, path) = Host::resolve(address, &LocalTools::default()).unwrap();
    assert_eq!(path, "/srv/city");
    assert_eq!(
        host.address("/srv/web checkout"),
        "ssh://dev@host:2222/srv/web checkout"
    );
}

/// The UI tests use the service's real answers. After a change, rewrite them
/// with `BEADSPEC_UPDATE_FIXTURES=1 cargo test --lib gascity`.
#[cfg(unix)]
#[tokio::test]
async fn ui_fixtures_are_what_the_service_returns() {
    let mut routes = running_city();
    routes.retain(|(path, ..)| !path.ends_with("/runs"));
    routes.push(("/v0/city/demo-city/runs", 200, api!("runs.json")));
    let (machine, _server) = live_machine(routes).await;
    machine.install_gc("supervisor-status-running");
    let (gas, city) = (machine.gas_city(), machine.city());
    let answer = |value: Result<Value, serde_json::Error>| value.unwrap();
    macro_rules! json {
        ($call:expr) => {
            answer(serde_json::to_value($call.await.unwrap()))
        };
    }
    let running = serde_json::json!({
        "get_gas_city_context": json!(gas.context(&machine.path("alpha"))),
        "list_gas_cities": json!(gas.cities(None)),
        "get_city_overview": json!(gas.overview(&city, false)),
        "list_city_agents": json!(gas.agents(&city, false)),
        "list_city_rigs": json!(gas.rigs(&city, false)),
        "list_city_convoys": json!(gas.convoys(&city, false)),
        "get_city_convoy": json!(gas.convoy(&city, "al-adz", false)),
        "list_city_orders": json!(gas.orders(&city, true)),
        "list_city_mail": json!(gas.mail(&city, false)),
        "list_city_activity": json!(gas.activity(&city, false, false)),
        "get_city_usage": json!(gas.usage(&city)),
        "list_city_runs": json!(gas.runs(&city)),
        "get_city_needs": json!(gas.needs_you(&city)),
    });

    let off = Machine::new(1, true);
    off.install_gc("supervisor-status");
    let (gas, city) = (off.gas_city(), off.city());
    let stopped = serde_json::json!({
        "get_gas_city_context": json!(gas.context(&off.path("alpha"))),
        "list_gas_cities": json!(gas.cities(None)),
        "get_city_overview": json!(gas.overview(&city, false)),
        "list_city_agents": json!(gas.agents(&city, false)),
        "list_city_rigs": json!(gas.rigs(&city, false)),
        "list_city_convoys": json!(gas.convoys(&city, false)),
        "list_city_orders": json!(gas.orders(&city, true)),
        "list_city_mail": json!(gas.mail(&city, false)),
        "list_city_activity": json!(gas.activity(&city, false, false)),
        "get_city_usage": json!(gas.usage(&city)),
        "list_city_runs": json!(gas.runs(&city)),
        "get_city_needs": json!(gas.needs_you(&city)),
    });
    for (name, machine, value) in [("running", &machine, running), ("stopped", &off, stopped)] {
        let address = dashboard_address(&value);
        let text = serde_json::to_string_pretty(&value)
            .unwrap()
            .replace(&machine.city(), "/work/demo-city")
            .replace(machine.root.to_str().unwrap(), "/work")
            .replace(&address, "127.0.0.1:8372")
            + "\n";
        let file = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/components/gas-city/fixtures")
            .join(format!("{name}.json"));
        if std::env::var_os("BEADSPEC_UPDATE_FIXTURES").is_some() {
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(&file, &text).unwrap();
        }
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            text,
            "{name}.json is outdated"
        );
    }
}

/// The fake supervisor's address, which changes with every run.
#[cfg(unix)]
fn dashboard_address(value: &Value) -> String {
    value["list_gas_cities"]["supervisor"]["dashboard_url"]
        .as_str()
        .map_or_else(
            || "no dashboard".into(),
            |url| {
                url.trim_start_matches("http://")
                    .trim_end_matches('/')
                    .to_owned()
            },
        )
}

/// A city where a session asks for permission and a step of an active run failed.
fn needy_city() -> Routes {
    let mut routes = running_city();
    routes.retain(|(path, ..)| !path.ends_with("/runs") && !path.ends_with("/pending"));
    let pending = api!("pending-one.json").replace("ha-wisp-2wp", "dc-wisp-rf78");
    routes.extend([
        ("/v0/city/demo-city/pending", 200, pending),
        (
            "/v0/city/demo-city/runs",
            200,
            api!("runs-failed-step.json"),
        ),
        (
            "/v0/city/demo-city/workflow/da-u2c",
            200,
            api!("workflow-failed.json"),
        ),
        (
            "/v0/city/demo-city/session/s-1/pending",
            200,
            api!("session-pending.json"),
        ),
        (
            "/v0/city/demo-city/session/s-2/pending",
            200,
            api!("session-pending-none.json"),
        ),
        (
            "/v0/city/demo-city/session/s-1/respond",
            202,
            api!("session-respond.json"),
        ),
        (
            "/v0/city/demo-city/session/s-2/respond",
            409,
            api!("session-respond-conflict.json"),
        ),
        (
            "/v0/city/demo-city/mail/m-1/reply",
            201,
            api!("mail-reply.json"),
        ),
        (
            "/v0/city/demo-city/mail/m-1/read",
            200,
            api!("mail-read.json"),
        ),
        (
            "/v0/city/demo-city/mail/m-2/reply",
            201,
            api!("mail-reply.json"),
        ),
    ]);
    routes
}

#[tokio::test]
async fn a_city_lists_questions_mail_and_failed_steps() {
    let (machine, server) = live_machine(needy_city()).await;
    let gas = machine.gas_city();
    let needs = gas.needs_you(&machine.city()).await.unwrap();
    assert_eq!(needs.questions.len(), 1);
    assert_eq!(needs.questions[0].waiting_for.as_deref(), Some("approval"));
    let subjects: Vec<_> = needs.mail.iter().map(|m| m.subject.as_str()).collect();
    assert_eq!(
        subjects,
        ["Second", "Need a decision"],
        "not the mail to agents"
    );
    assert_eq!(needs.mail[1].body, "Approve the login redirect plan?");
    // The run is still active for gc, and the finished first try is no failure.
    assert_eq!(needs.failed.len(), 1);
    assert_eq!(needs.failed[0].title, "BMAD PRD requirements");
    assert_eq!(needs.failed[0].run_title.as_deref(), Some("bmad-build"));
    let reason = needs.failed[0].reason.as_deref().unwrap();
    assert!(reason.contains("no such file or directory"), "{reason}");

    let workflow_reads = || {
        let requests = server.requests.lock().unwrap();
        requests.iter().filter(|r| r.contains("/workflow/")).count()
    };
    assert_eq!(workflow_reads(), 1);
    let again = gas.needs_you(&machine.city()).await.unwrap();
    assert_eq!(again.failed, needs.failed);
    assert_eq!(workflow_reads(), 1, "the run has not changed");
    assert!(server.changes.lock().unwrap().is_empty());
}

#[tokio::test]
async fn one_failing_part_of_a_city_does_not_hide_the_others() {
    let mut routes = needy_city();
    routes.retain(|(path, ..)| !path.ends_with("/mail"));
    routes.push((
        "/v0/city/demo-city/mail",
        500,
        r#"{"detail":"store is locked"}"#.into(),
    ));
    let (machine, _server) = live_machine(routes).await;
    let needs = machine.gas_city().needs_you(&machine.city()).await.unwrap();
    assert!(needs.info.partial);
    let problems = &needs.info.problems;
    assert!(problems.iter().any(|p| p.contains("store is locked")));
    assert_eq!((needs.questions.len(), needs.failed.len()), (1, 1));
}

#[tokio::test]
async fn nothing_waits_in_a_city_that_is_not_running() {
    let machine = Machine::new(1, true);
    let (gas, city) = (machine.gas_city(), machine.city());
    let needs = gas.needs_you(&city).await.unwrap();
    assert!(needs.questions.is_empty() && needs.mail.is_empty() && needs.failed.is_empty());
    let question = SessionQuestion {
        request_id: "r".into(),
        kind: "approval".into(),
        prompt: "Edit: a.txt".into(),
        tool: Some("Edit".into()),
        command: None,
        description: None,
        is_complete: true,
    };
    assert!(gas
        .answer_session(&city, "s-1", &question, true)
        .await
        .is_err());
    assert!(gas
        .reply_to_mail(&city, "m-1", None, "a", "b")
        .await
        .is_err());
}

#[tokio::test]
async fn an_answer_goes_to_the_request_that_was_shown() {
    let (machine, server) = live_machine(needy_city()).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let question = gas.session_question(&city, "s-1").await.unwrap().unwrap();
    assert_eq!(question.command.as_deref(), Some("git push origin main"));
    assert!(question.is_complete);
    assert!(gas.session_question(&city, "s-2").await.unwrap().is_none());

    let sent = gas.answer_session(&city, "s-1", &question, true).await;
    assert_eq!(sent, Ok(SessionAnswer::Sent));
    let gone = gas.answer_session(&city, "s-2", &question, false).await;
    assert_eq!(gone, Ok(SessionAnswer::NotWaiting));
    assert!(gas
        .answer_session(&city, "..", &question, true)
        .await
        .is_err());
    let unnamed = SessionQuestion {
        request_id: String::new(),
        ..question.clone()
    };
    assert!(gas
        .answer_session(&city, "s-1", &unnamed, true)
        .await
        .is_err());
    let changes = server.changes.lock().unwrap();
    assert_eq!(
        *changes,
        [(
            "/v0/city/demo-city/session/s-1/respond".to_owned(),
            serde_json::json!({"action": "approve", "request_id": question.request_id})
        )]
    );
}

/// gc makes the ID from the first 500 bytes only, so it can stay the same for another command.
#[tokio::test]
async fn another_command_with_the_same_id_is_not_answered() {
    let (machine, server) = live_machine(needy_city()).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let now = gas.session_question(&city, "s-1").await.unwrap().unwrap();
    let shown = SessionQuestion {
        command: Some("git push origin feature".into()),
        ..now
    };
    for allow in [true, false] {
        let answer = gas.answer_session(&city, "s-1", &shown, allow).await;
        assert_eq!(answer, Ok(SessionAnswer::NotWaiting));
    }
    assert!(server.changes.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_request_that_is_known_only_in_part_cannot_be_allowed() {
    let long = "x".repeat(500);
    let bash = |metadata: Value, prompt: &str| {
        let mut metadata = metadata;
        metadata["tool_name"] = "Bash".into();
        (metadata, prompt.to_owned())
    };
    for (metadata, prompt) in [
        // The start of the dialog has scrolled out of the 40 lines that gc reads.
        (serde_json::json!({}), "Do you want to proceed?".to_owned()),
        bash(serde_json::json!({}), "Bash: make"),
        bash(
            serde_json::json!({"command": format!("{long}…")}),
            &format!("Bash: {long}…"),
        ),
        bash(
            serde_json::json!({"command": "set -e", "description": format!("{long}…")}),
            &format!("Bash: set -e\n{long}…"),
        ),
        (
            serde_json::json!({"tool_name": "Edit"}),
            "Allow Edit?".to_owned(),
        ),
    ] {
        let mut routes = needy_city();
        routes.retain(|(path, ..)| !path.ends_with("s-1/pending"));
        let pending = serde_json::json!({"supported": true, "pending": {
            "request_id": "tmux-1", "kind": "approval", "prompt": prompt, "metadata": metadata}});
        routes.push((
            "/v0/city/demo-city/session/s-1/pending",
            200,
            pending.to_string(),
        ));
        let (machine, server) = live_machine(routes).await;
        let (gas, city) = (machine.gas_city(), machine.city());
        let shown = gas.session_question(&city, "s-1").await.unwrap().unwrap();
        assert!(!shown.is_complete, "{prompt}");
        let allowed = gas.answer_session(&city, "s-1", &shown, true).await;
        assert!(allowed.is_err(), "{prompt}");
        assert!(server.changes.lock().unwrap().is_empty());
        let refused = gas.answer_session(&city, "s-1", &shown, false).await;
        assert_eq!(refused, Ok(SessionAnswer::Sent));
    }
}

#[tokio::test]
async fn many_active_runs_do_not_hide_a_failed_one() {
    let mut routes = needy_city();
    routes.retain(|(path, ..)| !path.ends_with("/runs"));
    let scope = serde_json::json!({"kind": "city", "ref": "demo-city"});
    let mut runs: Vec<_> = (0..12)
        .map(|n| serde_json::json!({"run_id": format!("r{n}"), "title": "Active", "status": "active", "scope": scope}))
        .collect();
    runs.push(
        serde_json::json!({"run_id": "bad", "title": "Broken", "status": "failed", "scope": scope}),
    );
    let runs = serde_json::json!({ "runs": runs }).to_string();
    routes.push(("/v0/city/demo-city/runs", 200, runs));
    let (machine, _server) = live_machine(routes).await;
    let needs = machine.gas_city().needs_you(&machine.city()).await.unwrap();
    assert!(needs.failed.iter().any(|step| step.title == "Broken"));
}

/// Unread mail between agents can be more than one answer of gc holds.
#[tokio::test]
async fn only_mail_to_a_person_is_asked_for() {
    let (machine, server) = live_machine(needy_city()).await;
    machine.gas_city().needs_you(&machine.city()).await.unwrap();
    let requests = server.requests.lock().unwrap();
    let mail = requests.iter().find(|r| r.contains("/mail")).unwrap();
    assert!(mail.contains("agent=human"), "{mail}");
}

#[tokio::test]
async fn a_reply_is_sent_once_and_marks_the_mail_as_read() {
    let (machine, server) = live_machine(needy_city()).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let reply = |id| gas.reply_to_mail(&city, id, Some("alpha"), "Which feed?", "The office feed.");
    assert_eq!(reply("m-1").await, Ok(true));
    // Sent, although marking it failed. An error here would invite a second reply.
    assert_eq!(reply("m-2").await, Ok(false));
    assert!(gas
        .reply_to_mail(&city, "m-1", None, "x", " ")
        .await
        .is_err());
    let changes = server.changes.lock().unwrap();
    assert_eq!(
        changes[0],
        (
            "/v0/city/demo-city/mail/m-1/reply?rig=alpha".to_owned(),
            serde_json::json!({"from": "human", "subject": "Re: Which feed?", "body": "The office feed."})
        )
    );
    assert_eq!(changes[1].0, "/v0/city/demo-city/mail/m-1/read?rig=alpha");
    assert_eq!(changes.len(), 4);
}

/// A task that no session claims, and one that a worker claims but cannot commit.
fn stuck_city() -> Routes {
    let mut routes = running_city();
    routes.retain(|(path, ..)| {
        !["/sessions", "/beads", "/mail"]
            .iter()
            .any(|end| path.ends_with(end))
    });
    let events = "/v0/city/demo-city/events?type=session.";
    let no_claim = format!("{events}demand_claim_divergence&since=15m&limit=200");
    let unfinished = format!("{events}drain_acked_with_assigned_work&since=15m&limit=200");
    let mut all: Routes = vec![
        (no_claim.leak(), 200, api!("events-no-claim.json")),
        (unfinished.leak(), 200, api!("events-unfinished.json")),
        (
            "/v0/city/demo-city/beads?status=open&limit=1000",
            200,
            api!("beads-open.json"),
        ),
        (
            "/v0/city/demo-city/beads",
            200,
            api!("beads-claimed-codex.json"),
        ),
        (
            "/v0/city/demo-city/sessions",
            200,
            api!("sessions-codex.json"),
        ),
        ("/v0/city/demo-city/mail", 200, api!("mail-repeated.json")),
    ];
    all.extend(routes);
    all
}

#[tokio::test]
async fn both_views_list_the_workers_that_do_not_get_on() {
    let (machine, _server) = live_machine(stuck_city()).await;
    let gas = machine.gas_city();
    let overview = gas.overview(&machine.city(), false).await.unwrap();
    let needs = gas.needs_you(&machine.city()).await.unwrap();
    assert_eq!(overview.needs_you.len(), 1, "the same mail, three times");
    assert_eq!(
        overview.needs_you[0].detail.as_deref(),
        Some("Mail from alpha/codex, 3 times")
    );
    assert_eq!(overview.needs_you[0].target.as_deref(), Some("dc-wisp-9yt"));
    assert_eq!(overview.unread_mail, Some(3));
    assert_eq!(needs.mail.len(), 3, "each has to be marked as read");
    for stuck in [&overview.stuck, &needs.stuck] {
        let tasks: Vec<_> = stuck
            .iter()
            .filter_map(|item| Some((item.bead.as_ref()?.id.as_str(), item.worker.as_ref()?)))
            .map(|(id, worker)| (id, worker.problem, worker.evidence.clone()))
            .collect();
        assert_eq!(
            tasks,
            [
                (
                    "al-c7m",
                    WorkerProblem::Unfinished,
                    vec![WorkerEvidence::GitReadOnly]
                ),
                (
                    "al-t1d",
                    WorkerProblem::Replaced,
                    vec![WorkerEvidence::TaskUnreadable]
                ),
            ]
        );
        assert!(
            !stuck.iter().any(|item| item.kind == AttentionKind::Claim),
            "each task once: {stuck:?}"
        );
    }
}

#[cfg(unix)]
#[tokio::test]
async fn the_packs_of_a_stopped_city_are_read_without_starting_it() {
    let machine = Machine::new(1, true);
    machine.install_gc("supervisor-status");
    let packs = machine.gas_city().packs(&machine.city()).await.unwrap();
    assert_eq!(packs.packs.len(), 4);
    assert!(packs.checked && !packs.info.needs_details && !packs.info.partial);
    assert_eq!(packs.issues[0].pack.as_deref(), Some("tide"));
    let asked = machine.gc_calls();
    let of_packs: Vec<_> = asked
        .iter()
        .filter(|call| call.contains("import"))
        .collect();
    assert_eq!(of_packs.len(), 2, "{asked:?}");
}

#[tokio::test]
async fn the_packs_of_a_city_without_gc_are_unknown() {
    let machine = Machine::new(1, true);
    let packs = machine.gas_city().packs(&machine.city()).await.unwrap();
    assert!(packs.packs.is_empty() && !packs.checked && packs.info.partial);
    assert_eq!(packs.info.problems.len(), 1, "{:?}", packs.info.problems);
}

fn receiving_city() -> Routes {
    let mut routes = running_city();
    routes.extend([
        (
            "/v0/city/demo-city/providers/public",
            200,
            r#"{"items":[{"name":"fakeai","display_name":"Fake non-AI provider"}]}"#.into(),
        ),
        (
            "/v0/city/demo-city/sling",
            200,
            r#"{"status":"slung","target":"alpha/worker","bead":"al-1","mode":"direct"}"#.into(),
        ),
        (
            "/v0/city/demo-city/convoys",
            201,
            r#"{"id":"al-gf4","title":"Map polish","status":"open","issue_type":"convoy"}"#.into(),
        ),
    ]);
    // The recorded list of convoys answers the same address.
    let list = routes
        .iter()
        .position(|(path, ..)| path.ends_with("/convoys"));
    routes.remove(list.unwrap());
    routes
}

fn issues(rows: &Value) -> crate::bd::snapshot::IssueSnapshot {
    crate::bd::snapshot::IssueSnapshot::from_values(rows.as_array().unwrap())
}

#[tokio::test]
async fn city_formula_sources_must_still_match_when_saved() {
    let source = "formula = \"review\"\n";
    let mut routes = running_city();
    routes.extend([
        (
            "/v0/city/demo-city/formulas/review/source",
            200,
            serde_json::json!({"name":"review","source":source}).to_string(),
        ),
        (
            "/v0/city/demo-city/formulas/review",
            200,
            r#"{"status":"saved"}"#.into(),
        ),
    ]);
    let (machine, server) = live_machine(routes).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let read = gas.read_formula_source(&city, "review").await.unwrap();
    assert_eq!(read, source);
    let next = format!("{read}description = \"New draft\"\n");
    let conflict = gas
        .save_formula(&city, "review", Some("stale"), next.clone())
        .await
        .unwrap_err();
    assert!(conflict.contains("changed"));
    assert!(gas
        .save_formula(&city, "missing", Some(""), next.clone())
        .await
        .is_err());
    assert!(server.changes.lock().unwrap().is_empty());
    gas.save_formula(&city, "review", Some(&read), next)
        .await
        .unwrap();
    let changes = server.changes.lock().unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].0, "/v0/city/demo-city/formulas/review");
}

#[cfg(unix)]
#[tokio::test]
async fn a_formula_is_checked_created_tried_and_deleted() {
    let formulas = "/v0/city/demo-city/formulas";
    let list = r#"{"items":[{"name":"review"},{"name":"from-pack"}],"total":2}"#;
    let mut routes = running_city();
    routes.extend([
        (formulas, 200, list.into()),
        (
            "/v0/city/demo-city/formulas/draft/validate",
            200,
            r#"{"valid":false,"errors":["no steps"]}"#.into(),
        ),
        (
            "/v0/city/demo-city/formulas/draft",
            200,
            r#"{"status":"saved"}"#.into(),
        ),
        (
            "/v0/city/demo-city/formulas/review/preview",
            200,
            r#"{"steps":[{"id":"r.a","title":"Read all"}]}"#.into(),
        ),
        (
            "/v0/city/demo-city/formulas/from-pack/preview",
            400,
            r#"{"detail":"variable \"scope\" is required"}"#.into(),
        ),
        (
            "/v0/city/demo-city/formulas/review/runs?scope_kind=rig&scope_ref=alpha",
            200,
            r#"{"run_count":4,"recent_runs":[{"workflow_id":"al-5","status":"pending","target":"alpha/worker"}]}"#.into(),
        ),
    ]);
    let (machine, server) = live_machine(routes).await;
    fs::create_dir_all(machine.path("town/formulas")).unwrap();
    machine.write("town/formulas/review.toml", "formula = \"review\"\n");
    write_program(
        &machine.root.join("gc"),
        r#"#!/bin/sh
[ "$1" = version ] && { echo '{"version":"1.5.3"}'; exit 0; }
echo '{"steps":[{"id":"review","type":"molecule","is_root":true},{"id":"review.a","type":"task"}]}'
"#,
    );
    let (gas, city) = (machine.gas_city(), machine.city());

    let local = |found: formulas::CityFormulas| -> Vec<bool> {
        found.formulas.iter().map(|f| f.local).collect()
    };
    assert_eq!(
        local(gas.formulas(&city, None).await.unwrap()),
        [true, false]
    );
    let of_rig = gas.formulas(&city, Some("alpha")).await.unwrap();
    assert_eq!(local(of_rig), [false, false]);

    let source = "formula = \"draft\"\n".to_owned();
    let errors = gas.validate_formula(&city, "draft", source.clone()).await;
    assert_eq!(errors.unwrap(), ["no steps"]);
    let taken = gas.save_formula(&city, "review", None, source.clone());
    assert!(taken.await.unwrap_err().contains("already has"));
    gas.save_formula(&city, "draft", None, source)
        .await
        .unwrap();

    let selection = |name: &str| formulas::CityFormulaSelection {
        name: name.into(),
        vars: [("scope".to_owned(), "all".to_owned())].into(),
    };
    let preview = gas
        .preview_formula(&city, None, "worker", &selection("review"))
        .await
        .unwrap();
    assert_eq!(preview.steps[0].title, "Read all");
    assert!(preview.is_old_format);
    let problem = gas
        .preview_formula(&city, None, "worker", &selection("from-pack"))
        .await;
    assert!(problem.unwrap_err().contains("is required"));

    let runs = gas.formula_runs(&city, Some("alpha"), "review").await;
    let runs = runs.unwrap();
    assert_eq!((runs.total, runs.truncated), (4, true));
    assert_eq!(runs.runs[0].bead.id, "al-5");
    assert_eq!(runs.runs[0].formula.as_deref(), Some("review"));

    gas.delete_formula(&city, "draft").await.unwrap();
    assert!(gas.delete_formula(&city, "../city").await.is_err());
    let changes = server.changes.lock().unwrap();
    let last = &changes.last().unwrap().0;
    assert_eq!(last, "/v0/city/demo-city/formulas/draft");
    let tried = &changes[2].1;
    assert_eq!(tried["scope_ref"], "demo-city");
    assert_eq!(tried["vars"]["scope"], "all");
}

#[cfg(unix)]
#[tokio::test]
async fn a_convoy_shows_its_settings_and_its_unassigned_issues() {
    let mut routes = running_city();
    routes.push((
        "/v0/city/demo-city/convoy/al-c1",
        200,
        r#"{"convoy":{"id":"al-c1","title":"Login","labels":["owned"],"metadata":{"convoy.owner":"mayor","convoy.merge":"mr","target":"feat/login"}},
            "children":[],"progress":{"total":0,"closed":0}}"#
            .into(),
    ));
    let (machine, _server) = live_machine(routes).await;
    write_program(
        &machine.root.join("gc"),
        r#"#!/bin/sh
[ "$1" = version ] && { echo '{"version":"1.5.3"}'; exit 0; }
shift 2
case "$*" in
  "convoy stranded") printf 'CONVOY  ISSUE  TITLE\nal-c1   al-7   Fix  login\ndc-c2   dc-8\n';;
  "costs") echo 'no usage file' >&2; exit 1;;
  *) echo "unexpected: $*" >&2; exit 9;;
esac
"#,
    );
    let (gas, city) = (machine.gas_city(), machine.city());
    let convoy = gas.convoy(&city, "al-c1", false).await.unwrap();
    assert!(convoy.owned);
    assert_eq!(convoy.owner.as_deref(), Some("mayor"));
    assert_eq!(convoy.merge.as_deref(), Some("mr"));
    assert_eq!(convoy.target.as_deref(), Some("feat/login"));
    assert_eq!(convoy.notify, None);

    let stranded = gas.stranded(&city).await.unwrap().issues;
    let short: Vec<_> = stranded
        .iter()
        .map(|row| {
            let title = row.issue.title.as_deref();
            (row.convoy.id.as_str(), row.issue.id.as_str(), title)
        })
        .collect();
    assert_eq!(
        short,
        [
            ("al-c1", "al-7", Some("Fix  login")),
            ("dc-c2", "dc-8", None)
        ]
    );
    assert_eq!(stranded[0].issue.rig.as_deref(), Some("alpha"));

    let costs = gas.run_costs(&city).await.unwrap();
    assert!(costs.info.partial && costs.runs.is_empty());
}

#[tokio::test]
async fn formula_dispatch_checks_the_current_rig_before_attaching() {
    let mut routes = running_city();
    routes.extend([
        (
            "/v0/city/demo-city/formulas?scope_kind=rig&scope_ref=alpha",
            200,
            r#"{"items":[{"name":"review","var_defs":[{"name":"scope","required":true}]}]}"#.into(),
        ),
        (
            "/v0/city/demo-city/sling",
            200,
            r#"{"status":"slung","mode":"attached","attached_bead_id":"al-1","formula":"review"}"#
                .into(),
        ),
    ]);
    let (machine, server) = live_machine(routes).await;
    let (gas, city, project) = (machine.gas_city(), machine.city(), machine.path("alpha"));
    let now = issues(&serde_json::json!([
        {"id":"al-1","title":"One","status":"open","issue_type":"task","priority":2}
    ]));
    let mut formula = formulas::CityFormulaSelection {
        name: "review".into(),
        vars: Default::default(),
    };
    for valid in [false, true] {
        if valid {
            formula.vars.insert("scope".into(), "all".into());
        }
        let route = dispatch::IssueRoute {
            project_path: &project,
            city_path: &city,
            target: "alpha/worker",
            issue_id: "al-1",
            formula: Some(&formula),
        };
        let result = gas.route_issue(route, &now, 0.0).await;
        if valid {
            assert_eq!(result.unwrap().outcome, SendOutcome::Sent);
        } else {
            assert!(result.unwrap_err().contains("scope"));
            assert!(server.changes.lock().unwrap().is_empty());
        }
    }
    let changes = server.changes.lock().unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].1["attached_bead_id"], "al-1");
    assert_eq!(changes[0].1["vars"]["scope"], "all");
}

#[tokio::test]
async fn issues_go_to_an_agent_of_their_own_project() {
    let (machine, server) = live_machine(receiving_city()).await;
    let (gas, city, project) = (machine.gas_city(), machine.city(), machine.path("alpha"));
    let found = gas.dispatch_targets(&project, &city).await.unwrap();
    assert_eq!(found.rig.as_deref(), Some("alpha"));
    assert!(!found.city_suspended && !found.rig_suspended);
    assert_eq!(found.targets.len(), 1);
    assert_eq!(
        (found.targets[0].running, found.targets[0].max),
        (2, Some(2))
    );
    assert_eq!(
        found.targets[0].provider.as_deref(),
        Some("Fake non-AI provider")
    );
    assert!(server.changes.lock().unwrap().is_empty());

    let ids = ["al-1".to_owned(), "al-2".to_owned()];
    let convoy = gas
        .create_convoy(&project, &city, " Map polish ", &ids)
        .await;
    assert_eq!(convoy.as_deref(), Ok("al-gf4"));
    let now = issues(&serde_json::json!([
        {"id": "al-1", "title": "One", "status": "open", "issue_type": "task", "priority": 2},
        {"id": "al-2", "title": "Two", "status": "closed", "issue_type": "task", "priority": 2}]));
    let send = |target: &'static str, id: &'static str| {
        let (gas, project, city, now) = (&gas, &project, &city, &now);
        async move { gas.send_issue(project, city, target, id, now, 0.0).await }
    };
    let sent = send("alpha/worker", "al-1").await.unwrap();
    assert_eq!(sent.outcome, SendOutcome::Sent);
    // Closed since the preview.
    let late = send("alpha/worker", "al-2").await.unwrap();
    assert_eq!(
        (late.outcome, late.reason),
        (SendOutcome::LeftOut, Some(LeftOutReason::Closed))
    );
    assert!(send("beta/reviewer", "al-1").await.is_err());
    assert!(send("mayor", "al-1").await.is_err());
    assert!(send("--force", "al-1").await.is_err());
    assert_eq!(
        *server.changes.lock().unwrap(),
        [
            (
                "/v0/city/demo-city/convoys".to_owned(),
                serde_json::json!({"title": "Map polish", "rig": "alpha", "items": ids})
            ),
            (
                "/v0/city/demo-city/sling".to_owned(),
                serde_json::json!({"target": "alpha/worker", "bead": "al-1", "no_convoy": true})
            ),
        ]
    );
}

#[tokio::test]
async fn a_refusal_and_an_unknown_result_are_told_apart() {
    for (status, outcome) in [(400, SendOutcome::Refused), (500, SendOutcome::Unsure)] {
        let mut routes = receiving_city();
        routes.retain(|(path, ..)| !path.ends_with("/sling"));
        routes.push((
            "/v0/city/demo-city/sling",
            status,
            r#"{"detail":"bead \"al-1\" not found in store rig:alpha"}"#.into(),
        ));
        let (machine, _server) = live_machine(routes).await;
        let now = issues(&serde_json::json!([
            {"id": "al-1", "title": "One", "status": "open", "issue_type": "task", "priority": 2}]));
        let (project, city) = (machine.path("alpha"), machine.city());
        let result = machine
            .gas_city()
            .send_issue(&project, &city, "alpha/worker", "al-1", &now, 0.0)
            .await
            .unwrap();
        assert_eq!(result.outcome, outcome);
        assert!(result.message.unwrap().contains("not found in store"));
    }
}

#[tokio::test]
async fn nothing_is_sent_to_a_city_that_does_not_run_or_does_not_have_the_project() {
    let machine = Machine::new(1, true);
    let (gas, city, project) = (machine.gas_city(), machine.city(), machine.path("alpha"));
    let found = gas.dispatch_targets(&project, &city).await.unwrap();
    assert!(found.targets.is_empty() && found.info.state != CityState::Running);
    let ids = ["al-1".to_owned()];
    assert!(gas
        .create_convoy(&project, &city, "Map", &ids)
        .await
        .is_err());
    let elsewhere = machine.path("home");
    let refused = gas.dispatch_targets(&elsewhere, &city).await.unwrap_err();
    assert!(refused.contains("not part of the city"), "{refused}");
}

fn session_city() -> Routes {
    let mut routes = running_city();
    let ok = || r#"{"status":"ok"}"#.to_owned();
    routes.extend([
        (
            "/v0/city/demo-city/session/s-1",
            200,
            r#"{"id":"s-1","template":"alpha/worker","title":"alpha/worker-1","state":"active","running":true,
                "last_output":"\u001b[32mdone\u001b[0m   \n> ","model":"demo-model","activity":"in-turn",
                "options":{"effort":"max","permission_mode":"unrestricted"}}"#
                .into(),
        ),
        (
            "/v0/city/demo-city/session/s-1/transcript",
            200,
            r#"{"turns":[{"role":"user","text":"\u0015List the bugs","timestamp":"2026-12-23T07:31:24Z"},
                {"role":"assistant","text":"There are two."}]}"#
                .into(),
        ),
        ("/v0/city/demo-city/session/s-1/submit", 202, ok()),
        (
            "/v0/city/demo-city/session/s-2",
            200,
            r#"{"id":"s-2","state":"active"}"#.into(),
        ),
        (
            "/v0/city/demo-city/session/s-2/submit",
            409,
            r#"{"detail":"pending_interaction: session has a pending interaction"}"#.into(),
        ),
        (
            "/v0/city/demo-city/session/s-3",
            200,
            r#"{"id":"s-3","state":"closed"}"#.into(),
        ),
        ("/v0/city/demo-city/session/s-1/suspend", 200, ok()),
        ("/v0/city/demo-city/agent/alpha/worker/suspend", 200, ok()),
        ("/v0/city/demo-city/rig/alpha/resume", 200, ok()),
        ("/v0/city/demo-city", 200, ok()),
    ]);
    routes
}

#[tokio::test]
async fn a_session_can_be_read_without_touching_it() {
    let (machine, server) = live_machine(session_city()).await;
    let gas = machine.gas_city();
    let look = gas
        .look_at_session(&machine.city(), "s-1", 1)
        .await
        .unwrap();
    assert_eq!(look.screen.as_deref(), Some("done\n>"));
    assert_eq!(look.turns[0].text, "List the bugs");
    assert_eq!(look.turns[1].role, "assistant");
    assert_eq!(look.permission_mode.as_deref(), Some("unrestricted"));
    assert_eq!(
        (look.is_busy, look.session.agent.as_deref()),
        (Some(true), Some("alpha/worker"))
    );
    assert!(look.problems.is_empty());
    // A conversation that cannot be read does not hide the screen.
    let partial = gas
        .look_at_session(&machine.city(), "s-2", 1)
        .await
        .unwrap();
    assert_eq!((partial.turns.len(), partial.problems.len()), (0, 1));
    assert!(gas.look_at_session(&machine.city(), "..", 1).await.is_err());
    assert!(server.changes.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_message_reaches_only_a_session_that_can_read_it() {
    let (machine, server) = live_machine(session_city()).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let write = |id, interrupt| gas.write_to_session(&city, id, "Try again", interrupt);
    assert_eq!(write("s-1", false).await, Ok(WriteOutcome::Sent));
    assert_eq!(write("s-1", true).await, Ok(WriteOutcome::Sent));
    assert_eq!(write("s-2", false).await, Ok(WriteOutcome::HasQuestion));
    assert_eq!(write("s-3", false).await, Ok(WriteOutcome::Closed));
    assert!(gas
        .write_to_session(&city, "s-1", "  ", false)
        .await
        .is_err());
    let intents: Vec<_> = server
        .changes
        .lock()
        .unwrap()
        .iter()
        .map(|(path, body)| (path.contains("s-1"), body["intent"].clone()))
        .collect();
    assert_eq!(
        intents,
        [
            (true, "default".into()),
            (true, "interrupt_now".into()),
            (false, "default".into())
        ]
    );
}

#[tokio::test]
async fn each_control_changes_its_own_part_of_the_city() {
    let (machine, server) = live_machine(session_city()).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    for change in [
        CityChange::PauseCity,
        CityChange::ResumeRig {
            name: "alpha".into(),
        },
        CityChange::PauseAgent {
            name: "alpha/worker".into(),
        },
        CityChange::SleepSession { id: "s-1".into() },
    ] {
        gas.change_city(&city, &change).await.unwrap();
    }
    let paths: Vec<_> = server.changes.lock().unwrap().clone();
    let base = "/v0/city/demo-city";
    assert_eq!(
        paths,
        [
            (base.to_owned(), serde_json::json!({"suspended": true})),
            (format!("{base}/rig/alpha/resume"), Value::Null),
            (format!("{base}/agent/alpha/worker/suspend"), Value::Null),
            (format!("{base}/session/s-1/suspend"), Value::Null),
        ]
    );
    let unknown = CityChange::PauseAgent {
        name: "alpha/ghost".into(),
    };
    assert!(gas.change_city(&city, &unknown).await.is_err());
}

#[cfg(unix)]
#[tokio::test]
async fn a_city_is_started_and_stopped_with_gc_in_its_folder() {
    let machine = Machine::new(1, true);
    let program = |answer: &str| {
        write_program(
            &machine.root.join("gc"),
            format!(
                r#"#!/bin/sh
echo "$PWD $*" >> '{log}'
case "$*" in
  "version --json") echo '{{"version":"1.5.3"}}';;
  "start --json"|"stop --json") {answer};;
  *) exit 1;;
esac
"#,
                log = machine.path("gc.log")
            ),
        );
    };
    program(r#"echo '{"ok":true}'"#);
    let gas = machine.gas_city();
    gas.power_city(&machine.city(), true).await.unwrap();
    let started = format!("{} start --json", machine.city());
    assert!(
        machine.gc_calls().contains(&started),
        "{:?}",
        machine.gc_calls()
    );
    program("echo 'gc start: port 8372 is in use' >&2; exit 1");
    let refused = gas.power_city(&machine.city(), true).await.unwrap_err();
    assert!(refused.contains("port 8372 is in use"), "{refused}");
    assert!(gas.power_city(&machine.path("alpha"), true).await.is_err());
}

/// The supervisor is asked anew, although it was asked a moment ago.
#[cfg(unix)]
#[tokio::test]
async fn a_stopped_city_is_not_shown_as_running() {
    let (machine, server) = live_machine(running_city()).await;
    write_program(
        &machine.root.join("gc"),
        "#!/bin/sh\ncase \"$1\" in version) echo '{\"version\":\"1.5.3\"}';; stop) echo '{\"ok\":true}';; *) exit 1;; esac\n",
    );
    let (gas, city) = (machine.gas_city(), machine.city());
    let before = gas.overview(&city, false).await.unwrap().info.state;
    assert_eq!(before, CityState::Running);
    *server.city_stopped.lock().unwrap() = true;
    gas.power_city(&city, false).await.unwrap();
    let after = gas.overview(&city, false).await.unwrap().info.state;
    assert_eq!(after, CityState::Stopped);
}

const ORDER_OFF: &str = "\n[[orders.overrides]]\nname = \"digest\"\nenabled = false\n";

#[tokio::test]
async fn an_order_that_is_off_stays_in_the_list() {
    let mut routes = running_city();
    let digest = r#"{"name":"digest","type":"formula","formula":"digest","trigger":"cron","schedule":"0 7 * * *","enabled":false}"#;
    routes.push(("/v0/city/demo-city/order/digest", 200, digest.into()));
    let (machine, server) = live_machine(routes).await;
    let config = fs::read_to_string(machine.root.join("town/city.toml")).unwrap();
    machine.write("town/city.toml", &(config + ORDER_OFF));
    let gas = machine.gas_city();
    let find = |orders: CityOrders| orders.orders.into_iter().find(|o| o.name == "digest");
    let digest = find(gas.orders(&machine.city(), false).await.unwrap()).unwrap();
    assert!(!digest.enabled);
    assert_eq!(digest.when.as_deref(), Some("0 7 * * *"));
    let enable = CityChange::EnableOrder {
        name: "digest".into(),
    };
    // The fake has no route for it, but shows what was asked.
    gas.change_city(&machine.city(), &enable).await.unwrap_err();
    let changes = server.changes.lock().unwrap().clone();
    assert_eq!(changes[0].0, "/v0/city/demo-city/order/digest/enable");
}

#[cfg(unix)]
#[tokio::test]
async fn an_order_runs_by_hand_and_says_what_came_of_it() {
    let (machine, _server) = live_machine(running_city()).await;
    write_program(
        &machine.root.join("gc"),
        r#"#!/bin/sh
[ "$1" = version ] && { echo '{"version":"1.5.3"}'; exit 0; }
shift 2
case "$*" in
  "order run tidy") echo 'tidied 3 days';;
  "order run digest --rig alpha --json") echo '{"action":"formula","wisp_id":"al-1","routed_to":"alpha/worker"}';;
  "order run greet --var place=the port --var who=Ada") echo 'hello Ada';;
  "order show greet --json --rig alpha") echo '{"order":{"name":"greet","source":"'"$(dirname "$0")"'/town/orders/greet.toml"}}';;
  "order show lost --json") echo '{"order":{"name":"lost","source":"/missing/lost.toml"}}';;
  "order run broken") echo 'gc order run: exec failed: exit status 3' >&2; echo 'cannot reach the depot' >&2; exit 1;;
  *) echo "unexpected: $*" >&2; exit 9;;
esac
"#,
    );
    machine.write(
        "town/orders/greet.toml",
        "[order]\nexec = \"echo hello $who\"\n[order.params.place]\n[order.params.who]\nrequired = true\n",
    );
    let (gas, city) = (machine.gas_city(), machine.city());
    let none = std::collections::BTreeMap::new();
    let script = gas.run_order(&city, "tidy", None, false, &none).await;
    let script = script.unwrap();
    assert_eq!(script.output.as_deref(), Some("tidied 3 days"));
    let formula = gas
        .run_order(&city, "digest", Some("alpha"), true, &none)
        .await;
    let formula = formula.unwrap();
    assert_eq!(formula.run.unwrap().id, "al-1");
    assert_eq!(formula.agent.as_deref(), Some("alpha/worker"));
    let failure = gas.run_order(&city, "broken", None, false, &none).await;
    assert!(failure.unwrap_err().contains("cannot reach the depot"));
    let option = gas.run_order(&city, "--help", None, false, &none).await;
    assert!(option.unwrap_err().contains("invalid name"));

    let declared = gas.order_arguments(&city, "greet", Some("alpha")).await;
    let declared: Vec<_> = declared
        .unwrap()
        .into_iter()
        .map(|argument| (argument.name, argument.required))
        .collect();
    assert_eq!(declared, [("who".into(), true), ("place".into(), false)]);
    let lost = gas.order_arguments(&city, "lost", None).await;
    assert!(lost.unwrap_err().contains("not found"));
    let given = [("who", "Ada"), ("place", "the port")];
    let given = given.map(|(name, value)| (name.to_owned(), value.to_owned()));
    let given = given.into();
    let greeting = gas.run_order(&city, "greet", None, false, &given).await;
    assert_eq!(greeting.unwrap().output.as_deref(), Some("hello Ada"));
}

#[cfg(unix)]
#[tokio::test]
async fn ended_loops_say_why_and_waits_name_their_issues() {
    let mut routes = running_city();
    routes.insert(
        0,
        (
        "/v0/city/demo-city/beads?type=convergence&all=true&limit=200",
        200,
        r#"{"items":[
            {"id":"dc-1","updated_at":"2026-12-24T10:00:00Z","metadata":{"convergence.terminal_reason":"no_convergence"}},
            {"id":"al-2","updated_at":"2026-12-24T09:00:00Z","metadata":{"convergence.terminal_reason":"","convergence.retry_source":"dc-1"}}
        ]}"#
        .into(),
    ));
    let (machine, _server) = live_machine(routes).await;
    write_program(
        &machine.root.join("gc"),
        r#"#!/bin/sh
[ "$1" = version ] && { echo '{"version":"1.5.3"}'; exit 0; }
shift 2
case "$*" in
  "converge list --all-rigs --all --json") echo '{"entries":[
    {"id":"dc-1","state":"terminated","iteration":"5/5","gate":"condition","formula":"check","target":"worker","rig":"","title":"Tidy"},
    {"id":"al-2","state":"active","iteration":"1/5","gate":"manual","formula":"check","target":"alpha/worker","rig":"alpha","title":"Retry of dc-1"},
    {"id":"dc-3","state":"waiting_manual","iteration":"2/5","title":"Decide"}]}';;
  "wait list --json") echo '{"waits":[
    {"id":"w1","state":"canceled","session_name":"worker-1","dep_ids":["al-9"],"dep_mode":"all","created_at":"2026-12-24T11:00:00Z"},
    {"id":"w2","state":"pending","session_id":"s2","dep_ids":["al-7","dc-8"],"dep_mode":"any","note":"go on","created_at":"2026-12-24T10:00:00Z"}]}';;
  *) echo "unexpected: $*" >&2; exit 9;;
esac
"#,
    );
    let (gas, city) = (machine.gas_city(), machine.city());
    let loops = gas.loops(&city).await.unwrap().loops;
    let short: Vec<_> = loops
        .iter()
        .map(|row| (row.bead.id.as_str(), row.reason.as_deref()))
        .collect();
    assert_eq!(
        short,
        [
            ("dc-3", None),
            ("al-2", None),
            ("dc-1", Some("no_convergence"))
        ]
    );
    assert_eq!(loops[1].rig.as_deref(), Some("alpha"));
    assert_eq!(loops[1].retry_of.as_deref(), Some("dc-1"));
    assert_eq!(loops[1].bead.project_path, Some(machine.path("alpha")));

    let waits = gas.waits(&city).await.unwrap().waits;
    let issues: Vec<_> = waits[0].issues.iter().map(|bead| &bead.id).collect();
    assert_eq!((waits[0].id.as_str(), waits[0].any), ("w2", true));
    assert_eq!(issues, ["al-7", "dc-8"]);
    assert_eq!(waits[1].state, "canceled");
}

#[tokio::test]
async fn a_run_shows_its_steps_and_can_be_cancelled_once() {
    let mut routes = running_city();
    routes.extend([
        (
            "/v0/city/demo-city/runs/al-9",
            200,
            r#"{"run_id":"al-9","formula":"ship","title":"Night tides","status":"active","target":"alpha/worker"}"#.into(),
        ),
        (
            "/v0/city/demo-city/runs/al-9/steps",
            200,
            r#"{"steps":[{"id":"al-9a","title":"Design","status":"completed","assignee":"s-1"},
                {"id":"al-9b","title":"Build","status":"pending"}]}"#
                .into(),
        ),
        (
            "/v0/city/demo-city/runs/al-9/cancel",
            409,
            r#"{"detail":"run al-9 is already terminal; nothing to cancel"}"#.into(),
        ),
    ]);
    let (machine, _server) = live_machine(routes).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let look = gas.look_at_run(&city, "al-9").await.unwrap();
    assert_eq!(look.run.status, "active");
    let steps: Vec<_> = look
        .steps
        .iter()
        .map(|step| (step.bead.title.as_deref().unwrap(), step.status.as_str()))
        .collect();
    assert_eq!(steps, [("Design", "completed"), ("Build", "pending")]);
    let cancel = CityChange::CancelRun { id: "al-9".into() };
    let refused = gas.change_city(&city, &cancel).await.unwrap_err();
    assert!(refused.contains("already terminal"), "{refused}");
}

#[tokio::test]
async fn city_reports_are_scoped_and_changes_are_not_retried() {
    let (machine,server)=live_machine(vec![
        ("/health",200,api!("health.json")),
        ("/v0/city/demo-city/services",200,r#"{"items":[{"service_name":"chat","state":"ready"}],"partial":true,"partial_errors":["one store offline"]}"#.into()),
        ("/v0/city/demo-city/convoy/c1/add",200,"{}".into()),
        ("/v0/city/demo-city/service/chat/restart",500,"{}".into()),
    ]).await;
    let gas = machine.gas_city();
    let path = machine.city();
    let report = gas.report(&path, CityReport::Services, "").await.unwrap();
    assert!(report.info.partial);
    assert_eq!(report.rows.len(), 1);
    assert!(gas.report(&path, CityReport::Readiness, "").await.is_err());
    assert!(gas
        .operate(&path, CityOperation::CloseConvoy, "..", "")
        .await
        .is_err());
    gas.operate(&path, CityOperation::AddItem, "c1", "issue-1")
        .await
        .unwrap();
    assert!(gas
        .operate(&path, CityOperation::RestartService, "chat", "")
        .await
        .is_err());
    let changes = server.changes.lock().unwrap();
    assert_eq!(changes.len(), 2);
    assert_eq!(changes[0].1, serde_json::json!({"items":["issue-1"]}));
}

fn new_session(alias: &str) -> NewSession {
    NewSession {
        source: SessionSource::Agent,
        name: "alpha/worker".into(),
        alias: alias.into(),
        title: "  Look at the login ".into(),
        message: String::new(),
        options: Default::default(),
    }
}

/// Recorded from gc 1.5.3, which accepts the request first and reports the result as an event.
fn starting_city(request: &str) -> Routes {
    let mut routes = vec![
        (
            "/v0/city/demo-city/sessions",
            202,
            format!(r#"{{"status":"accepted","request_id":"{request}","event_cursor":"32"}}"#),
        ),
        (
            "/v0/city/demo-city/events?type=request.failed&since=5m&limit=50",
            200,
            r#"{"items":[{"seq":47,"type":"request.failed","payload":{"request_id":"req-taken","operation":"session.create","error_code":"create_failed","error_message":"session alias already exists: \"sky\" already belongs to s-1"}}],"total":1}"#.into(),
        ),
        (
            "/v0/city/demo-city/events?type=request.result.session.create&since=5m&limit=50",
            200,
            r#"{"items":[{"seq":55,"type":"request.result.session.create","subject":"s-9","payload":{"request_id":"req-new","session":{"id":"s-9","kind":"agent","template":"alpha/worker","state":"active","title":"Look at the login","alias":"alpha/sky","provider":"claude","display_name":"Claude Code","session_name":"s-s-9","running":false}}}],"total":1}"#.into(),
        ),
    ];
    routes.extend(running_city());
    routes
}

#[tokio::test]
async fn a_session_is_started_from_an_agent_and_a_late_refusal_is_reported() {
    let (machine, server) = live_machine(starting_city("req-new")).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let started = gas.start_session(&city, &new_session("sky")).await.unwrap();
    assert_eq!(started.unwrap().id, "s-9");
    // Without `kind`, gc 1.5.3 refuses every request.
    assert_eq!(
        server.changes.lock().unwrap()[0].1,
        serde_json::json!({"kind":"agent","name":"alpha/worker","alias":"sky","title":"Look at the login"})
    );
    let mut bad = new_session("two\nlines");
    assert!(gas.start_session(&city, &bad).await.is_err());
    bad = new_session("");
    bad.name = "../other".into();
    assert!(gas.start_session(&city, &bad).await.is_err());
    assert_eq!(server.changes.lock().unwrap().len(), 1);

    let (machine, _server) = live_machine(starting_city("req-taken")).await;
    let refused = machine
        .gas_city()
        .start_session(&machine.city(), &new_session("sky"))
        .await
        .unwrap_err();
    assert!(refused.contains("already belongs"), "{refused}");
}

#[tokio::test]
async fn providers_come_with_their_start_settings() {
    let mut routes = running_city();
    routes.insert(0, (
        "/v0/city/demo-city/providers/public",
        200,
        r#"{"items":[{"name":"claude","display_name":"Claude Code","builtin":true,"city_level":true,
            "options_schema":[{"key":"permission_mode","label":"Permission Mode","default":"auto-edit","choices":[{"value":"auto-edit","label":"Edit automatically"},{"value":"unrestricted","label":"Bypass permissions"}]},
              {"key":"effort","label":"Effort","default":"max","choices":[{"value":"","label":"Default"},{"value":"max","label":"Max"}]}],
            "effective_defaults":{"permission_mode":"unrestricted","effort":""}},
          {"name":"own","builtin":false,"city_level":true}]}"#
            .into(),
    ));
    let (machine, _server) = live_machine(routes).await;
    let found = machine.gas_city().providers(&machine.city()).await.unwrap();
    let options = &found.providers[0].options;
    assert_eq!(
        (options[0].value.as_str(), options[0].choices.len()),
        ("unrestricted", 2)
    );
    assert_eq!(options[1].value, "", "the city has chosen the empty value");
    assert_eq!(found.providers[1].display_name, "own");
}

/// Puts the answers of one test before the recorded city, which has the same paths.
fn city_with(own: Routes) -> Routes {
    own.into_iter().chain(running_city()).collect()
}

#[tokio::test]
async fn providers_say_whether_they_can_start_and_keep_checked_defaults() {
    let providers = r#"{"items":[{"name":"claude","display_name":"Claude Code","builtin":true,"city_level":false,
        "options_schema":[{"key":"effort","label":"Effort","default":"max","choices":[{"value":"low","label":"Low"},{"value":"max","label":"Max"}]}]}]}"#;
    let (machine, server) = live_machine(city_with(vec![
        (
            "/v0/city/demo-city/provider-readiness",
            200,
            r#"{"providers":{
            "zcode":{"display_name":"ZCode","status":"not_installed"},
            "codex":{"display_name":"Codex","status":"needs_auth"},
            "claude":{"display_name":"Claude Code","status":"configured"},
            "pi":{"display_name":"Pi","status":"probe_error","detail":"timed out"}}}"#
                .into(),
        ),
        ("/v0/city/demo-city/providers/public", 200, providers.into()),
        // What gc 1.5.3 answers for a provider that is not in city.toml.
        (
            "/v0/city/demo-city/provider/claude",
            409,
            r#"{"status":409,"detail":"provider claude is builtin"}"#.into(),
        ),
        ("/v0/city/demo-city/providers", 201, "{}".into()),
    ]))
    .await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let checks = gas.check_providers(&city, true).await.unwrap();
    let states: Vec<_> = checks
        .iter()
        .map(|check| (check.name.as_str(), check.state))
        .collect();
    assert_eq!(
        states,
        [
            ("claude", ProviderState::Ready),
            ("codex", ProviderState::NeedsSignIn),
            ("pi", ProviderState::Unknown),
            ("zcode", ProviderState::NotInstalled),
        ]
    );
    assert_eq!(checks[1].sign_in.as_deref(), Some("codex login"));
    let asked = server.requests.lock().unwrap().join("\n");
    assert!(asked.contains("fresh=true"), "{asked}");

    let values = |value: &str| [("effort".to_owned(), value.to_owned())].into();
    let wrong = gas
        .set_provider_defaults(&city, "claude", &values("huge"))
        .await
        .unwrap_err();
    assert!(wrong.contains("no choice"), "{wrong}");
    gas.set_provider_defaults(&city, "claude", &values("low"))
        .await
        .unwrap();
    let changes = server.changes.lock().unwrap();
    assert_eq!(
        changes[0].1,
        serde_json::json!({"option_defaults":{"effort":"low"}})
    );
    assert_eq!(
        changes[1].1,
        serde_json::json!({"name":"claude","base":"builtin:claude","option_defaults":{"effort":"low"}})
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_new_agent_stays_paused_until_its_settings_are_saved() {
    let (machine, server) = live_machine(city_with(vec![(
        "/v0/city/demo-city/agent/tester",
        200,
        "{}".into(),
    )]))
    .await;
    write_program(
        &machine.root.join("gc"),
        format!(
            r#"#!/bin/sh
echo "$*" >> '{log}'
[ "$1" = version ] && exec cat '{version}'
while [ $# -gt 0 ]; do
  [ "$1" = --prompt-template ] && cat "$2" >> '{prompt}'
  shift
done
echo '{{"ok":true}}'
"#,
            version = concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/tests/fixtures/gascity/cli/version.json"
            ),
            log = machine.path("gc.log"),
            prompt = machine.path("prompt"),
        ),
    );
    let (gas, city) = (machine.gas_city(), machine.city());
    let mut agent = NewAgent {
        name: "tester".into(),
        provider: "codex".into(),
        prompt: "Test every change.".into(),
        paused: false,
    };
    gas.create_agent(&city, &agent).await.unwrap();
    let calls = machine.gc_calls();
    let call = calls
        .iter()
        .find(|call| call.contains("agent add"))
        .unwrap();
    assert!(call.contains("--name tester --suspended"), "{call}");
    assert_eq!(
        fs::read_to_string(machine.path("prompt")).unwrap(),
        "Test every change.\n"
    );
    assert_eq!(
        server.changes.lock().unwrap()[0].1,
        serde_json::json!({"suspended":false,"provider":"codex"})
    );
    agent.name = "alpha/tester".into();
    assert!(gas.create_agent(&city, &agent).await.is_err());
    agent.name = "--help".into();
    assert!(gas.create_agent(&city, &agent).await.is_err());
}

#[tokio::test]
async fn reminders_are_read_from_the_folder_of_a_city_that_is_off() {
    let machine = Machine::new(1, true);
    let (gas, city) = (machine.gas_city(), machine.city());
    assert!(gas.reminders(&city).await.unwrap().reminders.is_empty());
    fs::create_dir_all(machine.path("town/.gc/nudges")).unwrap();
    // The form that gc 1.5.3 writes.
    machine.write(
        "town/.gc/nudges/state.json",
        r#"{"pending":[{"id":"n1","agent":"mayor","session_id":"s-1","source":"session","message":"Read the mail","created_at":"2026-01-02T03:04:05Z","deliver_after":"2026-01-02T03:04:05Z","expires_at":"2026-01-03T03:04:05Z"}],
            "dead":[{"id":"n0","agent":"alpha/worker","message":"Stop","attempts":3,"last_error":"session not found"}]}"#,
    );
    let found = gas.reminders(&city).await.unwrap().reminders;
    assert_eq!(found[0].state, ReminderState::Failed);
    assert_eq!(found[0].problem.as_deref(), Some("session not found"));
    assert_eq!(
        (found[1].agent.as_str(), found[1].text.as_str()),
        ("mayor", "Read the mail")
    );
    machine.write("town/.gc/nudges/state.json", "{");
    assert!(gas.reminders(&city).await.is_err());
}

#[tokio::test]
async fn a_rig_is_copied_from_an_address_without_secrets() {
    let (machine, server) = live_machine(city_with(vec![
        ("/v0/city/demo-city/rigs", 202, r#"{"status":"accepted","request_id":"req-1"}"#.into()),
        (
            "/v0/city/demo-city/events?type=request.failed&since=5m&limit=50",
            200,
            r#"{"items":[{"seq":1,"type":"request.failed","payload":{"request_id":"req-1","error_message":"clone failed: repository not found"}}]}"#.into(),
        ),
    ])).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let mut rig = RigClone {
        name: "web".into(),
        address: "https://me:secret@example.org/web.git".into(),
        prefix: "w".into(),
        branch: String::new(),
    };
    for address in [
        "https://me:secret@example.org/web.git",
        "http://example.org/web.git",
        "file:///srv/web",
        "git@example.org:web.git",
    ] {
        rig.address = address.into();
        assert!(gas.clone_rig(&city, &rig).await.is_err(), "{address}");
    }
    assert!(server.changes.lock().unwrap().is_empty());
    rig.address = "https://example.org/web.git".into();
    let refused = gas.clone_rig(&city, &rig).await.unwrap_err();
    assert!(refused.contains("repository not found"), "{refused}");
    assert_eq!(
        server.changes.lock().unwrap()[0].1,
        serde_json::json!({"name":"web","git_url":"https://example.org/web.git","prefix":"w"})
    );
}

#[tokio::test]
async fn a_rig_can_change_its_prefix_and_its_folder() {
    let (machine, server) = live_machine(city_with(vec![(
        "/v0/city/demo-city/rig/alpha",
        200,
        "{}".into(),
    )]))
    .await;
    let (gas, city) = (machine.gas_city(), machine.city());
    for (action, value) in [
        (CityOperation::ChangePrefix, "a b"),
        (CityOperation::ChangePrefix, "-a"),
        (CityOperation::MoveRig, "alpha"),
        (CityOperation::MoveRig, "/no/such/folder"),
    ] {
        assert!(gas.operate(&city, action, "alpha", value).await.is_err());
    }
    assert!(server.changes.lock().unwrap().is_empty());
    let folder = machine.path("alpha");
    gas.operate(&city, CityOperation::ChangePrefix, "alpha", "web")
        .await
        .unwrap();
    gas.operate(&city, CityOperation::MoveRig, "alpha", &folder)
        .await
        .unwrap();
    let changes = server.changes.lock().unwrap();
    assert_eq!(changes[0].1, serde_json::json!({"prefix":"web"}));
    assert_eq!(changes[1].1, serde_json::json!({"path":folder}));
}

#[tokio::test]
async fn the_helpers_of_a_session_can_be_read() {
    let (machine, _server) = live_machine(city_with(vec![
        ("/v0/city/demo-city/session/s-1/agents", 200, r#"{"agents":[{"agent_id":"agent-a1"}]}"#.into()),
        ("/v0/city/demo-city/session/s-1/agents/agent-a1", 200, r#"{"messages":[
            {"type":"user","timestamp":"2026-01-02T03:04:05Z","message":{"role":"user","content":"Find the template"}},
            {"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Found it"},{"type":"tool_use","name":"Bash"}]}},
            {"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","name":"Bash"}]}}]}"#.into()),
    ])).await;
    let (gas, city) = (machine.gas_city(), machine.city());
    let helpers = gas.session_helpers(&city, "s-1").await.unwrap();
    assert_eq!(helpers, ["agent-a1"]);
    let said = gas.session_helper(&city, "s-1", &helpers[0]).await.unwrap();
    let texts: Vec<_> = said.iter().map(|turn| turn.text.as_str()).collect();
    assert_eq!(texts, ["Find the template", "Found it"]);
    assert!(gas.session_helper(&city, "s-1", "..").await.is_err());
}

#[tokio::test]
async fn the_events_of_all_cities_name_their_city() {
    let (machine, _server) = live_machine(city_with(vec![(
        "/v0/events",
        200,
        r#"{"items":[
            {"seq":7,"type":"session.woke","ts":"2026-01-02T03:04:05Z","actor":"gc","subject":"a","city":"demo-city"},
            {"seq":7,"type":"session.woke","ts":"2026-01-02T05:04:05+01:00","actor":"gc","subject":"b","city":"other"},
            {"seq":1,"type":"supervisor.started","ts":"2026-01-01T03:04:05Z","actor":"gc","city":"__supervisor__"}]}"#.into(),
    )]))
    .await;
    let events = machine
        .gas_city()
        .activity(&machine.city(), true, true)
        .await
        .unwrap()
        .events;
    let shown: Vec<_> = events
        .iter()
        .map(|event| (event.city.as_deref().unwrap(), event.key.as_str()))
        .collect();
    // 05:04 in the second zone is later than 03:04 in UTC.
    assert_eq!(
        shown,
        [
            ("other", "other 7"),
            ("demo-city", "demo-city 7"),
            ("Gas City", "Gas City 1")
        ]
    );
}
