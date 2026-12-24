use super::*;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const REGISTRY: &str = include_str!("../../../tests/fixtures/gascity/packs/registry.toml");

/// Answers every request with this, and counts them.
async fn server(
    status: u16,
    body: &'static str,
) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/registry.toml", listener.local_addr().unwrap());
    let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let count = asked.clone();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut request = [0; 4096];
            let read = stream.read(&mut request).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&request[..read]).to_lowercase();
            assert!(!request.contains("cookie") && !request.contains("authorization"));
            count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let length = body.len();
            let answer =
                format!("HTTP/1.1 {status} X\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{body}");
            stream.write_all(answer.as_bytes()).await.ok();
        }
    });
    (url, asked)
}

fn packs(url: &str, folder: &Path) -> Packs {
    let mut packs = Packs::new(Some(folder.to_owned()), None);
    packs.catalogue.url = url.to_owned();
    packs
}

#[test]
fn the_registry_lists_packs_with_the_newest_version_first() {
    let packs = catalogue::parse(REGISTRY).unwrap();
    let names: Vec<_> = packs.iter().map(|pack| pack.name.as_str()).collect();
    assert_eq!(
        names,
        ["cacc-twin-team", "gascity", "slack-mini", "tommy-ca/pstack"]
    );
    let gascity = &packs[1];
    assert_eq!(gascity.import_name, "gc");
    assert!(gascity.maintained && gascity.featured);
    assert_eq!(gascity.publisher.as_deref(), Some("Gas City"));
    assert_eq!(gascity.releases[0].version, "0.1.7");
    assert!(gascity.releases.len() > 1);
    assert_eq!(packs[3].import_name, "pstack");
    assert!(!packs[0].maintained && !packs[0].featured);
}

#[test]
fn versions_are_compared_as_numbers_and_withdrawn_ones_are_left_out() {
    let commit = "0123456789012345678901234567890123456789";
    let release = |version: &str, more: &str| {
        format!("[[pack.release]]\nversion = '{version}'\ncommit = '{commit}'\n{more}\n")
    };
    let text = format!(
        "[[pack]]\nname = 'a'\nsource = 'https://example.com/a'\n{}{}{}{}[[pack]]\nname = 'b'\nsource = 'x'\n{}",
        release("0.9.0", ""),
        release("0.10.0", ""),
        release("0.11.0", "withdrawn = true"),
        release("0.2.0", ""),
        release("1.0.0", "withdrawn = true"),
    );
    let packs = catalogue::parse(&text).unwrap();
    assert_eq!(
        packs.len(),
        1,
        "a pack without a usable version is left out"
    );
    let versions: Vec<_> = packs[0]
        .releases
        .iter()
        .map(|r| r.version.as_str())
        .collect();
    assert_eq!(versions, ["0.10.0", "0.9.0", "0.2.0"]);
}

#[tokio::test]
async fn the_registry_is_asked_once_an_hour_and_on_request() {
    let folder = tempfile::tempdir().unwrap();
    let (url, asked) = server(200, REGISTRY).await;
    let packs = packs(&url, folder.path());
    for (refresh, requests) in [(false, 1), (false, 1), (true, 2)] {
        let answer = packs.catalogue(refresh).await;
        assert_eq!((answer.packs.len(), answer.problem), (4, None));
        assert!(answer.read_at.is_some());
        assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), requests);
    }
}

