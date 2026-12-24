use super::change::{commands, PackChanges};
use super::model::*;
use crate::gascity::host::LocalTools;
use crate::gascity::GasCity;
use crate::test_programs::write_program;
use std::fs;
use std::path::{Path, PathBuf};

const FILES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/gascity/packs/files"
);
const TIDE: &str = "https://github.com/demo/tide-packs/tree/main/tide-review";
const COMMIT: &str = "31b9cb184fbaa5ea097201d1c9578b328b462ac1";
const NEWER: &str = "caabc711d97c69ba543bfb4b10d81fd9f7f57f3d";

/// A city with recorded files, and a `gc` that swaps them like the real one.
struct Town {
    _temp: tempfile::TempDir,
    root: PathBuf,
}

impl Town {
    fn new(state: &str) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        let town = Self { _temp: temp, root };
        fs::create_dir_all(town.city().join(".gc")).unwrap();
        fs::create_dir_all(town.city().join("agents/mayor")).unwrap();
        fs::create_dir_all(town.root.join("home")).unwrap();
        fs::write(town.city().join("agents/mayor/agent.toml"), "").unwrap();
        fs::write(town.city().join(".gc/site.toml"), "").unwrap();
        fs::write(town.city().join(".gc/secret"), "").unwrap();
        for file in ["pack.toml", "city.toml", "packs.lock"] {
            fs::copy(
                Path::new(FILES).join(state).join(file),
                town.city().join(file),
            )
            .unwrap();
        }
        // The real gc drops comments, so the way back must not depend on it.
        let commented = format!("# Kept by hand\n{}", town.text("pack.toml"));
        fs::write(town.city().join("pack.toml"), commented).unwrap();
        town
    }

    fn city(&self) -> PathBuf {
        self.root.join("town")
    }

    fn address(&self) -> String {
        self.city().to_string_lossy().into_owned()
    }

    fn text(&self, file: &str) -> String {
        fs::read_to_string(self.city().join(file)).unwrap()
    }

    fn texts(&self) -> [String; 3] {
        ["pack.toml", "city.toml", "packs.lock"].map(|file| self.text(file))
    }

    /// `rules` are cases of a shell script. `$city` is the folder, `$real` is 1 in the real city.
    fn gas_city(&self, rules: &str) -> GasCity {
        let program = self.root.join("gc");
        write_program(
            &program,
            format!(
                r#"#!/bin/sh
[ "$1" = --city ] && {{ city=$2; shift 2; }}
real=0; [ "$city" = '{city}' ] && real=1
echo "$real $*" >> '{log}'
use() {{ cp '{FILES}'/"$1"/pack.toml '{FILES}'/"$1"/packs.lock "$city"/; }}
broken() {{ echo "$1" >&2; exit 1; }}
case "$*" in
{rules}
  "config show --validate") [ -f "$city/agents/mayor/agent.toml" ] || broken 'gc config show: no mayor';;
  "import install") ;;
  "version --json") echo '{{"version":"1.5.3"}}';;
  "import status --json") echo '{{"ok":true,"imports":[]}}';;
  "import check") ;;
  *) broken "unexpected: $*";;
esac
"#,
                city = self.address(),
                log = self.root.join("gc.log").display(),
            ),
        );
        GasCity::new(LocalTools {
            gc_home: Some(self.root.join("home")),
            gc: Some(program),
        })
    }

    fn changes(&self) -> PackChanges {
        PackChanges::new(Some(self.root.join("data")))
    }

    /// What `gc` was asked to do in the real city, apart from questions.
    fn done(&self) -> Vec<String> {
        let log = fs::read_to_string(self.root.join("gc.log")).unwrap_or_default();
        log.lines()
            .filter_map(|line| line.strip_prefix("1 "))
            .filter(|line| {
                [
                    "import add",
                    "import remove",
                    "import upgrade",
                    "import install",
                ]
                .iter()
                .any(|change| line.contains(change))
            })
            .map(str::to_owned)
            .collect()
    }
}

fn wanted(commit: &str) -> PackWanted {
    PackWanted {
        name: "tide".into(),
        source: TIDE.into(),
        scope: PackScope::City,
        version: None,
        commit: Some(commit.into()),
    }
}

const ADD: &str = r#"  "import add "*) use with-tide;;"#;

fn add_command() -> String {
    format!("import add {TIDE} --name tide")
}

