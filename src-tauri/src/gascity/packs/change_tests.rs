use super::change::{commands, PackChanges};
use super::model::*;
use crate::gascity::host::LocalTools;
use crate::gascity::settings::model::{CityEdit, PatchKind, PatchPlace, SettingValue};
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
    for source in [
        "https://a:secret@example.org/x",
        "ext::sh -c x",
        "--help",
        "x",
    ] {
        let bad = PackWanted {
            source: source.into(),
            ..wanted(COMMIT)
        };
        assert!(joined(PackChange::Add(bad)).is_err(), "{source}");
    }
}

/// Writes a pack where the fake `gc` has downloaded it.
fn download(town: &Town, source: &str, commit: &str, order: &str) {
    let (url, folder) = super::source::repository(source);
    let name = super::inventory::hex(format!("{url}{commit}").as_bytes());
    let folder = town.root.join("home/cache/repos").join(name).join(folder);
    write_pack(&folder, order);
}

fn write_pack(folder: &Path, order: &str) {
    fs::create_dir_all(folder.join("orders")).unwrap();
    fs::write(folder.join("pack.toml"), "[pack]\nname = \"own\"").unwrap();
    let text = format!("[order]\nexec = \"{order}\"\ntrigger = \"cron\"\n");
    fs::write(folder.join("orders/night.toml"), text).unwrap();
}

/// A rule for the fake `gc`: writes a pack into the settings and into the list of versions.
fn takes(arguments: &str, source: &str, commit: &str) -> String {
    format!(
        r#"  "{arguments}") printf '\n[imports.own]\nsource = "{source}"\n' >> "$city/pack.toml"
    printf '\n[packs."{source}"]\nversion = "sha:{commit}"\ncommit = "{commit}"\n' >> "$city/packs.lock";;
"#
    )
}

fn other(source: &str) -> PackWanted {
    PackWanted {
        name: "own".into(),
        source: source.into(),
        commit: None,
        ..wanted(COMMIT)
    }
}

#[tokio::test]
async fn a_private_repository_is_added_and_shown_from_the_files_that_gas_city_took() {
    let town = Town::new("without-tide");
    let source = "ssh://git@git.example.org/team/packs.git//own";
    let add = format!("import add {source} --name own");
    let (gas, changes, city) = (
        town.gas_city(&takes(&add, source, COMMIT)),
        town.changes(),
        town.address(),
    );
    download(&town, source, COMMIT, "sh night.sh");
    // The copy gets the list of access entries, or the download would fail only there.
    fs::write(town.city().join(".gc/credentials.toml"), "").unwrap();
    let preview = gas
        .preview_pack_change(&city, PackChange::Add(other(source)), &changes)
        .await
        .unwrap();
    assert_eq!(preview.refused, None);
    assert_eq!(preview.contents.len(), 1);
    let own = &preview.contents[0];
    assert_eq!((own.source.as_str(), own.commit.as_str()), (source, COMMIT));
    assert_eq!(
        own.contents.as_ref().unwrap().runs[0].command,
        "sh night.sh"
    );
    let done = gas.apply_pack_change(&city, &preview.id, &changes).await;
    assert_eq!(done.unwrap().undone, None);
    assert_eq!(town.done(), [add]);
}

#[tokio::test]
async fn the_copy_of_the_settings_knows_the_access_entries() {
    let town = Town::new("without-tide");
    let source = "https://git.example.org/team/own.git";
    let rule = r#"  "import add "*) [ -f "$city/.gc/credentials.toml" ] || broken 'gc import add "x": authentication required for git.example.org (no credential rule matches git.example.org): fatal';;"#;
    let (gas, changes, city) = (town.gas_city(rule), town.changes(), town.address());
    let ask = || gas.preview_pack_change(&city, PackChange::Add(other(source)), &changes);
    let refused = ask().await.unwrap().refused.unwrap();
    assert_eq!(refused.reason, PackRefusalReason::NeedsAccess);
    fs::write(town.city().join(".gc/credentials.toml"), "").unwrap();
    assert_eq!(ask().await.unwrap().refused, None);
}

#[tokio::test]
async fn a_folder_is_added_with_its_full_path() {
    let town = Town::new("without-tide");
    let folder = town.root.join("my packs");
    write_pack(&folder, "sh day.sh");
    let full = folder.to_string_lossy().into_owned();
    let rule = format!(
        r#"  "import add {full} --name own") printf '\n[imports.own]\nsource = "{full}"\n' >> "$city/pack.toml";;"#
    );
    let (gas, changes, city) = (town.gas_city(&rule), town.changes(), town.address());
    let preview = gas
        .preview_pack_change(&city, PackChange::Add(other("../my packs")), &changes)
        .await
        .unwrap();
    assert_eq!(
        preview.commands[0],
        ["import", "add", &full, "--name", "own"]
    );
    assert_eq!(preview.packs, []);
    assert_eq!(preview.contents[0].commit, "");
    let contents = preview.contents[0].contents.as_ref().unwrap();
    assert_eq!(contents.runs[0].command, "sh day.sh");

    let missing = PackChange::Add(other("../nothing"));
    let missing = gas.preview_pack_change(&city, missing, &changes).await;
    assert!(missing.unwrap_err().contains("no pack.toml"));
}

