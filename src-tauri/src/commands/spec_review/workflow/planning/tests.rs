use super::*;

const TASKS: &str = "openspec/changes/add-login/tasks.md";
const DETAILS: &str = "openspec/changes/add-login/.openspec.yaml";
const SCHEMA: &str = "openspec/schemas/team/schema.yaml";

fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in files {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    dir
}

fn request<'a>(path: &'a str, text: &'a str, hash: Option<&'a str>) -> Save<'a> {
    Save {
        path,
        text,
        expected_hash: hash,
        accept_warnings: false,
        notes: Vec::new(),
    }
}

fn no_program() -> Result<OpenSpec, String> {
    Err("It is not installed.".into())
}

/// The project as a folder of this computer and, where a shell can stand in, on an SSH host.
fn places(dir: &tempfile::TempDir) -> Vec<Place> {
    let here = Place::Here(dir.path().into());
    #[cfg(unix)]
    {
        use crate::commands::spec_review::remote::test_host;
        let address = test_host::address(Path::new("/nowhere"), dir.path());
        vec![here, Place::of(&address).unwrap()]
    }
    #[cfg(not(unix))]
    vec![here]
}

async fn write(place: &Place, request: Save<'_>) -> Result<PlanningSave, String> {
    let scratch = tempfile::tempdir().unwrap();
    save(no_program(), place, request, scratch.path()).await
}

fn on_disk(dir: &tempfile::TempDir, path: &str) -> String {
    std::fs::read_to_string(dir.path().join(path)).unwrap()
}

#[test]
fn only_planning_files_have_a_kind() {
    for (path, kind) in [
        (TASKS, Kind::Text),
        ("openspec/changes/add-login/specs/a/b/spec.md", Kind::Text),
        ("openspec/changes/add-login/notes.txt", Kind::Text),
        (DETAILS, Kind::Details("add-login".into())),
        ("openspec/config.yaml", Kind::Configuration),
        ("openspec/config.yml", Kind::Configuration),
        (SCHEMA, Kind::Workflow("team".into())),
        ("openspec/schemas/team/templates/specs/spec.md", Kind::Text),
    ] {
        assert_eq!(kind_of(path).unwrap(), kind, "{path}");
    }
    for path in [
        "",
        "openspec",
        "openspec/",
        "openspec/project.md",
        "openspec/specs/auth/spec.md",
        "openspec/changes/add-login",
        "openspec/changes/archive/2026-01-02-old/tasks.md",
        "openspec/changes/--all/tasks.md",
        "openspec/changes/add-login/../../../secret",
        "openspec/changes/add-login//tasks.md",
        "openspec/changes/add-login/specs/.openspec.yaml",
        "openspec/changes/add-login/.git/config",
        "openspec/changes/add-login/a\\b.md",
        "openspec/changes/add-login/tasks.md:stream",
        "openspec/changes/add-login/tasks.md.",
        "openspec/schemas/team/other.md",
        "openspec/schemas/--help/schema.yaml",
        "openspec/schemas/a.b/templates/x.md",
        "/openspec/config.yaml",
        "src/main.rs",
    ] {
        assert!(kind_of(path).is_err(), "{path}");
    }
}

#[tokio::test]
async fn a_document_is_read_changed_and_created() {
    for at in 0..if cfg!(unix) { 2 } else { 1 } {
        let dir = project(&[(TASKS, "- [ ] 1.1 Old\r\n")]);
        let place = &places(&dir)[at];
        let file = place.read(TASKS).await.unwrap().unwrap();
        assert_eq!(file.text, "- [ ] 1.1 Old\r\n");

        // A text field turns the line ends into one character. The file keeps its own.
        let request_new = request(TASKS, "- [x] 1.1 $(id)\n- [ ] 1.2\n", Some(&file.hash));
        let saved = write(place, request_new).await.unwrap();
        assert_eq!(on_disk(&dir, TASKS), "- [x] 1.1 $(id)\r\n- [ ] 1.2\r\n");
        let now = place.read(TASKS).await.unwrap().unwrap();
        assert_eq!(saved, PlanningSave::Saved { file: now.clone() });

        // The old hash no longer fits, and an existing file is not created again.
        for hash in [Some(file.hash.as_str()), None] {
            let answer = write(place, request(TASKS, "mine", hash)).await.unwrap();
            let file = Some(now.clone());
            assert_eq!(answer, PlanningSave::Conflict { file });
        }
        // The same when the file changes between the check and the writing.
        assert!(!place.write(TASKS, Some(&file), "mine").await.unwrap());
        assert!(!place.write(TASKS, None, "mine").await.unwrap());
        assert_eq!(on_disk(&dir, TASKS), now.text);

        let spec = "openspec/changes/add-login/specs/identity/keys/spec.md";
        assert_eq!(place.read(spec).await.unwrap(), None);
        let gone = write(place, request(spec, "text", Some("hash"))).await;
        assert_eq!(gone.unwrap(), PlanningSave::Conflict { file: None });
        let created = write(place, request(spec, "## ADDED Requirements\n", None)).await;
        assert!(matches!(created, Ok(PlanningSave::Saved { .. })));
        assert_eq!(on_disk(&dir, spec), "## ADDED Requirements\n");
        let folder = dir.path().join(spec);
        let left = std::fs::read_dir(folder.parent().unwrap()).unwrap().count();
        assert_eq!(left, 1);
    }
}