#[test]
fn every_change_is_one_plain_command() {
    let joined = |change| commands(&change).map(|all| all[0].join(" "));
    let on = |scope| PackWanted {
        scope,
        version: Some(format!("sha:{COMMIT}")),
        ..wanted(COMMIT)
    };
    let web = || PackScope::Rig("web".into());
    let remove = |name: &str, scope| PackChange::Remove {
        name: name.into(),
        scope,
    };
    assert_eq!(
        joined(PackChange::Add(on(web()))).unwrap(),
        format!("--rig web import add {TIDE} --name tide --version sha:{COMMIT}")
    );
    assert_eq!(
        joined(PackChange::Update(on(PackScope::City))).unwrap(),
        "import upgrade tide"
    );
    assert_eq!(
        joined(remove("tide", web())).unwrap(),
        "--rig web import remove tide"
    );
    assert_eq!(
        joined(remove("tide", PackScope::NewRigs)).unwrap(),
        "import remove default-rig:tide"
    );
    assert_eq!(joined(PackChange::Repair).unwrap(), "import install");

    assert!(joined(remove("--all", PackScope::City)).is_err());
    assert!(joined(remove("", PackScope::City)).is_err());
    assert!(joined(PackChange::Add(on(PackScope::Rig("-x".into())))).is_err());
    assert!(joined(PackChange::Add(on(PackScope::NewRigs))).is_err());
    for source in ["/etc", "file:///x", "ext::sh -c x", "--help"] {
        let bad = PackWanted {
            source: source.into(),
            ..wanted(COMMIT)
        };
        assert!(joined(PackChange::Add(bad)).is_err(), "{source}");
    }
}

#[tokio::test]
async fn a_pack_is_tried_in_a_copy_then_added_then_undone() {
    let town = Town::new("without-tide");
    let (gas, changes, city) = (town.gas_city(ADD), town.changes(), town.address());
    let before = town.texts();
    let preview = gas
        .preview_pack_change(&city, PackChange::Add(wanted(COMMIT)), &changes)
        .await
        .unwrap();
    assert_eq!(preview.refused, None);
    assert_eq!(preview.commands[0].join(" "), add_command());
    let names: Vec<_> = preview.files.iter().map(|file| &file.name).collect();
    assert_eq!(names, ["pack.toml", "packs.lock"]);
    assert!(preview.files[0]
        .before
        .as_ref()
        .unwrap()
        .contains("# Kept by hand"));
    assert_eq!(preview.packs.len(), 1);
    assert_eq!(preview.packs[0].from, None);
    assert_eq!(preview.packs[0].to_commit.as_deref(), Some(COMMIT));
    // Nothing happened in the city so far.
    assert_eq!(town.texts(), before);
    assert!(town.done().is_empty(), "{:?}", town.done());

    let outcome = gas.apply_pack_change(&city, &preview.id, &changes).await;
    assert_eq!(
        outcome.unwrap(),
        PackOutcome {
            undone: None,
            broken: None
        }
    );
    assert_eq!(town.done(), [add_command()]);
    assert!(town.text("packs.lock").contains(COMMIT));
    // A preview is good for one change.
    let again = gas.apply_pack_change(&city, &preview.id, &changes).await;
    assert!(again.unwrap_err().contains("no longer current"));

    // Also after a restart of BeadSpec+.
    let changes = town.changes();
    let undo = gas
        .packs_and_undo(&city, &changes)
        .await
        .unwrap()
        .undo
        .unwrap();
    assert_eq!(undo.change, PackChange::Add(wanted(COMMIT)));
    assert!(!undo.interrupted);
    gas.undo_pack_change(&city, &changes).await.unwrap();
    assert_eq!(town.texts(), before);
    assert_eq!(town.done().last().unwrap(), "import install");
    assert_eq!(
        gas.packs_and_undo(&city, &changes).await.unwrap().undo,
        None
    );
}

#[tokio::test]
async fn a_pack_that_the_city_cannot_start_with_is_refused_in_the_preview() {
    let town = Town::new("without-tide");
    let rules = r#"  "import add "*) use with-tide;;
  "config show --validate") grep -q tide "$city/pack.toml" && broken 'gc config show: pack requires city agent "harbourmaster"'; exit 0;;"#;
    let (gas, changes, city) = (town.gas_city(rules), town.changes(), town.address());
    let preview = gas
        .preview_pack_change(&city, PackChange::Add(wanted(COMMIT)), &changes)
        .await
        .unwrap();
    let refused = preview.refused.unwrap();
    assert_eq!(refused.reason, PackRefusalReason::Invalid);
    assert!(refused.detail.contains("harbourmaster"));
    assert_eq!(preview.broken, None);
    // It cannot be made either.
    assert!(gas
        .apply_pack_change(&city, &preview.id, &changes)
        .await
        .is_err());
    assert!(town.done().is_empty());
}

