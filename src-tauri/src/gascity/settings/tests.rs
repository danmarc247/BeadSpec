use super::*;
use crate::gascity::LocalTools;
use crate::test_programs::write_program;
use std::fs;

const CITY: &str = r#"include = ["more.toml"]
[workspace]
provider = "claude"

[providers.claude]
base = "builtin:claude"
env = { KEY = "secret-1" }

[session]
startup_timeout = "90s"

[storage.classes]
work = "work"
graph = "infra"

[storage.bindings.infra]
provider = "sqlite-beads"
path = ".gc/store"

[[patches.agent]]
name = "dog"
idle_timeout = "1h"
context_advisory = { warn = 1 }
pre_start = ["""
one
two"""]

[patches.agent.env]
TOKEN = "secret-2"

[[patches.providers]]
name = "claude"
args_append = ["--fast"]
"#;
const PACK: &str = "[pack]\nname = \"lab\"\n[[patches.rigs]]\nname = \"web\"\nsuspended = true\n";
const MORE: &str = "[events.rotation]\nenabled = false\n[session]\nstartup_timeout = \"5s\"\n";

/// The answers of gc 1.5.3 for such a city, shortened.
fn program(folder: &str) -> String {
    format!(
        r##"#!/bin/sh
[ "$1" = --city ] && shift 2
case "$*" in
  "version --json") echo '{{"version":"1.5.3"}}' ;;
  "config show --json --provenance") cat <<'JSON'
{{"ok":true,"warnings":["{folder}/city.toml: unknown field \"events.mirror\""],"validation":{{"ok":true,"errors":[],"warnings":["w"]}},
"provenance":{{"Root":"{folder}/city.toml","Sources":["{folder}/city.toml","{folder}/more.toml","{folder}/pack.toml"],"Agents":{{"mayor":"{folder}/pack.toml"}},"Rigs":{{"web":"{folder}/city.toml"}},"Workspace":{{"provider":"{folder}/city.toml"}}}},
"config":{{"Rigs":[{{"Name":"web"}}],"Providers":{{"claude":{{"Env":{{"KEY":"secret-1"}}}}}},"NamedSessions":[{{"Name":"","Template":"mayor","Dir":""}}],"GitHub":{{}}}}}}
JSON
  ;;
  "config explain") cat <<'TEXT'
Agent: web/bd.dog
  source: {folder}/city.toml
  name                           = dog                             # city.toml
  idle_timeout                   = 1h                              # city.toml
Agent: bd.dog
  source: {folder}/city.toml
  name                           = dog                             # city.toml
  idle_timeout                   = 1h                              # city.toml
  env.TOKEN                      = secret-2                        # city.toml
Agent: mayor
  source: {folder}/pack.toml
  name                           = mayor                           # pack.toml
TEXT
  ;;
  *) echo 'gc: no' >&2; exit 1 ;;
esac
"##
    )
}

async fn read(program: impl Fn(&str) -> String) -> (CitySettings, String) {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap();
    let city = root.join("lab");
    fs::create_dir_all(&city).unwrap();
    for (name, text) in [
        ("city.toml", CITY),
        ("pack.toml", PACK),
        ("more.toml", MORE),
    ] {
        fs::write(city.join(name), text).unwrap();
    }
    let path = city.to_string_lossy().into_owned();
    let gc = root.join("gc");
    write_program(&gc, program(&path));
    let gas = GasCity::new(LocalTools {
        gc_home: Some(root),
        gc: Some(gc),
    });
    let settings = gas.city_settings(&path, &PackChanges::new(None)).await;
    (settings.unwrap(), path)
}

#[tokio::test]
async fn settings_name_their_file_and_never_show_an_environment_value() {
    let (settings, path) = read(program).await;
    let find = |key: &str| {
        let all = settings.groups.iter().flat_map(|group| &group.settings);
        all.clone().find(|one| one.key == key).unwrap().clone()
    };
    let startup = find("session.startup_timeout");
    assert_eq!(
        (startup.value.as_deref(), startup.preset.as_deref()),
        (Some("90s"), Some("60s"))
    );
    assert_eq!(startup.file.as_deref(), Some("city.toml"));
    let rotation = find("events.rotation.enabled");
    assert_eq!(rotation.value.as_deref(), Some("false"));
    assert_eq!(rotation.file.as_deref(), Some("more.toml"));
    assert_eq!(find("session.socket").value, None);
    assert_eq!(
        settings.files,
        ["city.toml", "more.toml", "pack.toml"].map(|n| format!("{path}/{n}"))
    );
    assert!(settings.check.ok);
    assert_eq!(settings.check.warnings.len(), 2);
    assert_eq!(settings.storage.classes.len(), 2);
    assert_eq!(settings.storage.stores[0].provider, "sqlite-beads");
    let everything = serde_json::to_string(&settings).unwrap();
    assert!(!everything.contains("secret-"), "{everything}");
}