#[tokio::test]
async fn the_registries_of_this_computer_are_listed_with_their_packs() {
    let (cache, home) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (url, _) = server(200, REGISTRY).await;
    let own = home.path().join("own");
    fs::create_dir(&own).unwrap();
    fs::write(own.join("registry.toml"), REGISTRY).unwrap();
    let settings = format!(
        "[[registry]]\nname = 'team'\nsource = '{}'\n[[registry]]\nname = 'gone'\nsource = '/no/such/file'\n[[registry]]\nname = 'secret'\nsource = 'https://a:b@127.0.0.1:1/registry.toml'\n",
        own.display()
    );
    fs::write(home.path().join("registries.toml"), settings).unwrap();
    let mut packs = Packs::new(Some(cache.path().to_owned()), Some(home.path().to_owned()));
    packs.catalogue.url = url;
    let answer = packs.catalogue(false).await;
    assert_eq!((answer.packs.len(), answer.registries_problem), (8, None));
    let gascity: Vec<_> = answer
        .packs
        .iter()
        .filter(|p| p.name == "gascity")
        .collect();
    assert_eq!(
        (gascity[0].id.as_str(), &gascity[0].registry),
        ("gascity", &None)
    );
    assert_eq!(gascity[1].id, "team:gascity");
    assert_eq!(gascity[1].registry.as_deref(), Some("team"));
    assert!(gascity[0].maintained && !gascity[1].maintained);
    let states: Vec<_> = answer
        .registries
        .iter()
        .map(|one| {
            (
                one.name.as_str(),
                one.count,
                one.problem.is_some(),
                one.source.is_some(),
            )
        })
        .collect();
    assert_eq!(
        states,
        [
            ("team", 4, false, true),
            ("gone", 0, true, true),
            ("secret", 0, true, false)
        ]
    );
}

#[tokio::test]
async fn without_a_network_the_saved_copy_is_shown_with_the_reason() {
    let folder = tempfile::tempdir().unwrap();
    let nowhere = "http://127.0.0.1:1/registry.toml";
    let nothing = packs(nowhere, folder.path()).catalogue(false).await;
    assert_eq!((nothing.packs.len(), nothing.read_at), (0, None));
    assert!(nothing.problem.is_some());

    let (url, _) = server(200, REGISTRY).await;
    packs(&url, folder.path()).catalogue(false).await;
    let saved = packs(nowhere, folder.path()).catalogue(true).await;
    assert_eq!(saved.packs.len(), 4);
    assert!(saved.read_at.is_some() && saved.problem.is_some());
}

#[tokio::test]
async fn a_web_page_in_place_of_the_registry_does_not_replace_the_saved_copy() {
    let folder = tempfile::tempdir().unwrap();
    let (good, _) = server(200, REGISTRY).await;
    packs(&good, folder.path()).catalogue(false).await;
    for (status, body) in [(200, "<!doctype html><html></html>"), (503, "")] {
        let (bad, _) = server(status, body).await;
        let answer = packs(&bad, folder.path()).catalogue(true).await;
        assert_eq!(answer.packs.len(), 4);
        assert!(answer.problem.is_some());
    }
}

const PACK: [(&str, &str); 16] = [
    (
        "tide/pack.toml",
        r#"[pack]
name = "tide"
schema = 2
requires_gc = ">=1.5.0"
[agent_defaults]
scope = "rig"
[imports.gc]
source = "../gascity"
[imports.roles]
source = "https://github.com/a/roles"
version = "sha:0123456789012345678901234567890123456789"
[[named_session]]
template = "keeper"
mode = "always"
[[named_session]]
template = "reviewer"
mode = "on_demand"
[[service]]
name = "tide-web"
[service.process]
command = ["python3", "-u", "web.py"]
[global]
session_live = ["theme.sh {{.Agent}}"]
[[doctor]]
name = "python"
description = "Python is installed."
"#,
    ),
    (
        "tide/agents/keeper/agent.toml",
        "description = \"Keeps the tide tables. It never sleeps.\"\nscope = \"city\"\nprovider = \"codex\"\non_boot = \"tables.sh\"\n",
    ),
    ("tide/agents/reviewer/prompt.template.md", "Review it."),
    ("tide/agents/reviewer/mcp/charts.toml", "name = \"charts\"\ncommand = \"charts-mcp\"\n"),
    (
        "tide/orders/sweep.toml",
        "[order]\ndescription = \"Tidy up\"\ntrigger = \"cooldown\"\ninterval = \"15m\"\nexec = \"sweep.sh\"\n",
    ),
    (
        "tide/orders/digest/order.toml",
        "[order]\ngate = \"cron\"\nschedule = \"0 8 * * *\"\nformula = \"digest\"\ncheck = \"has-news.sh\"\n",
    ),
    (
        "tide/formulas/digest.formula.toml",
        "description = \"For programs\"\n[catalog]\ndescription = \"Writes the news of the day.\"\n",
    ),
    ("tide/formulas/base.toml", "internal = true\n"),
    ("tide/commands/report/run.sh", "echo"),
    ("tide/commands/pr/check/command.toml", "description = \"Checks a pull request\"\n"),
    (
        "tide/skills/tides/SKILL.md",
        "---\nname: tides\ndescription: >\n  Reads tide\n  tables. Then more.\n---\nText\n",
    ),
    (
        "tide/overlay/.claude/settings.json",
        r#"{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"gc nudge"}]}]}}"#,
    ),
    ("tide/README.md", "# Tide\n"),
    ("tide/a file.txt", "x"),
    ("gascity/pack.toml", "[pack]\nname = \"gascity\"\n"),
    ("broken/pack.toml", "this is not TOML"),
];