#[tokio::test]
async fn a_change_that_fails_in_the_city_is_taken_back() {
    // It works in the copy only.
    for (rules, reason) in [
        (
            r#"  "import add "*) use with-tide; [ $real = 0 ] || broken 'gc import add: disk full';;"#,
            "disk full",
        ),
        (
            r#"  "import add "*) use with-tide;;
  "config show --validate") [ $real = 1 ] && grep -q tide "$city/pack.toml" && broken 'gc config show: no'; exit 0;;"#,
            "gc config show: no",
        ),
        (
            r#"  "import add "*) if [ $real = 1 ]; then use with-newer-tide; else use with-tide; fi;;"#,
            "other versions",
        ),
    ] {
        let town = Town::new("without-tide");
        let (gas, changes, city) = (town.gas_city(rules), town.changes(), town.address());
        let before = town.texts();
        let change = PackChange::Add(wanted(COMMIT));
        let preview = gas
            .preview_pack_change(&city, change, &changes)
            .await
            .unwrap();
        assert_eq!(preview.refused, None, "{reason}");
        let outcome = gas
            .apply_pack_change(&city, &preview.id, &changes)
            .await
            .unwrap();
        assert!(outcome.undone.unwrap().contains(reason));
        assert_eq!(town.texts(), before);
        assert_eq!(
            gas.packs_and_undo(&city, &changes).await.unwrap().undo,
            None
        );
    }
}

#[tokio::test]
async fn an_update_outside_the_allowed_range_replaces_the_pack() {
    let town = Town::new("with-tide");
    // Without a newer version in the range, and without a connection, gc says the same.
    let rules = r#"  "import upgrade tide") echo 'No import moved; 3 already up to date';;
  "import remove tide") use without-tide;;
  "import add "*) use with-newer-tide;;"#;
    let (gas, changes, city) = (town.gas_city(rules), town.changes(), town.address());
    let update = PackChange::Update(wanted(NEWER));
    let preview = gas
        .preview_pack_change(&city, update, &changes)
        .await
        .unwrap();
    assert_eq!(preview.refused, None);
    let shown: Vec<_> = preview
        .commands
        .iter()
        .map(|words| words.join(" "))
        .collect();
    assert_eq!(shown, ["import remove tide".to_owned(), add_command()]);
    let moved = &preview.packs[0];
    assert_eq!(moved.from_commit.as_deref(), Some(COMMIT));
    assert_eq!(moved.to_commit.as_deref(), Some(NEWER));
    gas.apply_pack_change(&city, &preview.id, &changes)
        .await
        .unwrap();
    assert_eq!(town.done(), shown);
}

#[tokio::test]
async fn an_update_that_reaches_the_version_is_one_command() {
    let town = Town::new("with-tide");
    let rules = r#"  "import upgrade tide") use with-newer-tide;;"#;
    let (gas, changes, city) = (town.gas_city(rules), town.changes(), town.address());
    let update = PackChange::Update(wanted(NEWER));
    let preview = gas
        .preview_pack_change(&city, update, &changes)
        .await
        .unwrap();
    assert_eq!(preview.commands, [["import", "upgrade", "tide"]]);
    assert_eq!(preview.refused, None);
}

#[tokio::test]
async fn another_version_than_the_one_on_the_page_is_refused() {
    let town = Town::new("without-tide");
    let (gas, changes, city) = (town.gas_city(ADD), town.changes(), town.address());
    let add = PackChange::Add(wanted(NEWER));
    let preview = gas.preview_pack_change(&city, add, &changes).await.unwrap();
    assert_eq!(
        preview.refused.unwrap().reason,
        PackRefusalReason::OtherVersion
    );
}

#[tokio::test]
async fn files_that_changed_since_are_left_alone() {
    let town = Town::new("without-tide");
    let (gas, changes, city) = (town.gas_city(ADD), town.changes(), town.address());
    let add = || PackChange::Add(wanted(COMMIT));
    let edit = |text: &str| fs::write(town.city().join("city.toml"), text).unwrap();

    let preview = gas
        .preview_pack_change(&city, add(), &changes)
        .await
        .unwrap();
    edit("# mine\n");
    let refused = gas.apply_pack_change(&city, &preview.id, &changes).await;
    assert!(refused.unwrap_err().contains("changed in the meantime"));
    assert!(town.done().is_empty());

    let preview = gas
        .preview_pack_change(&city, add(), &changes)
        .await
        .unwrap();
    gas.apply_pack_change(&city, &preview.id, &changes)
        .await
        .unwrap();
    edit("# mine again\n");
    assert_eq!(
        gas.packs_and_undo(&city, &changes).await.unwrap().undo,
        None
    );
    let refused = gas.undo_pack_change(&city, &changes).await;
    assert!(refused.unwrap_err().contains("no longer be undone"));
    assert_eq!(town.text("city.toml"), "# mine again\n");
}