#[tokio::test]
async fn what_cannot_be_saved_says_why_and_writes_nothing() {
    let dir = project(&[(TASKS, "old")]);
    let change = dir.path().join("openspec/changes/add-login");
    std::fs::write(change.join("data.md"), [0xff, 0xfe]).unwrap();
    std::fs::write(change.join("large.md"), vec![b'a'; LARGEST_FILE + 1]).unwrap();
    for place in places(&dir) {
        for (path, text, reason) in [
            (TASKS, " \n", "cannot be empty"),
            (
                "openspec/changes/gone/tasks.md",
                "x",
                "no openspec/changes/gone any more",
            ),
            (
                "openspec/schemas/none/templates/a.md",
                "x",
                "no openspec/schemas/none any more",
            ),
            ("openspec/changes/add-login/data.md", "x", "not UTF-8"),
            ("openspec/changes/add-login/large.md", "x", "larger than"),
            ("openspec/changes/add-login/tasks.md/a.md", "x", "a link or"),
        ] {
            let error = write(&place, request(path, text, None)).await.unwrap_err();
            assert!(error.contains(reason), "{error}");
        }
    }
    assert_eq!(on_disk(&dir, TASKS), "old");
    assert!(!dir.path().join("openspec/changes/gone").exists());

    let empty = tempfile::tempdir().unwrap();
    for place in places(&empty) {
        let error = place.read(TASKS).await.unwrap_err();
        assert!(error.contains("does not use OpenSpec"), "{error}");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn nothing_is_read_or_written_through_a_link() {
    let outside = project(&[("secret.md", "secret")]);
    let dir = project(&[(TASKS, "old")]);
    let change = dir.path().join("openspec/changes/add-login");
    std::os::unix::fs::symlink(outside.path(), change.join("linked")).unwrap();
    std::os::unix::fs::symlink(outside.path().join("secret.md"), change.join("link.md")).unwrap();
    for place in places(&dir) {
        for name in ["linked/secret.md", "linked/new.md", "link.md"] {
            let path = format!("openspec/changes/add-login/{name}");
            let error = place.read(&path).await.unwrap_err();
            assert!(error.contains("through a link"), "{error}");
            assert!(place.write(&path, None, "x").await.is_err(), "{name}");
        }
    }
    assert_eq!(on_disk(&outside, "secret.md"), "secret");
    assert!(!outside.path().join("new.md").exists());
}

/// An OpenSpec that answers each command with the file of that name.
#[cfg(unix)]
fn fake(answers: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (name, text) in answers {
        std::fs::write(dir.path().join(name), text).unwrap();
    }
    let here = dir.path().display();
    crate::test_programs::write_program(
        &dir.path().join("openspec"),
        format!(
            "#!/bin/sh\necho \"in $(pwd)\" >> '{here}/calls'\necho \"$*\" >> '{here}/calls'\ngrep -h version: openspec/schemas/team/schema.yaml >> '{here}/calls' 2>/dev/null\n[ -f '{here}/'$1.err ] && cat '{here}/'$1.err >&2\nsed \"s#COPY#$(pwd)#g\" '{here}/'$1\n"
        ),
    );
    dir
}

#[cfg(unix)]
fn local(program: &tempfile::TempDir, dir: &Path) -> Result<OpenSpec, String> {
    let program = program.path().join("openspec");
    let dir = dir.into();
    Ok(OpenSpec::Local { program, dir })
}

#[cfg(unix)]
const SCHEMAS: &str = r#"[{"name":"spec-driven","artifacts":["proposal","tasks"]}]"#;

#[cfg(unix)]
#[tokio::test]
async fn a_configuration_with_errors_is_not_saved_and_warnings_ask_first() {
    const PATH: &str = "openspec/config.yaml";
    let dir = project(&[(PATH, "schema: spec-driven\n")]);
    let place = Place::Here(dir.path().into());
    let hash = crate::commands::spec_review::hex_hash(b"schema: spec-driven\n");
    let scratch = tempfile::tempdir().unwrap();
    let problems = |errors: &[&str], warnings: &[&str]| PlanningSave::Problems {
        errors: errors.iter().map(|s| (*s).to_owned()).collect(),
        warnings: warnings.iter().map(|s| (*s).to_owned()).collect(),
    };

    let broken = fake(&[(
        "instructions",
        r#"{"lifecycleError":{"issues":["Could not parse COPY/openspec/config.yaml (line 2)."]}}"#,
    )]);
    let answer = save(
        local(&broken, dir.path()),
        &place,
        request(PATH, "schema: [", Some(&hash)),
        scratch.path(),
    )
    .await
    .unwrap();
    let message = format!("Could not parse {}/{PATH} (line 2).", dir.path().display());
    assert_eq!(answer, problems(&[&message], &[]));

    let ignored = fake(&[
        ("instructions", "{}"),
        ("instructions.err", "Invalid 'context' field in config\n"),
        ("schemas", SCHEMAS),
    ]);
    let text = "schema: nope\ncontext: [a]\nrules:\n  poem:\n    - Rhyme\n";
    let answer = save(
        local(&ignored, dir.path()),
        &place,
        request(PATH, text, Some(&hash)),
        scratch.path(),
    )
    .await
    .unwrap();
    assert_eq!(
        answer,
        problems(
            &[
                "Invalid 'context' field in config",
                "There is no workflow “nope”. Available: spec-driven."
            ],
            &["The rules for “poem” have no effect, because no workflow has such a document."]
        )
    );

    let fine = fake(&[("instructions", "{}"), ("schemas", SCHEMAS)]);
    let text = "schema: spec-driven\nrules:\n  poem:\n    - Rhyme\n";
    for accept_warnings in [false, true] {
        assert_eq!(on_disk(&dir, PATH), "schema: spec-driven\n");
        let answer = save(
            local(&fine, dir.path()),
            &place,
            Save {
                accept_warnings,
                ..request(PATH, text, Some(&hash))
            },
            scratch.path(),
        )
        .await
        .unwrap();
        assert_eq!(
            matches!(answer, PlanningSave::Saved { .. }),
            accept_warnings
        );
    }
    assert_eq!(on_disk(&dir, PATH), text);
    // The copies are gone.
    assert_eq!(std::fs::read_dir(scratch.path()).unwrap().count(), 0);
}

#[cfg(unix)]
#[tokio::test]
async fn details_and_workflows_are_checked_with_their_own_commands() {
    let dir = project(&[
        (DETAILS, "schema: spec-driven\n"),
        (SCHEMA, "name: team\n"),
        ("openspec/schemas/team/templates/a.md", "a"),
    ]);
    let scratch = tempfile::tempdir().unwrap();
    let program = fake(&[
        (
            "status",
            r#"{"status":[{"severity":"error","message":"Invalid metadata: [{\"path\":[\"created\"],\"message\":\"must be a date\"}]"}]}"#,
        ),
        (
            "schema",
            r#"{"valid":false,"issues":[{"level":"error","message":"Template 'b.md' not found"},{"level":"warning","message":"odd"}]}"#,
        ),
    ]);
    let ssh = {
        use crate::commands::spec_review::remote::test_host;
        let address = test_host::address(program.path(), dir.path());
        OpenSpec::at(&address, "").unwrap()
    };
    for cli in [local(&program, dir.path()).unwrap(), ssh] {
        let _ = std::fs::remove_file(program.path().join("calls"));
        let check = |path, text| judge(&cli, scratch.path(), path, text);
        let details = check(DETAILS, "schema: spec-driven\ncreated: x\n").await;
        assert_eq!(details.errors, ["created: must be a date"]);
        let schema = check(SCHEMA, "name: team\nversion: $(id)\n").await;
        assert_eq!(schema.errors, ["Template 'b.md' not found"]);
        assert_eq!(schema.warnings, ["odd"]);
        let calls = std::fs::read_to_string(program.path().join("calls")).unwrap();
        // The copy has the new text and what the check needs, and is gone afterwards.
        let (folders, calls): (Vec<_>, Vec<_>) =
            calls.lines().partition(|line| line.starts_with("in "));
        assert_eq!(
            calls,
            [
                "status --change add-login --json",
                "schema validate team --json",
                "version: $(id)"
            ]
        );
        for folder in folders {
            let folder = folder.trim_start_matches("in ");
            assert_ne!(Path::new(folder), dir.path());
            assert!(!Path::new(folder).exists());
        }
    }
    assert_eq!(on_disk(&dir, SCHEMA), "name: team\n");
}

async fn judge(cli: &OpenSpec, scratch: &Path, path: &str, text: &str) -> Findings {
    let draft = Draft {
        kind: kind_of(path).unwrap(),
        path,
        text,
        config: None,
    };
    check(Ok(cli.clone()), &draft, scratch).await.unwrap()
}

#[tokio::test]
async fn without_openspec_a_settings_file_can_be_saved_after_a_warning() {
    let dir = project(&[("openspec/changes/.keep", "")]);
    let place = Place::Here(dir.path().into());
    let path = "openspec/config.yaml";
    let answer = write(&place, request(path, "schema: x\n", None)).await;
    assert_eq!(
        answer.unwrap(),
        PlanningSave::Problems {
            errors: vec![],
            warnings: vec!["OpenSpec did not check this file. It is not installed.".into()]
        }
    );
    let request = Save {
        accept_warnings: true,
        ..request(path, "schema: x\n", None)
    };
    write(&place, request).await.unwrap();
    assert_eq!(on_disk(&dir, path), "schema: x\n");
}

/// Folders of presets are relative to the configuration, which is somewhere else in the copy.
#[cfg(unix)]
#[tokio::test]
async fn folders_of_presets_stay_the_same_in_the_copy() {
    let config = "schema: a\npresets:\n  - path: ../presets\n    use: [x]\n";
    let dir = project(&[
        ("openspec/config.yaml", config),
        (DETAILS, "schema: a\n"),
        ("presets/x.yaml", "schema: a\n"),
    ]);
    let program = tempfile::tempdir().unwrap();
    crate::test_programs::write_program(
        &program.path().join("openspec"),
        "#!/bin/sh\nfolder=$(grep -o '/[^\"]*/presets' openspec/config.yaml)\n[ -f \"$folder/x.yaml\" ] && echo '{}' || echo '{\"status\":[{\"severity\":\"error\",\"message\":\"missing\"}]}'\n",
    );
    let scratch = tempfile::tempdir().unwrap();
    let cli = local(&program, dir.path()).unwrap();
    let place = Place::Here(dir.path().into());
    let draft = Draft {
        kind: kind_of(DETAILS).unwrap(),
        path: DETAILS,
        text: "schema: a\ngoal: b\n",
        config: place.configuration().await.unwrap().1,
    };
    let findings = check(Ok(cli), &draft, scratch.path()).await.unwrap();
    assert_eq!(findings, Findings::default());
}

#[test]
fn workflows_are_listed_with_their_documents_and_texts() {
    let schema = "name: team\ndescription: Ours\nartifacts:\n  - id: brief\n    generates: brief.md\n    description: What and why\n    template: brief.md\n    requires: []\n  - id: work\n    generates: work/*.md\n    template: work/item.md\n    requires: [brief]\napply:\n  tracks: work/*.md\n";
    let dir = project(&[
        (SCHEMA, schema),
        ("openspec/schemas/team/templates/brief.md", "# Brief"),
        ("openspec/schemas/team/templates/work/item.md", "- [ ] 1"),
        ("openspec/schemas/broken/schema.yaml", "name: &x team\n"),
    ]);
    let row = |name: &str, source: &str| {
        serde_json::json!({
            "name": name, "source": source, "shadows": [{"source": "package", "path": "/x"}],
            "path": dir.path().join("openspec/schemas").join(name),
        })
    };
    let read = |row: &Value, default| {
        let texts = definitions::texts_here(Path::new(&string(&row["path"])));
        definitions::read_workflow(row, default, texts)
    };
    let team = read(&row("team", "project"), "team");
    assert_eq!((team.description.as_str(), team.is_default), ("Ours", true));
    assert_eq!(team.hides, ["package"]);
    assert_eq!(team.tasks.as_deref(), Some("work/*.md"));
    assert_eq!(team.documents[1].requires, ["brief"]);
    assert_eq!(team.documents[1].template, "work/item.md");
    let paths: Vec<_> = team.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            SCHEMA,
            "openspec/schemas/team/templates/brief.md",
            "openspec/schemas/team/templates/work/item.md"
        ]
    );
    assert_eq!(team.problem, None);
    // Paths outside the project do not look like files of the project.
    let user = read(&row("team", "user"), "other");
    assert_eq!(user.files[1].path, "templates/brief.md");
    assert!(!user.is_default);

    let broken = read(&row("broken", "project"), "team");
    assert!(broken.problem.unwrap().contains("Line 1"));
    assert_eq!(broken.files.len(), 1);
}