#[tokio::test]
async fn patches_are_listed_with_their_values_and_the_keys_that_stay() {
    let (settings, _) = read(program).await;
    let places: Vec<_> = settings
        .patches
        .iter()
        .map(|one| {
            (
                one.place.kind,
                one.place.name.as_str(),
                one.place.file.as_str(),
            )
        })
        .collect();
    assert_eq!(
        places,
        [
            (PatchKind::Agent, "dog", "city.toml"),
            (PatchKind::Provider, "claude", "city.toml"),
            (PatchKind::Rig, "web", "pack.toml"),
        ]
    );
    let dog = &settings.patches[0];
    let set: Vec<_> = dog
        .settings
        .iter()
        .filter_map(|one| Some((one.key.as_str(), one.value.as_deref()?)))
        .collect();
    assert_eq!(set, [("idle_timeout", "1h"), ("env", "TOKEN")]);
    assert_eq!(dog.others, ["context_advisory", "pre_start"]);
    let targets = |kind| {
        let offer = settings.offers.iter().find(|one| one.kind == kind).unwrap();
        let name = |one: &PatchTarget| format!("{}@{}", one.name, one.rig.as_deref().unwrap_or(""));
        offer.targets.iter().map(name).collect::<Vec<_>>()
    };
    assert_eq!(
        targets(PatchKind::Agent),
        ["bd.dog@web", "bd.dog@", "mayor@", "bd.dog@*"]
    );
    assert_eq!(targets(PatchKind::Rig), ["web@"]);
    assert_eq!(targets(PatchKind::Provider), ["claude@"]);
    assert_eq!(targets(PatchKind::NamedSession), ["mayor@"]);
}

#[tokio::test]
async fn an_origin_is_the_pack_or_the_patch_and_not_only_the_city() {
    let (settings, _) = read(program).await;
    let find = |kind, name: &str| {
        let mut all = settings.origins.iter();
        all.find(|one| one.kind == kind && one.name == name)
            .unwrap()
    };
    let value = |origin: &SettingOrigin, key: &str| {
        let one = origin.values.iter().find(|one| one.key == key).unwrap();
        (one.value.clone(), one.from.clone(), one.patched)
    };
    let dog = find(OriginKind::Agent, "bd.dog");
    assert_eq!(dog.from, "bd");
    assert_eq!(value(dog, "name"), (Some("dog".into()), "bd".into(), false));
    assert_eq!(
        value(dog, "idle_timeout"),
        (Some("1h".into()), "city.toml".into(), true)
    );
    assert_eq!(value(dog, "env.TOKEN"), (None, "city.toml".into(), true));
    // The patch is only about the agent of the city.
    let other = find(OriginKind::Agent, "web/bd.dog");
    assert!(!value(other, "idle_timeout").2);
    assert_eq!(find(OriginKind::Agent, "mayor").from, "pack.toml");
    let claude = find(OriginKind::Provider, "claude");
    assert_eq!(value(claude, "env"), (None, "city.toml".into(), false));
    assert!(value(claude, "args_append").2);
    assert!(value(find(OriginKind::Rig, "web"), "suspended").2);
    let workspace = find(OriginKind::City, "workspace");
    assert_eq!(value(workspace, "provider").0.as_deref(), Some("claude"));
}

#[tokio::test]
async fn a_configuration_with_a_mistake_is_still_listed_with_the_reason() {
    let broken = |_: &str| {
        "#!/bin/sh\n[ \"$1\" = --city ] && shift 2\n[ \"$1\" = version ] && { echo '{\"version\":\"1.5.3\"}'; exit 0; }\necho 'gc config show: applying patches: agent \"nobody\" not found' >&2; exit 1\n".to_owned()
    };
    let (settings, _) = read(broken).await;
    assert!(!settings.check.ok);
    assert!(settings.check.problems[0].contains("nobody"));
    assert_eq!(settings.patches.len(), 3);
}
