//! For which coding agents OpenSpec is set up, and which old files a setup would remove.
use super::{cli_problem, string, OpenSpec, Path, PathBuf, Settings, Value};
use std::collections::HashSet;
use std::sync::LazyLock;

/// Skills of OpenSpec that one coding agent finds.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct InstalledSkills {
    /// Its id in OpenSpec, such as `claude`.
    pub tool: String,
    pub name: String,
    pub folder: String,
    /// Only older skills, and those for all projects, say which version they come from.
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SetupFile {
    pub path: String,
    /// `add`, `update` or `delete`.
    pub action: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct OpenSpecSetup {
    /// The project has a folder `openspec`.
    pub has_folder: bool,
    pub project: Vec<InstalledSkills>,
    /// Skills for all projects of this user.
    pub computer: Vec<InstalledSkills>,
    /// What changes when OpenSpec refreshes its files here and removes the ones of old versions.
    pub changes: Vec<SetupFile>,
    /// Why the changes are not known.
    pub problem: Option<String>,
}

#[derive(serde::Deserialize)]
struct Tool {
    id: String,
    name: String,
    /// Where it looks for skills in a project.
    folder: String,
    /// Where OpenSpec links the skills for all projects. The others read `.agents/skills`.
    home: Option<String>,
}

/// From OpenSpec 2.4.2.
static TOOLS: LazyLock<Vec<Tool>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../src/lib/openspec/tools.json"
    )))
    .expect("the list of tools is valid")
});

const SHARED: &str = ".agents/skills";
/// Old versions put a marked block into these files.
const MARKED_FILES: [&str; 8] = [
    "CLAUDE.md",
    "CLINE.md",
    "CODEBUDDY.md",
    "COSTRICT.md",
    "QODER.md",
    "IFLOW.md",
    "AGENTS.md",
    "QWEN.md",
];
const DRY_RUN: [&str; 4] = ["update", "--dry-run", "--force", "--json"];

/// What was found, independent of the kind of computer.
#[derive(Debug, Default, PartialEq)]
struct Found {
    has_folder: bool,
    /// The tools that OpenSpec noted in the project.
    listed: Vec<String>,
    /// Folders with skills of OpenSpec, and the version in them.
    project: Vec<(String, Option<String>)>,
    home: Vec<(String, Option<String>)>,
    /// The notes of the program that installs skills for all projects.
    lock: Value,
}

fn folders(of: impl Fn(&'static Tool) -> Option<&'static str>) -> Vec<&'static str> {
    let mut seen = HashSet::new();
    std::iter::once(SHARED)
        .chain(TOOLS.iter().filter_map(of))
        .filter(|folder| seen.insert(*folder))
        .collect()
}

fn project_folders() -> Vec<&'static str> {
    folders(|tool| Some(&tool.folder))
}

fn home_folders() -> Vec<&'static str> {
    folders(|tool| tool.home.as_deref())
}

fn version_in(skill: &str) -> Option<String> {
    let line = skill
        .lines()
        .find_map(|line| line.trim().strip_prefix("generatedBy:"))?;
    let version = line.trim().trim_matches(['"', '\'']);
    (!version.is_empty()).then(|| version.to_owned())
}

fn look_here(project: &Path, home: Option<&Path>, state: Option<PathBuf>) -> Found {
    let look = |root: &Path, folders: Vec<&str>| {
        let skills = |folder: &str| {
            let mut texts: Vec<_> = std::fs::read_dir(root.join(folder))
                .ok()?
                .flatten()
                .filter(|entry| entry.file_name().to_string_lossy().starts_with("openspec"))
                .filter_map(|entry| std::fs::read_to_string(entry.path().join("SKILL.md")).ok())
                .collect();
            texts.sort();
            (!texts.is_empty()).then(|| texts.iter().find_map(|text| version_in(text)))
        };
        folders
            .into_iter()
            .filter_map(|folder| Some((folder.to_owned(), skills(folder)?)))
            .collect()
    };
    let target = std::fs::read_to_string(project.join(SHARED).join(".openspec-target"));
    let lock = state
        .map(|state| state.join("skills/.skill-lock.json"))
        .or_else(|| Some(home?.join(".agents/.skill-lock.json")))
        .and_then(|path| std::fs::read(path).ok());
    Found {
        has_folder: project.join("openspec").is_dir(),
        listed: listed(&target.unwrap_or_default()),
        project: look(project, project_folders()),
        home: home.map_or_else(Vec::new, |home| look(home, home_folders())),
        lock: lock
            .and_then(|text| serde_json::from_slice(&text).ok())
            .unwrap_or_default(),
    }
}