#[cfg(unix)]
#[tokio::test]
async fn workflows_on_an_ssh_host_are_read_there() {
    use crate::commands::spec_review::remote::test_host;
    let dir = project(&[
        ("openspec/config.yml", "schema: team\n"),
        (SCHEMA, "name: team\ndescription: Ours\n"),
        ("openspec/schemas/team/templates/b/c.md", "C"),
        ("openspec/schemas/team/templates/a.md", "A"),
        ("it's/schema.yaml", "name: other\n"),
    ]);
    let program = fake(&[(
        "schema",
        r#"[{"name":"team","source":"project","path":"COPY/openspec/schemas/team"},{"name":"other","source":"user","path":"COPY/it's"}]"#,
    )]);
    let address = test_host::address(program.path(), dir.path());
    let list = definitions::workflows(&OpenSpec::at(&address, "").unwrap())
        .await
        .unwrap();
    assert!(list[0].is_default && !list[1].is_default);
    let files: Vec<_> = list[0]
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.text.as_str()))
        .collect();
    assert_eq!(files[0], (SCHEMA, "name: team\ndescription: Ours\n"));
    assert_eq!(files[1].1, "A");
    assert_eq!(files[2], ("openspec/schemas/team/templates/b/c.md", "C"));
    assert_eq!(list[1].files[0].path, "schema.yaml");
}

