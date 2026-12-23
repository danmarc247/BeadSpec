use super::super::host::LocalTools;
use super::*;
use std::fs;

struct Machine {
    _temp: tempfile::TempDir,
    root: PathBuf,
}

impl Machine {
    fn new() -> Self {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::create_dir(root.join("gc-home")).unwrap();
        Self { _temp: temp, root }
    }
    fn path(&self, name: &str) -> String {
        join(&self.root.to_string_lossy(), name)
    }
    fn host(&self) -> Host {
        Host::Local(LocalTools {
            gc_home: Some(self.root.join("gc-home")),
            gc: None,
        })
    }
    fn write(&self, name: &str, content: &str) {
        let path = PathBuf::from(self.path(name));
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }
    fn folder(&self, name: &str) {
        fs::create_dir_all(self.path(name)).unwrap();
    }
    fn city(&self, name: &str, rigs: &[(&str, &str)]) {
        let config: String = rigs
            .iter()
            .map(|(rig, _)| format!("[[rigs]]\nname = '{rig}'\n"))
            .collect();
        let site: String = rigs
            .iter()
            .map(|(rig, folder)| {
                format!("[[rig]]\nname = '{rig}'\npath = '{}'\n", self.path(folder))
            })
            .collect();
        self.write(&format!("{name}/city.toml"), &config);
        self.write(&format!("{name}/.gc/site.toml"), &site);
    }
    fn register(&self, names: &[&str]) {
        let cities: String = names
            .iter()
            .map(|name| {
                format!(
                    "[[cities]]\nname = '{name}'\npath = '{}'\n",
                    self.path(name)
                )
            })
            .collect();
        self.write("gc-home/cities.toml", &cities);
    }
    async fn detect(&self, project: &str) -> Detection {
        detect(&self.host(), &self.path(project)).await.unwrap()
    }
}

#[test]
fn recorded_city_files_give_rigs_with_folders_and_prefixes() {
    let city = city_from_files(
        None,
        "/work/demo-city".into(),
        true,
        Some(include_str!("../../tests/fixtures/gascity/files/city.toml")),
        Some(include_str!("../../tests/fixtures/gascity/files/site.toml")),
        Some(include_str!(
            "../../tests/fixtures/gascity/files/routes.jsonl"
        )),
    );
    assert_eq!(city.name, "demo-city");
    assert_eq!(city.prefix.as_deref(), Some("dc"));
    let rigs: Vec<_> = city
        .rigs
        .iter()
        .map(|rig| {
            (
                rig.name.as_str(),
                rig.path.as_deref(),
                rig.prefix.as_deref(),
            )
        })
        .collect();
    // alpha's prefix is derived by gc and only recorded in routes.jsonl.
    assert_eq!(
        rigs,
        vec![
            ("alpha", Some("/work/alpha"), Some("al")),
            ("beta", Some("/work/beta"), Some("bt")),
        ]
    );
    let mut problems = Vec::new();
    let registry = include_str!("../../tests/fixtures/gascity/files/cities.toml");
    assert_eq!(
        parse_registry(registry, &mut problems),
        vec![(Some("demo-city".into()), "/work/demo-city".into())]
    );
    assert_eq!(
        gt_root(include_str!("../../tests/fixtures/gascity/files/rig.env")).as_deref(),
        Some("/work/demo-city")
    );
}