/// One tool per line, with a remark behind some of them.
fn listed(target: &str) -> Vec<String> {
    target
        .lines()
        .filter_map(|line| line.split_whitespace().next())
        .map(str::to_owned)
        .collect()
}

/// The same for a computer with a POSIX shell. Prints one fact per line.
fn look_script() -> String {
    format!(
        r#"look() {{
  kind=$1 root=$2; shift 2
  for folder; do
    set -- "$root/$folder"/openspec*/SKILL.md
    [ -f "$1" ] || continue
    version=$(sed -n 's/^ *generatedBy: *["'\'']\{{0,1\}}\([0-9A-Za-z.+-]*\).*/\1/p' "$@" 2>/dev/null | head -n 1)
    printf '%s\t%s\t%s\n' "$kind" "$folder" "$version"
  done
}}
[ -d openspec ] && echo folder
sed 's/^/listed	/' {SHARED}/.openspec-target 2>/dev/null
look project . {project}
look home "$HOME" {home}
lock=$HOME/.agents/.skill-lock.json
[ -n "$XDG_STATE_HOME" ] && lock=$XDG_STATE_HOME/skills/.skill-lock.json
[ -f "$lock" ] && printf 'lock\t%s\n' "$(tr -d '\n\r' <"$lock")"
exit 0
"#,
        project = project_folders().join(" "),
        home = home_folders().join(" "),
    )
}

fn read_facts(text: &str) -> Found {
    let mut found = Found::default();
    for line in text.lines() {
        let (kind, rest) = line.split_once('\t').unwrap_or((line, ""));
        let skills = || {
            let (folder, version) = rest.split_once('\t').unwrap_or((rest, ""));
            let version = (!version.is_empty()).then(|| version.to_owned());
            (folder.to_owned(), version)
        };
        match kind {
            "folder" => found.has_folder = true,
            "listed" => found.listed.extend(listed(rest)),
            "project" => found.project.push(skills()),
            "home" => found.home.push(skills()),
            "lock" => found.lock = serde_json::from_str(rest).unwrap_or_default(),
            _ => {}
        }
    }
    found
}

impl Found {
    fn in_project(&self) -> Vec<InstalledSkills> {
        let version = |folder: &str| {
            let found = self.project.iter().find(|(other, _)| other == folder);
            found.map(|(_, version)| version.clone())
        };
        let mut tools: Vec<InstalledSkills> = self
            .listed
            .iter()
            .map(|id| {
                let tool = TOOLS.iter().find(|tool| tool.id == *id);
                let own = tool
                    .map(|tool| tool.folder.as_str())
                    .filter(|folder| version(folder).is_some())
                    .unwrap_or(SHARED);
                InstalledSkills {
                    tool: id.clone(),
                    name: tool.map_or_else(|| id.clone(), |tool| tool.name.clone()),
                    folder: own.into(),
                    version: version(own).flatten(),
                }
            })
            .collect();
        // Versions before 2.0 kept no list. Then the folder says which tool it is for.
        for (folder, version) in &self.project {
            let is_named = tools.iter().any(|tool| tool.folder == *folder);
            if !is_named && (folder != SHARED || tools.is_empty()) {
                tools.extend(by_folder(
                    folder,
                    |tool| Some(&tool.folder),
                    version.clone(),
                ));
            }
        }
        tools
    }

    fn in_home(&self) -> Vec<InstalledSkills> {
        let version = self.lock["skills"].as_object().and_then(|skills| {
            let ours = |(name, skill): &(&String, &Value)| {
                name.starts_with("openspec") && skill["source"] == "Fission-AI/OpenSpec"
            };
            let (_, skill) = skills.iter().find(ours)?;
            Some(string(&skill["ref"]).trim_start_matches('v').to_owned())
        });
        self.home
            .iter()
            .filter_map(|(folder, own)| {
                let version = own.clone().or_else(|| version.clone());
                by_folder(folder, |tool| tool.home.as_deref(), version)
            })
            .collect()
    }
}