#[test]
fn the_configuration_form_changes_only_its_settings() {
    let text = "schema: spec-driven\n# For all documents\ncontext: |\n  Works offline.\nrules:\n  proposal: # short\n    - Name the risk\nreferences:\n  - docs\n";
    let file = SpecFile::new("openspec/config.yaml".into(), text.into());
    let read: SettingsFile<ProjectSettings> = read_form(&file.path.clone(), Some(file));
    assert_eq!(read.other, ["references"]);
    let mut form = read.form.unwrap();
    assert_eq!(form.context, "Works offline.\n");
    assert_eq!(form.rules[0].rules, ["Name the risk"]);

    form.context = "Works offline.\nAnswers in German.\n".into();
    form.apply_guidance = vec!["Run the tests".into(), "  ".into()];
    let (text, notes) = forms::apply_form(text, &form).unwrap();
    assert!(notes.is_empty());
    assert!(text.starts_with("schema: spec-driven\n# For all documents\ncontext: |\n"));
    assert!(text.contains("proposal: # short") && text.contains("references:\n  - docs\n"));
    let again: SettingsFile<ProjectSettings> =
        read_form("x", Some(SpecFile::new("x".into(), text.clone().into())));
    form.apply_guidance.pop();
    assert_eq!(again.form.as_ref(), Some(&form));

    form.rules.clear();
    let (text, notes) = forms::apply_form(&text, &form).unwrap();
    assert!(!text.contains("rules:"));
    assert_eq!(notes, ["Comments inside “rules” will be removed."]);
}