#[tokio::test]
async fn a_pack_without_a_registry_is_updated_to_the_newest_commit() {
    let town = Town::new("without-tide");
    let source = "file:///srv/own.git";
    for (file, text) in [
        (
            "pack.toml",
            format!("\n[imports.own]\nsource = \"{source}\"\n"),
        ),
        (
            "packs.lock",
            format!("\n[packs.\"{source}\"]\ncommit = \"{COMMIT}\"\n"),
        ),
    ] {
        let text = town.text(file) + &text;
        fs::write(town.city().join(file), text).unwrap();
    }
    let add = format!("import add {source} --name own");
    // `upgrade` finds nothing for a pack that is fixed to a commit.
    let remove = r#"  "import upgrade own") ;;
  "import remove own") for file in pack.toml packs.lock; do
    sed -e '/\.own\]/,$d' -e '/own\.git/,$d' "$city/$file" > "$city/new" && mv "$city/new" "$city/$file"
  done;;
"#;
    let update = |commit: &str| {
        let gas = town.gas_city(&(remove.to_owned() + &takes(&add, source, commit)));
        let (changes, city) = (town.changes(), town.address());
        async move {
            let change = PackChange::Update(other(source));
            gas.preview_pack_change(&city, change, &changes).await
        }
    };
    let newer = update(NEWER).await.unwrap();
    assert_eq!(newer.refused, None);
    assert_eq!(newer.packs[0].from_commit.as_deref(), Some(COMMIT));
    assert_eq!(newer.packs[0].to_commit.as_deref(), Some(NEWER));
    assert_eq!(newer.commands.len(), 2);

    let same = update(COMMIT).await.unwrap();
    assert_eq!(same.refused, None);
    assert_eq!((same.files, same.packs), (vec![], vec![]));
    assert_eq!(same.commands, [["import", "upgrade", "own"]]);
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

fn settings(key: &str, value: &str) -> PackChange {
    let one = SettingValue {
        key: key.into(),
        value: Some(value.into()),
    };
    PackChange::Settings {
        title: "Runtime".into(),
        edits: vec![CityEdit::Values { values: vec![one] }],
    }
}

#[tokio::test]
async fn a_setting_is_tried_in_a_copy_then_written_then_undone() {
    let town = Town::new("without-tide");
    let (gas, changes, city) = (town.gas_city(""), town.changes(), town.address());
    let before = town.texts();
    let change = settings("session.startup_timeout", "90s");
    let preview = gas.preview_pack_change(&city, change.clone(), &changes);
    let preview = preview.await.unwrap();
    assert_eq!((preview.refused, preview.commands.len()), (None, 0));
    assert_eq!(preview.files.len(), 1);
    assert_eq!(preview.files[0].name, "city.toml");
    assert_eq!(town.texts(), before);
    let done = gas.apply_pack_change(&city, &preview.id, &changes).await;
    assert_eq!(done.unwrap().undone, None);
    assert!(town.text("city.toml").contains("startup_timeout = \"90s\""));
    assert_eq!(changes.last(&city).unwrap().change, change);
    gas.undo_pack_change(&city, &changes).await.unwrap();
    assert_eq!(town.texts(), before);
    // No pack changed, so nothing is downloaded.
    assert!(town.done().is_empty());
}

#[tokio::test]
async fn a_setting_that_gas_city_refuses_or_ignores_is_not_written() {
    let town = Town::new("without-tide");
    let rule = r#"  "config show --validate") grep -q mirror "$city/city.toml" && echo 'gc config show: warning: city.toml: unknown field "events.mirror"' >&2
    grep -q socket "$city/city.toml" && broken 'gc config show: bad socket'; exit 0;;"#;
    let (gas, changes, city) = (town.gas_city(rule), town.changes(), town.address());
    for (key, value, reason) in [
        (
            "events.mirror.path",
            "/logs/a",
            PackRefusalReason::UnknownSetting,
        ),
        ("session.socket", "x", PackRefusalReason::Invalid),
    ] {
        let change = settings(key, value);
        let preview = gas.preview_pack_change(&city, change, &changes).await;
        assert_eq!(preview.unwrap().refused.unwrap().reason, reason);
    }
    let wrong = settings("session.startup_timeout", "soon");
    let wrong = gas.preview_pack_change(&city, wrong, &changes).await;
    let wrong = wrong.unwrap().refused.unwrap();
    assert_eq!(wrong.reason, PackRefusalReason::Refused);
    assert!(wrong.detail.contains("30s, 5m or 1h"));
}