fn by_folder(
    folder: &str,
    of: impl Fn(&'static Tool) -> Option<&'static str>,
    version: Option<String>,
) -> Option<InstalledSkills> {
    let tool = TOOLS.iter().find(|tool| {
        if folder == SHARED {
            tool.id == "agents"
        } else {
            of(tool) == Some(folder)
        }
    })?;
    Some(InstalledSkills {
        tool: tool.id.clone(),
        name: tool.name.clone(),
        folder: folder.into(),
        version,
    })
}

/// A setup removes files of old versions without asking. An update can say what it would remove,
/// but only where a folder `openspec` exists. Without one, it looks at a copy of these files.
async fn dry_run(cli: &OpenSpec, has_folder: bool) -> Result<Value, String> {
    if has_folder {
        return cli.json(&DRY_RUN).await;
    }
    match cli {
        OpenSpec::Local { program, dir } => {
            let project = dir.clone();
            let copy = tokio::task::spawn_blocking(move || copy_old_files(&project))
                .await
                .map_err(|error| error.to_string())?
                .map_err(|error| format!("Could not look for old files: {error}"))?;
            let cli = OpenSpec::Local {
                program: program.clone(),
                dir: copy.path().into(),
            };
            cli.json(&DRY_RUN).await
        }
        OpenSpec::Remote(remote) => {
            let text = remote.script(&dry_run_script(), &[]).await?;
            serde_json::from_str(&text).map_err(|error| error.to_string())
        }
    }
}

fn is_ours(name: &str) -> bool {
    name.contains("openspec") || name.contains("opsx")
}

/// The files of old versions are at most four folders deep, below folders that start with a dot.
fn copy_old_files(project: &Path) -> std::io::Result<tempfile::TempDir> {
    fn walk(from: &Path, to: &Path, depth: u8, ours: bool) -> std::io::Result<()> {
        for entry in std::fs::read_dir(from)?.flatten() {
            let name = entry.file_name();
            let ours = ours || is_ours(&name.to_string_lossy());
            let kind = entry.file_type()?;
            if kind.is_dir() && depth < 4 {
                walk(&entry.path(), &to.join(&name), depth + 1, ours)?;
            } else if kind.is_file() && ours {
                std::fs::create_dir_all(to)?;
                std::fs::copy(entry.path(), to.join(&name))?;
            }
        }
        Ok(())
    }
    let copy = tempfile::tempdir()?;
    std::fs::create_dir(copy.path().join("openspec"))?;
    for name in MARKED_FILES {
        let file = project.join(name);
        if file.is_file() {
            std::fs::copy(file, copy.path().join(name))?;
        }
    }
    for entry in std::fs::read_dir(project)?.flatten() {
        let name = entry.file_name();
        let is_dir = entry.file_type()?.is_dir();
        if is_dir && name != ".git" && name.to_string_lossy().starts_with('.') {
            walk(&entry.path(), &copy.path().join(&name), 1, false)?;
        }
    }
    Ok(copy)
}

fn dry_run_script() -> String {
    format!(
        r#"copy=$(mktemp -d) || exit 1
trap 'rm -rf "$copy"' EXIT
export copy
mkdir "$copy/openspec"
for file in {files}; do [ -f "$file" ] && cp "$file" "$copy/"; done
find . -maxdepth 5 -path ./.git -prune -o -type f -path './.*' \( -path '*openspec*' -o -path '*opsx*' \) \
  -exec sh -c 'for file; do mkdir -p "$copy/${{file%/*}}" && cp "$file" "$copy/$file"; done' sh {{}} + 2>/dev/null
cd "$copy" && {command}
"#,
        files = MARKED_FILES.join(" "),
        command = super::program::remote_openspec(&DRY_RUN).join(" "),
    )
}

fn read_changes(output: &Value) -> Result<Vec<SetupFile>, String> {
    if let Some(problem) = cli_problem(output) {
        return Err(problem.message);
    }
    let changes = output["changes"]
        .as_array()
        .ok_or("This OpenSpec version does not say what an update changes. Update OpenSpec.")?;
    Ok(changes
        .iter()
        .map(|change| SetupFile {
            path: string(&change["path"]).replace('\\', "/"),
            action: string(&change["action"]),
        })
        // Its global settings, where it notes the selected workflows, are not part of a setup.
        .filter(|file| !file.path.ends_with("openspec/config.json"))
        .collect())
}

async fn read(cli: &OpenSpec) -> Result<OpenSpecSetup, String> {
    let found = match cli {
        OpenSpec::Local { dir, .. } => {
            let dir = dir.clone();
            let state = std::env::var_os("XDG_STATE_HOME").filter(|state| !state.is_empty());
            let look = move || {
                let home = crate::paths::home_dir();
                look_here(&dir, home.as_deref(), state.map(PathBuf::from))
            };
            tokio::task::spawn_blocking(look)
                .await
                .map_err(|error| error.to_string())?
        }
        OpenSpec::Remote(remote) => read_facts(&remote.script(&look_script(), &[]).await?),
    };
    let changes = match dry_run(cli, found.has_folder).await {
        Ok(output) => read_changes(&output),
        Err(problem) => Err(problem),
    };
    let (changes, problem) = match changes {
        Ok(changes) => (changes, None),
        Err(problem) => (vec![], Some(problem)),
    };
    Ok(OpenSpecSetup {
        has_folder: found.has_folder,
        project: found.in_project(),
        computer: found.in_home(),
        changes,
        problem,
    })
}

/// For which coding agents OpenSpec is set up here, and what a new setup would clean up.
#[tauri::command]
pub async fn read_open_spec_setup(
    project_path: String,
    settings: Settings<'_>,
) -> Result<OpenSpecSetup, String> {
    read(&OpenSpec::new(&project_path, &settings)?).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str, text: &str) {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn names(tools: &[InstalledSkills]) -> Vec<(&str, &str, Option<&str>)> {
        tools
            .iter()
            .map(|tool| (&*tool.name, &*tool.folder, tool.version.as_deref()))
            .collect()
    }

    const LOCK: &str = r#"{"version":3,"skills":{
        "other":{"source":"someone/else","ref":"v9"},
        "openspec":{"source":"Fission-AI/OpenSpec","ref":"v2.4.2"}}}"#;

    #[test]
    fn names_the_tools_of_a_project_and_of_the_computer() {
        let folder = tempfile::tempdir().unwrap();
        let (project, home) = (folder.path().join("project"), folder.path().join("home"));
        write(&project, "openspec/config.yaml", "schema: spec-driven");
        write(
            &project,
            ".agents/skills/.openspec-target",
            "claude own-files\ncodex\nnew-tool\n",
        );
        for path in [
            ".agents/skills/openspec/SKILL.md",
            ".claude/skills/openspec/SKILL.md",
        ] {
            write(&project, path, "---\nname: openspec\n---\n");
        }
        // Written by a version before 2.0, which had no list.
        write(
            &project,
            ".cursor/skills/openspec-explore/SKILL.md",
            "---\nmetadata:\n  generatedBy: \"1.2.0\"\n---\n",
        );
        write(&project, ".gemini/skills/mine/SKILL.md", "mine");
        write(&home, ".agents/skills/openspec/SKILL.md", "text");
        write(&home, ".claude/skills/openspec/SKILL.md", "text");
        write(&home, ".agents/.skill-lock.json", LOCK);

        let found = look_here(&project, Some(&home), None);
        assert!(found.has_folder);
        assert_eq!(
            names(&found.in_project()),
            [
                ("Claude Code", ".claude/skills", None),
                ("Codex", SHARED, None),
                ("new-tool", SHARED, None),
                ("Cursor", ".cursor/skills", Some("1.2.0")),
            ]
        );
        assert_eq!(
            names(&found.in_home()),
            [
                (
                    "Other tools that read .agents/skills",
                    SHARED,
                    Some("2.4.2")
                ),
                ("Claude Code", ".claude/skills", Some("2.4.2")),
            ]
        );

        // The script for other computers finds the same.
        #[cfg(unix)]
        {
            let output = std::process::Command::new("sh")
                .args(["-c", &look_script()])
                .current_dir(&project)
                .env("HOME", &home)
                .env_remove("XDG_STATE_HOME")
                .output()
                .unwrap();
            assert_eq!(read_facts(&String::from_utf8_lossy(&output.stdout)), found);
        }

        let empty = look_here(&folder.path().join("nothing"), None, None);
        assert_eq!(empty, Found::default());
        assert!(empty.in_project().is_empty() && empty.in_home().is_empty());
    }

    /// An `openspec` that names the files next to it as the ones to delete.
    #[cfg(unix)]
    const LISTS_FILES: &str = r#"#!/bin/sh
