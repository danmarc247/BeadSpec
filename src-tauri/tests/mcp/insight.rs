//! Gas City and GitNexus, with stand-ins that replay recorded answers.
use crate::client::{git, write, Client, Home};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures");

fn fixture(name: &str) -> String {
    std::fs::read_to_string(Path::new(FIXTURES).join(name)).unwrap()
}

fn install(home: &Home, name: &str, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    let path = write(&home.tools, name, script);
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// A stopped city whose `gc` logs what it is asked.
fn city(home: &Home) -> PathBuf {
    let city = home.project("town");
    let site = fixture("gascity/files/site.toml")
        .replace("/work/alpha", home.path().join("alpha").to_str().unwrap())
        .replace("/work/beta", home.path().join("beta").to_str().unwrap());
    write(&city, "city.toml", &fixture("gascity/files/city.toml"));
    write(&city, ".gc/site.toml", &site);
    std::fs::create_dir_all(home.path().join("alpha/.git")).unwrap();
    let log = home.path().join("gc.log");
    install(
        home,
        "gc",
        &format!(
            "#!/bin/sh\necho \"$*\" >> '{log}'\n[ \"$1\" = --city ] && shift 2\ncase \"$1 $2\" in\n\
             'version --json') cat '{FIXTURES}/gascity/cli/version.json';;\n\
             'supervisor status') cat '{FIXTURES}/gascity/cli/supervisor-status.json';;\n\
             *) echo '{{\"ok\":false}}'; exit 1;;\nesac\n",
            log = log.display(),
        ),
    );
    city
}

#[test]
fn a_city_is_shown_without_starting_it() {
    let home = Home::new();
    let city = city(&home);
    let mut client = home.start(&city, &[]);
    let answer = client.call("city_overview", json!({}));
    assert_eq!(answer["state"], "supervisor_off", "{answer}");
    assert_eq!(answer["partial"], true);
    let data = &answer["untrusted_data"];
    assert_eq!(data["info"]["city_name"], "demo-city");
    let log = std::fs::read_to_string(home.path().join("gc.log")).unwrap_or_default();
    for line in log.lines() {
        let harmless = line == "version --json" || line.starts_with("supervisor status");
        assert!(harmless, "asked gc for {line}");
    }

    let error = client.fail("city_overview", json!({"city": "../other"}));
    assert_eq!(error["code"], "not_found");
}

#[test]
fn a_rig_belongs_to_its_city() {
    let home = Home::new();
    let city = city(&home);
    let rig = home.path().join("alpha");
    let rig = rig.to_str().unwrap();
    // Cities that `gc` registered are found from their rigs.
    write(
        &home.path(),
        "gc/cities.toml",
        &format!(
            "[[cities]]\nname = 'demo-city'\npath = '{}'\n",
            city.display()
        ),
    );
    let mut client = home.start(&home.path(), &["--project", rig]);
    let answer = client.call("city_overview", json!({}));
    assert_eq!(answer["untrusted_data"]["info"]["city_name"], "demo-city");
}

fn indexed(home: &Home) -> PathBuf {
    let project = home.project("code-project");
    git(&project, &["init", "-q", "-b", "main"]);
    git(&project, &["commit", "-q", "--allow-empty", "-m", "first"]);
    let head = std::fs::read_to_string(project.join(".git/refs/heads/main")).unwrap();
    let mut meta: Value = serde_json::from_str(&fixture("gitnexus/meta.json")).unwrap();
    meta["lastCommit"] = head.trim().into();
    write(&project, ".gitnexus/gitnexus.json", &meta.to_string());
    write(&project, ".gitnexus/lbug", "");
    std::fs::create_dir(project.join(".fake")).unwrap();
    install(home, "gitnexus", &fixture("gitnexus/fake-gitnexus.sh"));
    project
}

fn answer(project: &Path, name: &str, fixture_name: &str) {
    write(project, &format!(".fake/{name}"), &fixture(fixture_name));
}

#[test]
fn impact_is_short_and_says_how_current_it_is() {
    let home = Home::new();
    let project = indexed(&home);
    answer(&project, "impact.1.out", "gitnexus/impact-upstream.json");
    answer(&project, "impact.2.out", "gitnexus/impact-downstream.json");
    let mut client: Client = home.start(&project, &[]);
    let found = client.call("code_impact", json!({"symbol": "run", "limit": 1}));
    assert_eq!(found["status"], "found", "{found}");
    assert_eq!(found["index_is_current"], true);
    for side in ["used_by", "uses"] {
        let steps = found["untrusted_data"][side]["by_distance"].as_array();
        for step in steps.into_iter().flatten() {
            assert!(step["symbols"].as_array().unwrap().len() <= 1, "{step}");
        }
    }
    assert!(found["untrusted_data"]["used_by"]["total"].is_u64());
}

#[test]
fn a_symbol_is_never_an_option() {
    let home = Home::new();
    let project = indexed(&home);
    let mut client = home.start(&project, &[]);
    client.fail("code_impact", json!({"symbol": "--help"}));
    let calls = std::fs::read_to_string(project.join(".fake/args")).unwrap_or_default();
    let option = calls.lines().position(|line| line == "--help");
    let end = calls.lines().position(|line| line == "--");
    assert!(option.is_none() || end < option, "{calls}");
}

#[test]
fn names_shared_by_several_symbols_are_listed() {
    let home = Home::new();
    let project = indexed(&home);
    answer(&project, "impact.out", "gitnexus/impact-ambiguous.json");
    let mut client = home.start(&project, &[]);
    let found = client.call("code_impact", json!({"symbol": "run"}));
    assert_eq!(found["status"], "ambiguous");
    let first = &found["untrusted_data"]["candidates"][0];
    assert!(first["symbol"]["id"].is_string(), "{found}");
}

#[test]
fn a_missing_program_is_explained() {
    let home = Home::new();
    let project = indexed(&home);
    // Only these folders, so that a GitNexus on this computer is not found.
    let bin = home.path().join("bin");
    std::fs::create_dir(&bin).unwrap();
    let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec-mcp"));
    home.isolate(&mut command);
    let mut client = Client::start(command.env("PATH", bin).current_dir(&project));
    let error = client.fail("code_impact", json!({"symbol": "run"}));
    assert_eq!(error["code"], "tool_missing", "{error}");
}

/// "Git & Code Views" is one switch for everything that reads the code.
#[test]
fn code_that_is_switched_off_is_not_read() {
    let home = Home::new();
    let project = indexed(&home);
    home.store(
        "settings.json",
        json!({"modules": {"enableGitCodeViews": false}, "settings": {"followMcp": true}}),
    );
    let mut client = home.start(&project, &[]);
    assert!(!client.tool_names().contains(&"code_impact".to_owned()));
    for (tool, arguments) in [
        ("code_impact", json!({"symbol": "run"})),
        ("focus_view", json!({"view": "code_flows"})),
    ] {
        assert_eq!(client.fail(tool, arguments)["code"], "module_off", "{tool}");
    }
    assert!(!project.join(".fake/args").exists(), "GitNexus was asked");
}
