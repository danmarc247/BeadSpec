//! Two connections to one project in server mode, as from the app and its MCP server.
//! Opt-in, because it needs a real bd and dolt:
//!   BEADSPEC_TEST_BD=$(which bd) cargo test --test shared_server -- --ignored
mod common;
use common::{Mode, Project};

fn proxy(project: &Project) -> sysinfo::Pid {
    let record = std::fs::read(project.dir.path().join(".beads/dolt/proxy.pid")).unwrap();
    let record: serde_json::Value = serde_json::from_slice(&record).unwrap();
    sysinfo::Pid::from_u32(record["pid"].as_u64().unwrap() as u32)
}

fn runs(pid: sysinfo::Pid) -> bool {
    let mut system = sysinfo::System::new().unwrap();
    system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    system
        .process(pid)
        .is_some_and(|process| process.status() != sysinfo::ProcessStatus::Zombie)
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn closing_one_connection_leaves_the_other_its_database() {
    let project = Project::new(Mode::ServerHttp);
    let id = project.create("Shared");
    let first = project.connect().await;
    let second = project.connect().await;
    let proxy = proxy(&project);

    // The first one started the proxy that both use.
    first.stop().await;
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    assert!(runs(proxy));
    second.get_issue(&id).await.unwrap();

    second.stop().await;
    for _ in 0..50 {
        if !runs(proxy) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    panic!("the proxy was left running after the last connection");
}