[ -d openspec ] || exit 1
printf '{"changes":['
find . -type f | LC_ALL=C sort | sed 's/^..//;s/.*/{"path":"&","action":"delete"},/' | tr -d '\n' | sed 's/,$//'
printf ']}'
"#;

    #[cfg(unix)]
    #[tokio::test]
    async fn looks_for_old_files_in_a_copy_when_there_is_no_folder_yet() {
        let folder = tempfile::tempdir().unwrap();
        let project = folder.path().join("a project");
        for path in [
            "AGENTS.md",
            "README.md",
            "src/openspec.md",
            ".claude/commands/openspec/apply.md",
            ".claude/commands/mine.md",
            ".cursor/commands/openspec-apply.md",
            ".opencode/command/opsx-new.md",
            ".git/openspec",
        ] {
            write(&project, path, "text");
        }
        let bin = folder.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        let program = bin.join("openspec");
        crate::test_programs::write_program(&program, LISTS_FILES);
        let expected = [
            ".claude/commands/openspec/apply.md",
            ".cursor/commands/openspec-apply.md",
            ".opencode/command/opsx-new.md",
            "AGENTS.md",
        ];
        let paths = |output: &Value| -> Vec<String> {
            let changes = read_changes(output).unwrap();
            changes.into_iter().map(|change| change.path).collect()
        };

        let cli = OpenSpec::Local {
            program,
            dir: project.clone(),
        };
        assert_eq!(paths(&dry_run(&cli, false).await.unwrap()), expected);
        assert!(!project.join("openspec").exists());

        // The same on another computer.
        let address = crate::commands::spec_review::remote::test_host::address(&bin, &project);
        let cli = OpenSpec::at(&address, "").unwrap();
        assert_eq!(paths(&dry_run(&cli, false).await.unwrap()), expected);
        let setup = read(&cli).await.unwrap();
        assert_eq!((setup.has_folder, setup.problem), (false, None));
        assert_eq!(setup.changes.len(), expected.len());
        assert!(!project.join("openspec").exists());
    }

    #[test]
    fn leaves_the_global_settings_out_and_passes_on_a_refusal() {
        let output = serde_json::json!({"changes": [
            {"path": "~/.config/openspec/config.json", "action": "add"},
            {"path": ".claude\\commands\\openspec\\apply.md", "action": "delete"},
        ]});
        assert_eq!(
            read_changes(&output).unwrap(),
            [SetupFile {
                path: ".claude/commands/openspec/apply.md".into(),
                action: "delete".into()
            }]
        );
        let refusal = serde_json::json!({"status": [
            {"severity": "error", "code": "x", "message": "The settings cannot be read"}
        ]});
        assert_eq!(
            read_changes(&refusal).unwrap_err(),
            "The settings cannot be read"
        );
        assert!(read_changes(&Value::Null).is_err());
    }

    #[tokio::test]
    #[ignore = "requires openspec on PATH and a disposable HOME"]
    async fn the_listed_files_are_the_ones_that_a_real_setup_deletes() {
        const BLOCK: &str = "<!-- OPENSPEC:START -->\nold\n<!-- OPENSPEC:END -->\nmine\n";
        for has_folder in [false, true] {
            let folder = tempfile::tempdir().unwrap();
            let project = folder.path().to_owned();
            for path in [
                ".claude/commands/openspec/apply.md",
                ".cursor/commands/openspec-apply.md",
                "AGENTS.md",
            ] {
                write(&project, path, BLOCK);
            }
            write(&project, ".claude/commands/openspec/own.md", "own");
            if has_folder {
                write(&project, "openspec/AGENTS.md", BLOCK);
            }
            let cli = OpenSpec::Local {
                program: super::super::find_openspec("").unwrap(),
                dir: project.clone(),
            };
            let before = read(&cli).await.unwrap();
            assert_eq!((before.has_folder, &before.problem), (has_folder, &None));
            let deleted: Vec<_> = before
                .changes
                .iter()
                .filter(|change| change.action == "delete")
                .collect();
            assert_eq!(deleted.len(), if has_folder { 3 } else { 2 });

            let args = ["init", "--tools", "claude,codex", "--scope", "project"];
            let output = std::process::Command::new(super::super::find_openspec("").unwrap())
                .args(args)
                .arg("--no-animation")
                .current_dir(&project)
                .envs(crate::tool_privacy::OPT_OUT)
                .envs(super::super::program::OPENSPEC_ENVIRONMENT)
                .stdin(std::process::Stdio::null())
                .output()
                .unwrap();
            assert!(output.status.success(), "{output:?}");
            for file in deleted {
                assert!(!project.join(&file.path).exists(), "{}", file.path);
            }
            assert!(project.join(".claude/commands/openspec/own.md").exists());
            let agents = std::fs::read_to_string(project.join("AGENTS.md")).unwrap();
            assert!(agents.contains("mine") && !agents.contains("OPENSPEC:START"));

            let after = read(&cli).await.unwrap();
            let tools: Vec<_> = after.project.iter().map(|tool| &*tool.tool).collect();
            assert_eq!(tools, ["claude", "codex"]);
            assert_eq!(after.changes, []);
        }
    }
}