#[test]
fn a_file_that_the_form_cannot_show_says_why() {
    for (text, reason) in [
        ("schema: 5\n", "“schema” is not text."),
        ("rules:\n  a: b\n", "“rules.a” is not a list of texts."),
        (
            "operations: x\n",
            "“operations” is not a group of settings.",
        ),
        ("context: &a x\n", "Line 1"),
    ] {
        let file = SpecFile::new("x".into(), text.into());
        let read: SettingsFile<ProjectSettings> = read_form("x", Some(file));
        assert_eq!(read.form, None);
        assert!(read.problem.unwrap().contains(reason));
    }
    let empty: SettingsFile<ProjectSettings> = read_form("x", None);
    assert_eq!(empty.form, Some(ProjectSettings::default()));
}

#[test]
fn the_details_form_reads_and_writes_every_field() {
    let text = "schema: spec-driven\ncreated: 2026-12-24\nx-tracker: 5\n";
    let mut form = ChangeDetails {
        schema: "team".into(),
        preset: String::new(),
        created: "2026-12-24".into(),
        goal: "Sign in: with a key".into(),
        affected_areas: vec!["login".into(), "42".into()],
        initiative_store: "plans".into(),
        initiative_id: "keys".into(),
        skip_specs: true,
        retire_capabilities: vec!["old/login".into()],
    };
    let (text, _) = forms::apply_form(text, &form).unwrap();
    let file = SpecFile::new("x".into(), text.clone().into());
    let read: SettingsFile<ChangeDetails> = read_form("x", Some(file));
    assert_eq!(read.form.as_ref(), Some(&form));
    assert_eq!(read.other, ["x-tracker"]);

    form.skip_specs = false;
    form.initiative_store.clear();
    form.initiative_id.clear();
    form.affected_areas.clear();
    form.retire_capabilities.clear();
    form.goal.clear();
    let (text, _) = forms::apply_form(&text, &form).unwrap();
    assert_eq!(text, "schema: team\ncreated: 2026-12-24\nx-tracker: 5\n");
}