#[test]
fn values_of_environment_variables_are_not_part_of_the_shown_files() {
    let text = "# Kept\n[providers.a]\nbase = \"x\" # why\nenv = { A = \"secret-1\" }\n\n[providers.b.env]\n# OLD = \"secret-2\"\nB = \"secret-3\" # secret-4\nC = \"\"\"\nsecret-5\"\"\"\n\n[[patches.agent]]\nname = \"dog\"\nenv.D = \"secret-6\"\n\n[agents]\nlist = [{ name = \"e\", env = { E = \"secret-7\" } }]\n";
    let shown = super::change::without_env(text);
    assert!(!shown.contains("secret-"), "{shown}");
    for kept in [
        "# Kept",
        "base = \"x\" # why",
        "A = \"(hidden)\"",
        "B = \"(hidden)\"",
        "env.D",
    ] {
        assert!(shown.contains(kept), "{kept} is missing in {shown}");
    }
    assert!(!super::change::without_env("env = secret-8").contains("secret-"));
}

/// `BEADSPEC_TEST_CITY` is a throwaway city that is not running, with the pack `bd`, and
/// `BEADSPEC_TEST_GC_HOME` the folder of Gas City with its downloaded packs.
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_GC, BEADSPEC_TEST_GC_HOME and BEADSPEC_TEST_CITY"]
async fn real_gc_takes_settings_patches_and_a_folder_and_gives_them_back() {
    let variable = |name: &str| PathBuf::from(std::env::var(name).expect(name));
    let city = variable("BEADSPEC_TEST_CITY");
    let gas = GasCity::new(LocalTools {
        gc_home: Some(variable("BEADSPEC_TEST_GC_HOME")),
        gc: Some(variable("BEADSPEC_TEST_GC")),
    });
    let temp = tempfile::tempdir().unwrap();
    let changes = PackChanges::new(Some(temp.path().to_owned()));
    let texts = || ["city.toml", "pack.toml"].map(|file| fs::read(city.join(file)).unwrap());
    let before = texts();
    let address = city.to_string_lossy().into_owned();
    let shown = gas.city_settings(&address, &changes).await.unwrap();
    assert!(shown.check.ok, "{:?}", shown.check);
    let agents = shown.offers.iter().find(|o| o.kind == PatchKind::Agent);
    let dog = agents.unwrap().targets.iter().find(|t| t.name == "bd.dog");
    let place = PatchPlace {
        file: "city.toml".into(),
        kind: PatchKind::Agent,
        at: None,
        name: dog.unwrap().name.clone(),
        rig: None,
    };
    let values = |key: &str, value: &str| {
        vec![SettingValue {
            key: key.into(),
            value: Some(value.into()),
        }]
    };
    let folder = temp.path().join("extra");
    fs::create_dir_all(&folder).unwrap();
    fs::write(
        folder.join("pack.toml"),
        "[pack]\nname = \"extra\"\nschema = 2\n",
    )
    .unwrap();
    let edits = [
        CityEdit::Values {
            values: values("session.startup_timeout", "90s"),
        },
        CityEdit::Patch {
            place,
            values: values("idle_timeout", "2h"),
        },
        CityEdit::Storage {
            path: Some(String::new()),
        },
    ];
    let mut tried: Vec<_> = edits
        .into_iter()
        .map(|edit| PackChange::Settings {
            title: "Test".into(),
            edits: vec![edit],
        })
        .collect();
    let folder = folder.to_string_lossy();
    tried.push(PackChange::Add(PackWanted {
        name: "extra".into(),
        ..other(&folder)
    }));
    for change in tried {
        let preview = gas.preview_pack_change(&address, change, &changes);
        let preview = preview.await.unwrap();
        assert_eq!(preview.refused, None);
        let done = gas.apply_pack_change(&address, &preview.id, &changes).await;
        assert_eq!(done.unwrap().undone, None);
        assert_ne!(texts(), before);
        let shown = gas.city_settings(&address, &changes).await.unwrap();
        assert!(shown.check.ok, "{:?}", shown.check);
        if let Some(patch) = shown.patches.first() {
            assert_eq!(patch.place.name, "bd.dog");
            let mut origins = shown.origins.iter();
            let dog = origins.find(|one| one.name == "bd.dog").unwrap();
            let mut idle = dog.values.iter().filter(|one| one.key == "idle_timeout");
            assert!(idle.any(|one| one.patched && one.from == "city.toml"));
        }
        gas.undo_pack_change(&address, &changes).await.unwrap();
        assert_eq!(texts(), before);
    }
    let mirror = PackChange::Settings {
        title: "Test".into(),
        edits: vec![CityEdit::Values {
            values: values("events.mirror.path", "/srv/events.jsonl"),
        }],
    };
    let mirror = gas.preview_pack_change(&address, mirror, &changes).await;
    let refused = mirror.unwrap().refused.unwrap();
    assert_eq!(refused.reason, PackRefusalReason::UnknownSetting);
}