/// A repository with `PACK`, and its commit.
fn repository(folder: &Path) -> String {
    let run = |args: &[&str]| {
        let output = std::process::Command::new("git")
            .args(["-c", "user.name=Demo", "-c", "user.email=demo@example.com"])
            .args(["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"])
            .args(args)
            .current_dir(folder)
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
        String::from_utf8(output.stdout).unwrap().trim().to_owned()
    };
    run(&["init", "-q"]);
    // What GitHub allows too.
    run(&["config", "uploadpack.allowFilter", "true"]);
    run(&["config", "uploadpack.allowAnySHA1InWant", "true"]);
    for (path, text) in PACK {
        let file = folder.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    run(&["add", "."]);
    run(&["commit", "-q", "-m", "Packs"]);
    run(&["rev-parse", "HEAD"])
}

fn file_url(folder: &Path) -> String {
    let path = folder.to_string_lossy().replace('\\', "/");
    format!("file:///{}", path.trim_start_matches('/'))
}

async fn read_tide() -> PackContents {
    let folder = tempfile::tempdir().unwrap();
    let commit = repository(folder.path());
    let git = Git {
        protocol: "file",
        ..Git::default()
    };
    let wanted = [(commit.clone(), "tide".to_owned())];
    let files = git.read(&file_url(folder.path()), &wanted).await.unwrap();
    let pack = PackRef {
        source: "https://github.com/a/packs/tree/main/tide".into(),
        commit,
        hash: Some("sha256:0".into()),
    };
    inventory::contents(&pack, files[0].as_ref().unwrap()).unwrap()
}

#[tokio::test]
async fn a_pack_is_described_without_running_it() {
    let pack = read_tide().await;
    assert_eq!(pack.name.as_deref(), Some("tide"));
    assert_eq!(pack.requires_gc.as_deref(), Some(">=1.5.0"));
    assert_eq!(pack.hash_matches, Some(false));
    assert_eq!(pack.readme.as_deref(), Some("# Tide\n"));
    let agent =
        |name: &str, about: Option<&str>, scope: &str, provider: Option<&str>, always_on| {
            PackAgent {
                name: name.into(),
                description: about.map(str::to_owned),
                scope: Some(scope.into()),
                provider: provider.map(str::to_owned),
                always_on,
            }
        };
    assert_eq!(
        pack.agents,
        [
            agent(
                "keeper",
                Some("Keeps the tide tables."),
                "city",
                Some("codex"),
                true
            ),
            agent("reviewer", None, "rig", None, false),
        ]
    );
    let orders: Vec<_> = pack
        .orders
        .iter()
        .map(|o| {
            (
                o.name.as_str(),
                o.trigger.as_deref(),
                o.when.as_deref(),
                o.formula.as_deref(),
            )
        })
        .collect();
    assert_eq!(
        orders,
        [
            ("digest", Some("cron"), Some("0 8 * * *"), Some("digest")),
            ("sweep", Some("cooldown"), Some("15m"), None),
        ]
    );
    let formulas: Vec<_> = pack
        .formulas
        .iter()
        .map(|f| (f.name.as_str(), f.description.as_deref(), f.internal))
        .collect();
    assert_eq!(
        formulas,
        [
            ("base", None, true),
            ("digest", Some("Writes the news of the day."), false)
        ]
    );
    let names = |parts: &[PackPart]| {
        let text = |part: &PackPart| {
            (
                part.name.clone(),
                part.description.clone().unwrap_or_default(),
            )
        };
        parts.iter().map(text).collect::<BTreeMap<_, _>>()
    };
    let expected = |parts: &[(&str, &str)]| {
        let owned = |(name, text): &(&str, &str)| ((*name).to_owned(), (*text).to_owned());
        parts.iter().map(owned).collect::<BTreeMap<_, _>>()
    };
    assert_eq!(
        names(&pack.commands),
        expected(&[("report", ""), ("pr/check", "Checks a pull request")])
    );
    assert_eq!(
        names(&pack.skills),
        expected(&[("tides", "Reads tide tables.")])
    );
    assert_eq!(names(&pack.services), expected(&[("tide-web", "")]));
    assert_eq!(
        names(&pack.checks),
        expected(&[("python", "Python is installed.")])
    );
    let imports: Vec<_> = pack
        .imports
        .iter()
        .map(|i| (i.name.as_str(), i.source.as_str()))
        .collect();
    assert_eq!(
        imports,
        [
            ("gc", "https://github.com/a/packs/tree/main/gascity"),
            ("roles", "https://github.com/a/roles"),
        ]
    );
    assert!(pack.imports.iter().all(|import| import.commit.is_some()));
}

#[tokio::test]
async fn everything_that_can_run_is_listed_with_its_moment() {
    let pack = read_tide().await;
    let mut runs: Vec<_> = pack
        .runs
        .iter()
        .map(|run| (run.moment, run.name.as_str(), run.command.as_str()))
        .collect();
    assert!(runs.is_sorted_by_key(|run| run.0));
    runs.sort();
    assert_eq!(
        runs,
        [
            (RunMoment::AtOnce, "keeper", "tables.sh"),
            (RunMoment::AtOnce, "tide-web", "python3 -u web.py"),
            (
                RunMoment::AlwaysOn,
                "keeper",
                "[[named_session]] mode = \"always\""
            ),
            (RunMoment::Schedule, "digest", "formula digest"),
            (RunMoment::Schedule, "sweep", "sweep.sh"),
            (RunMoment::Repeatedly, "digest", "has-news.sh"),
            (RunMoment::WithAgent, "charts", "charts-mcp"),
            (RunMoment::WithAgent, "session_live", "theme.sh {{.Agent}}"),
            (RunMoment::WithAgent, "settings.json", "gc nudge"),
            (RunMoment::OnRequest, "pr/check", "commands/pr/check"),
            (RunMoment::OnRequest, "python", "doctor/python"),
            (RunMoment::OnRequest, "report", "commands/report"),
        ]
    );
}

#[tokio::test]
async fn a_commit_that_is_gone_does_not_hide_the_other_packs() {
    let folder = tempfile::tempdir().unwrap();
    let commit = repository(folder.path());
    let git = Git {
        protocol: "file",
        ..Git::default()
    };
    let gone = "6e089ef4c28f8f885f95da38482d5cb95d319148".to_owned();
    let wanted = [
        (gone, "tide".to_owned()),
        (commit.clone(), "gascity".to_owned()),
        (commit, "no-such-folder".to_owned()),
    ];
    let answers = git.read(&file_url(folder.path()), &wanted).await.unwrap();
    assert_eq!(answers[0].as_ref().unwrap_err().problem, PackProblem::Gone);
    assert_eq!(answers[1].as_ref().unwrap().len(), 1);
    assert_eq!(answers[2].as_ref().unwrap_err().problem, PackProblem::Gone);
}

#[tokio::test]
async fn packs_that_cannot_be_read_say_why() {
    let mut packs = Packs::new(None, None);
    let pack = |source: &str| PackRef {
        source: source.into(),
        commit: "6e089ef4c28f8f885f95da38482d5cb95d319148".into(),
        hash: None,
    };
    packs.git.program = "no-such-git".into();
    let answers = packs
        .contents(vec![pack("https://example.com/a"), pack("file:///work/a")])
        .await;
    assert_eq!(answers[0].problem, Some(PackProblem::NoGit));
    assert_eq!(answers[1].problem, Some(PackProblem::Unreadable));
    // Another protocol than https is refused before anything is sent.
    packs.git = Git {
        protocol: "file",
        ..Git::default()
    };
    let answers = packs.contents(vec![pack("https://127.0.0.1:1/a")]).await;
    assert!(answers[0].contents.is_none());
    assert!(answers[0]
        .detail
        .as_deref()
        .unwrap()
        .contains("not allowed"));
}

#[tokio::test]
async fn a_saved_pack_is_read_without_git() {
    let folder = tempfile::tempdir().unwrap();
    let mut packs = Packs::new(Some(folder.path().to_owned()), None);
    packs.git.program = "no-such-git".into();
    let contents = PackContents {
        hash: "sha256:1".into(),
        ..PackContents::default()
    };
    let mut pack = PackRef {
        source: "https://example.com/a".into(),
        commit: "6e089ef4c28f8f885f95da38482d5cb95d319148".into(),
        hash: Some("sha256:1".into()),
    };
    packs.save(&PackLookup {
        source: pack.source.clone(),
        commit: pack.commit.clone(),
        contents: Some(contents),
        problem: None,
        detail: None,
    });
    let matches = |answers: Vec<PackLookup>| answers[0].contents.as_ref().unwrap().hash_matches;
    assert_eq!(
        matches(packs.contents(vec![pack.clone()]).await),
        Some(true)
    );
    pack.hash = Some("sha256:2".into());
    assert_eq!(matches(packs.contents(vec![pack]).await), Some(false));
}

#[test]
fn the_packs_of_a_city_have_a_scope_and_a_version() {
    let status = include_str!("../../../tests/fixtures/gascity/packs/import-status.json");
    let packs = city::packs(&serde_json::from_str(status).unwrap());
    let rows: Vec<_> = packs
        .iter()
        .map(|p| {
            (
                p.name.as_str(),
                p.scope.clone(),
                p.constraint.as_deref().unwrap(),
                p.built_in,
            )
        })
        .collect();
    let core = "sha:5618ef7125124542c1765d6cfe50dfcd975b126a";
    assert_eq!(
        rows,
        [
            ("lint", PackScope::NewRigs, "0.3.0", false),
            ("bd", PackScope::City, core, true),
            ("core", PackScope::City, core, true),
            ("tide", PackScope::Rig("web".into()), "1.0.0", false),
        ]
    );
    assert_eq!(packs[3].version.as_deref(), Some("1.0.0"));
    assert!(packs
        .iter()
        .all(|pack| pack.commit.is_some() && !pack.local));
}

#[test]
fn the_check_of_gas_city_names_the_pack_and_the_reason() {
    let issues = city::issues(include_str!(
        "../../../tests/fixtures/gascity/packs/check-dirty.txt"
    ));
    assert_eq!(
        issues,
        [PackIssue {
            code: "cache-worktree-dirty".into(),
            pack: Some("tide".into()),
            scope: Some(PackScope::City),
            text: "cached repository has local worktree changes".into(),
        }]
    );
    let issues = city::issues(include_str!(
        "../../../tests/fixtures/gascity/packs/check-no-lock.txt"
    ));
    assert_eq!((issues.len(), issues[0].pack.as_deref()), (1, None));
    assert_eq!(issues[0].code, "missing-lockfile");
}

/// Compares the hash of BeadSpec+ with the one of the registry for every public pack.
#[tokio::test]
#[ignore = "reads the public registry and public repositories"]
async fn public_packs_can_be_read() {
    let packs = Packs::new(None, None);
    let list = packs.catalogue(true).await;
    assert_eq!(list.problem, None);
    let newest = list.packs.iter().map(|pack| PackRef {
        source: pack.source.clone(),
        commit: pack.releases[0].commit.clone(),
        hash: pack.releases[0].hash.clone(),
    });
    let answers = packs.contents(newest.collect()).await;
    for (pack, answer) in list.packs.iter().zip(answers) {
        match answer.contents {
            Some(found) => {
                println!(
                    "{}: {} agents, {} orders, {} formulas, {} commands, {} runs",
                    pack.name,
                    found.agents.len(),
                    found.orders.len(),
                    found.formulas.len(),
                    found.commands.len(),
                    found.runs.len()
                );
                assert_eq!(found.hash_matches, Some(true), "{}", pack.name);
            }
            None => println!("{}: {:?} {:?}", pack.name, answer.problem, answer.detail),
        }
    }
}