#[test]
fn issue_ids_map_to_the_rig_with_the_longest_prefix() {
    let mut city = city_from_files(
        None,
        "/work/demo-city".into(),
        true,
        Some("[[rigs]]\nname='app'\nprefix='app'\npath='/work/app'\n[[rigs]]\nname='web'\nprefix='app-web'\npath='/work/web'"),
        None,
        Some(r#"{"prefix":"dc","path":"."}"#),
    );
    city.rigs.iter_mut().for_each(|rig| rig.exists = true);
    let host = Host::Local(LocalTools::default());
    let project = |id: &str| city.bead(&host, id).project_path;
    assert_eq!(project("app-web-1").as_deref(), Some("/work/web"));
    assert_eq!(project("app-1").as_deref(), Some("/work/app"));
    assert_eq!(project("dc-wisp-1").as_deref(), Some("/work/demo-city"));
    assert_eq!(project("application-1"), None);
}

#[tokio::test]
async fn a_rig_and_its_subfolders_belong_to_the_registered_city() {
    let machine = Machine::new();
    machine.city("town", &[("alpha", "alpha")]);
    machine.register(&["town"]);
    machine.folder("alpha/src/deep");
    machine.folder("alphabet");
    for project in ["alpha", "alpha/src/deep"] {
        let found = machine.detect(project).await;
        assert_eq!(found.role, ProjectRole::Rig, "{project}");
        assert_eq!(found.matches[0].rig_name.as_deref(), Some("alpha"));
        assert_eq!(found.matches[0].city_name, "town");
        assert!(found.matches[0].registered);
    }
    assert_eq!(machine.detect("alphabet").await.role, ProjectRole::None);
}

#[tokio::test]
async fn the_deepest_rig_wins_even_inside_the_city_folder() {
    let machine = Machine::new();
    machine.city("town", &[("mono", "town/mono"), ("web", "town/mono/web")]);
    machine.register(&["town"]);
    machine.folder("town/mono/web/src");
    machine.folder("town/notes");
    let found = machine.detect("town/mono/web/src").await;
    assert_eq!(found.matches.len(), 1);
    assert_eq!(found.matches[0].rig_name.as_deref(), Some("web"));
    assert_eq!(machine.detect("town").await.role, ProjectRole::City);
    assert_eq!(
        machine.detect("town/notes").await.role,
        ProjectRole::InsideCity
    );
}

#[tokio::test]
async fn a_rig_in_two_cities_reports_both() {
    let machine = Machine::new();
    machine.folder("beta");
    machine.city("one", &[("beta", "beta")]);
    machine.city("two", &[("beta", "beta"), ("gone", "gone")]);
    machine.register(&["one", "two"]);
    let found = machine.detect("beta").await;
    let names: Vec<_> = found.matches.iter().map(|m| m.city_name.as_str()).collect();
    assert_eq!(names, ["one", "two"]);

    let registry = registry(&machine.host()).await.unwrap();
    let gone = &registry.cities[1].rigs[1];
    assert_eq!((gone.name.as_str(), gone.exists), ("gone", false));
}

#[tokio::test]
async fn a_stopped_city_is_found_through_the_rig_only_when_it_confirms_the_rig() {
    let machine = Machine::new();
    machine.city("town", &[("alpha", "alpha")]);
    let env = format!("GT_ROOT={}\n", machine.path("town"));
    machine.write("alpha/.beads/.env", &env);
    machine.write("copy-of-alpha/.beads/.env", &env);

    let found = machine.detect("alpha").await;
    assert_eq!(found.role, ProjectRole::Rig);
    assert!(!found.matches[0].registered);
    assert_eq!(
        machine.detect("copy-of-alpha").await.role,
        ProjectRole::None
    );
}

#[tokio::test]
async fn a_gc_folder_alone_proves_nothing_and_deleted_cities_are_kept() {
    let machine = Machine::new();
    machine.folder("project/.gc");
    machine.register(&["deleted"]);
    assert_eq!(machine.detect("project").await.role, ProjectRole::None);
    let registry = registry(&machine.host()).await.unwrap();
    assert_eq!(registry.cities[0].name, "deleted");
    assert!(!registry.cities[0].exists);
}

#[tokio::test]
async fn broken_files_are_reported_and_do_not_hide_the_city() {
    let machine = Machine::new();
    machine.write("town/city.toml", "[[rigs]\nname=");
    machine.register(&["town"]);
    let city = city(&machine.host(), &machine.path("town")).await.unwrap();
    assert!(city.exists && city.registered);
    assert_eq!(
        city.problems,
        ["Could not read city.toml: it is not valid TOML"]
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_symlinked_project_matches_its_real_rig() {
    let machine = Machine::new();
    machine.city("town", &[("alpha", "alpha")]);
    machine.register(&["town"]);
    machine.folder("alpha");
    std::os::unix::fs::symlink(machine.root.join("alpha"), machine.root.join("link")).unwrap();
    assert_eq!(machine.detect("link").await.role, ProjectRole::Rig);
}

#[test]
fn join_splits_nested_segments_for_local_and_posix_paths() {
    assert_eq!(
        join("/work/demo-city/", ".gc/site.toml"),
        "/work/demo-city/.gc/site.toml"
    );
    let expected = PathBuf::from("city")
        .join(".gc")
        .join("site.toml")
        .to_string_lossy()
        .into_owned();
    assert_eq!(join("city", ".gc/site.toml"), expected);
}

#[cfg(unix)]
#[tokio::test]
async fn a_city_registered_twice_through_a_symlink_counts_once() {
    let machine = Machine::new();
    machine.city("town", &[("alpha", "alpha")]);
    machine.folder("alpha");
    std::os::unix::fs::symlink(machine.root.join("town"), machine.root.join("town-link")).unwrap();
    machine.register(&["town", "town-link"]);

    let reg = registry(&machine.host()).await.unwrap();
    assert_eq!(reg.cities.len(), 1);
    let found = machine.detect("alpha").await;
    assert_eq!(found.matches.len(), 1);
}