/// Run by hand: `cargo test --lib planning -- --ignored`
#[tokio::test]
#[ignore = "requires the OpenSpec CLI on PATH"]
async fn the_real_openspec_judges_settings_files() {
    let dir = tempfile::tempdir().unwrap();
    let cli = OpenSpec::Local {
        program: super::super::find_openspec("").unwrap(),
        dir: dir.path().into(),
    };
    let run = |args: Vec<&'static str>| {
        let output = std::process::Command::new(super::super::find_openspec("").unwrap())
            .args(args)
            .current_dir(dir.path())
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
    };
    run(vec!["init", "--tools", "none"]);
    run(vec!["schema", "fork", "spec-driven", "team", "--json"]);
    run(vec!["new", "change", "add-login", "--json"]);

    let scratch = tempfile::tempdir().unwrap();
    let judge = |path, text| judge(&cli, scratch.path(), path, text);
    let config = "openspec/config.yaml";
    assert_eq!(judge(config, "schema: team\n").await, Findings::default());
    for (path, text, reason) in [
        (config, "schema: [a\n", "Could not parse"),
        (config, "schema: nope\n", "There is no workflow “nope”"),
        (config, "context: [a]\n", "Invalid 'context'"),
        (
            config,
            "presets:\n  - path: ../nowhere\n    use: [a]\n",
            "isn't on this machine",
        ),
        (DETAILS, "schema: [a\n", "Invalid YAML"),
        (DETAILS, "schema: nope\n", "Unknown schema 'nope'"),
        (
            DETAILS,
            "schema: team\ncreated: x\n",
            "created: created must be",
        ),
        (SCHEMA, "name: team\n", "Invalid schema"),
        (SCHEMA, "name: [\n", ""),
    ] {
        let findings = judge(path, text).await;
        assert!(findings.errors[0].contains(reason), "{text}: {findings:?}");
        assert!(!findings.errors[0].contains("archive-preview"));
    }
    let extra = judge(DETAILS, "schema: team\nfoo: 1\n").await;
    assert!(extra.errors.is_empty() && extra.warnings[0].contains("foo"));
    let rules = judge(config, "schema: team\nrules:\n  poem: [a]\n").await;
    assert!(rules.errors.is_empty() && rules.warnings[0].contains("“poem”"));

    let list = definitions::workflows(&cli).await.unwrap();
    let team = list.iter().find(|w| w.name == "team").unwrap();
    assert_eq!(team.documents.len(), 4);
    assert_eq!(team.files.len(), 5);
    assert!(list.iter().any(|w| w.is_default && w.source == "package"));
}