#[tokio::test]
async fn a_configuration_that_does_not_work_in_a_copy_is_not_changed() {
    let town = Town::new("without-tide");
    let rules = r#"  "config show --validate") [ $real = 1 ] || broken 'gc config show: no such file: ../shared.toml';;"#;
    let (gas, changes, city) = (town.gas_city(rules), town.changes(), town.address());
    let add = PackChange::Add(wanted(COMMIT));
    let preview = gas.preview_pack_change(&city, add, &changes).await.unwrap();
    assert_eq!(preview.refused.unwrap().reason, PackRefusalReason::NotTried);
}

#[tokio::test]
async fn a_broken_city_can_be_repaired_and_can_lose_a_pack() {
    let town = Town::new("with-tide");
    let rules = r#"  "config show --validate") [ -f "$city/../repaired" ] || broken 'gc config show: cached pack was changed';;
  "import install") touch "$city/../repaired";;
  "import remove tide") use without-tide;;"#;
    let (gas, changes, city) = (town.gas_city(rules), town.changes(), town.address());
    let remove = PackChange::Remove {
        name: "tide".into(),
        scope: PackScope::City,
    };
    let preview = gas
        .preview_pack_change(&city, remove, &changes)
        .await
        .unwrap();
    assert_eq!(preview.refused, None);
    assert!(preview.broken.unwrap().contains("cached pack was changed"));
    let outcome = gas
        .apply_pack_change(&city, &preview.id, &changes)
        .await
        .unwrap();
    assert!(outcome.undone.is_none() && outcome.broken.is_some());

    let preview = gas
        .preview_pack_change(&city, PackChange::Repair, &changes)
        .await
        .unwrap();
    assert!(preview.files.is_empty() && preview.refused.is_none());
    let outcome = gas
        .apply_pack_change(&city, &preview.id, &changes)
        .await
        .unwrap();
    assert_eq!(
        outcome,
        PackOutcome {
            undone: None,
            broken: None
        }
    );
    // The repair changed no file, so the removal can still be undone.
    let undo = gas
        .packs_and_undo(&city, &changes)
        .await
        .unwrap()
        .undo
        .unwrap();
    assert!(matches!(undo.change, PackChange::Remove { .. }));
}

#[tokio::test]
async fn a_change_that_was_cut_off_can_be_taken_back() {
    let town = Town::new("without-tide");
    // BeadSpec+ ends while gc writes.
    let rules = r#"  "import add "*) use with-tide; [ $real = 0 ] || sleep 30;;"#;
    let (gas, city) = (town.gas_city(rules), town.address());
    let before = town.texts();
    {
        let changes = town.changes();
        let add = PackChange::Add(wanted(COMMIT));
        let preview = gas.preview_pack_change(&city, add, &changes).await.unwrap();
        let apply = gas.apply_pack_change(&city, &preview.id, &changes);
        let written = async {
            while !town.text("packs.lock").contains(COMMIT) {
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        };
        tokio::select! {
            _ = apply => panic!("it was not cut off"),
            () = written => {}
        }
    }
    let changes = town.changes();
    let undo = gas
        .packs_and_undo(&city, &changes)
        .await
        .unwrap()
        .undo
        .unwrap();
    assert!(undo.interrupted);
    gas.undo_pack_change(&city, &changes).await.unwrap();
    assert_eq!(town.texts(), before);
}

#[tokio::test]
async fn only_cities_on_this_computer_are_changed() {
    let town = Town::new("without-tide");
    let (gas, changes) = (town.gas_city(ADD), town.changes());
    let nowhere = town.root.join("nowhere").to_string_lossy().into_owned();
    for (city, reason) in [
        ("ssh://demo@harbor.example/city", "on this computer"),
        (nowhere.as_str(), "no city.toml"),
    ] {
        let refused = gas.preview_pack_change(city, PackChange::Repair, &changes);
        let refused = refused.await.unwrap_err();
        assert!(refused.contains(reason), "{refused}");
    }
}
