//! The stores, worksets and programs for worksets that OpenSpec knows on the computer of a project.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;

use super::{cli_problem, string, OpenSpec};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct RegisteredStore {
    pub id: String,
    /// As its own computer names it.
    pub folder: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Workset {
    pub name: String,
    /// The program that was saved with it.
    pub tool: Option<String>,
    /// The first one is the primary folder.
    pub members: Vec<WorksetMember>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct WorksetMember {
    pub name: String,
    pub path: String,
}

/// A program that can open a workset.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct WorksetTool {
    pub id: String,
    pub label: String,
    /// Why it cannot be used now.
    pub problem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct OpenSpecPlaces {
    pub stores: Vec<RegisteredStore>,
    pub worksets: Vec<Workset>,
    pub tools: Vec<WorksetTool>,
    /// The programs in the OpenSpec settings cannot be read. The built-in ones are listed.
    pub tools_problem: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Style {
    WorkspaceFile,
    AttachDirs,
}

/// An entry of `openers` in the global settings of OpenSpec.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OpenerRow {
    style: Option<Style>,
    label: Option<String>,
    command: Option<String>,
    #[serde(rename = "args")]
    _args: Option<Vec<String>>,
    #[serde(rename = "attach_flag")]
    _attach_flag: Option<String>,
}

#[derive(Debug, PartialEq)]
struct Opener {
    id: String,
    label: String,
    command: String,
    style: Style,
}

fn built_in() -> Vec<Opener> {
    [
        ("code", "VS Code", Style::WorkspaceFile),
        ("cursor", "Cursor", Style::WorkspaceFile),
        ("claude", "Claude Code", Style::AttachDirs),
        ("codex", "Codex", Style::AttachDirs),
    ]
    .map(|(id, label, style)| Opener {
        id: id.into(),
        label: label.into(),
        command: id.into(),
        style,
    })
    .into()
}

/// The built-in programs with the changes and additions from the settings, as OpenSpec does it.
fn openers(settings: &Value) -> Result<Vec<Opener>, String> {
    let mut openers = built_in();
    let rows: Option<BTreeMap<String, OpenerRow>> =
        serde_json::from_value(settings["openers"].clone())
            .map_err(|error| format!("“openers” in the OpenSpec settings is not valid: {error}"))?;
    for (id, row) in rows.unwrap_or_default() {
        let index = match openers.iter().position(|opener| opener.id == id) {
            Some(index) => index,
            None => {
                let style = row.style.ok_or_else(|| {
                    format!(
                        "“{id}” in the OpenSpec settings needs a style, such as workspace-file."
                    )
                })?;
                openers.push(Opener {
                    label: id.clone(),
                    command: id.clone(),
                    id,
                    style,
                });
                openers.len() - 1
            }
        };
        let opener = &mut openers[index];
        opener.style = row.style.unwrap_or(opener.style);
        opener.label = row.label.unwrap_or_else(|| opener.label.clone());
        opener.command = row.command.unwrap_or_else(|| opener.command.clone());
    }
    Ok(openers)
}

const AGENTS_SWITCH: &str = "OPENSPEC_ENABLE_CLI_AGENT_OPENERS";

/// Prints whether coding agents may open worksets, and then whether each command exists.
const AVAILABLE: &str = r#"
printf '%s\n' "$OPENSPEC_ENABLE_CLI_AGENT_OPENERS"
for command; do command -v -- "$command" >/dev/null 2>&1 && echo 1 || echo 0; done
"#;

fn is_on_path(command: &str) -> bool {
    let endings: &[&str] = if cfg!(windows) {
        &["", ".com", ".exe", ".bat", ".cmd"]
    } else {
        &[""]
    };
    let folders: Vec<PathBuf> = if command.contains(['/', '\\']) {
        vec![PathBuf::new()]
    } else {
        std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect()
    };
    folders.iter().any(|folder| {
        endings
            .iter()
            .any(|end| crate::agent_env::find::is_program(&folder.join(format!("{command}{end}"))))
    })
}

/// Whether coding agents may open worksets, and whether each command exists where OpenSpec runs.
async fn availability(cli: &OpenSpec, openers: &[Opener]) -> Result<(bool, Vec<bool>), String> {
    let commands: Vec<&str> = openers.iter().map(|opener| &*opener.command).collect();
    let OpenSpec::Remote(remote) = cli else {
        let agents = std::env::var(AGENTS_SWITCH).is_ok_and(|value| value == "1");
        return Ok((agents, commands.into_iter().map(is_on_path).collect()));
    };
    let answer = remote.script(AVAILABLE, &commands).await?;
    let mut lines = answer.lines();
    let agents = lines.next() == Some("1");
    Ok((agents, lines.map(|line| line == "1").collect()))
}

async fn tools(cli: &OpenSpec) -> Result<(Vec<WorksetTool>, Option<String>), String> {
    let settings = cli.json(&["config", "list", "--json"]).await?;
    let (openers, problem) = match openers(&settings) {
        Ok(openers) => (openers, None),
        Err(problem) => (built_in(), Some(problem)),
    };
    let (agents, found) = availability(cli, &openers).await?;
    let tools = openers
        .into_iter()
        .enumerate()
        .map(|(index, opener)| WorksetTool {
            problem: if opener.style == Style::AttachDirs && !agents {
                Some(format!(
                    "OpenSpec opens worksets in coding agents only when {AGENTS_SWITCH}=1 is set."
                ))
            } else if found.get(index) != Some(&true) {
                Some(format!(
                    "The command {} is not on the PATH.",
                    opener.command
                ))
            } else {
                None
            },
            id: opener.id,
            label: opener.label,
        })
        .collect();
    Ok((tools, problem))
}

fn rows<'a>(output: &'a Value, list: &str) -> Result<&'a [Value], String> {
    if let Some(problem) = cli_problem(output) {
        return Err(problem.message);
    }
    output[list]
        .as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| format!("OpenSpec did not list its {list}"))
}

pub(super) async fn places(cli: &OpenSpec) -> Result<OpenSpecPlaces, String> {
    let (stores, worksets, tools) = tokio::join!(
        cli.json(&["store", "list", "--json"]),
        cli.json(&["workset", "list", "--json"]),
        tools(cli)
    );
    let (tools, tools_problem) = tools?;
    Ok(OpenSpecPlaces {
        stores: rows(&stores?, "stores")?
            .iter()
            .map(|row| RegisteredStore {
                id: string(&row["id"]),
                folder: string(&row["root"]),
            })
            .collect(),
        worksets: rows(&worksets?, "worksets")?
            .iter()
            .map(|row| Workset {
                name: string(&row["name"]),
                tool: row["tool"].as_str().map(str::to_owned),
                members: row["members"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|member| WorksetMember {
                        name: string(&member["name"]),
                        path: string(&member["path"]),
                    })
                    .collect(),
            })
            .collect(),
        tools,
        tools_problem,
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::commands::spec_review::remote::test_host;
    use crate::test_programs::write_program;
    use serde_json::json;

    #[test]
    fn settings_change_and_add_programs() {
        assert_eq!(openers(&json!({})).unwrap(), built_in());
        let openers = openers(&json!({"openers": {
            "code": {"command": "/opt/code/bin/code", "args": ["--new-window"]},
            "zed": {"style": "workspace-file", "label": "Zed"},
        }}))
        .unwrap();
        assert_eq!(openers[0].command, "/opt/code/bin/code");
        assert_eq!(openers[0].label, "VS Code");
        let zed = openers.last().unwrap();
        assert_eq!((&*zed.label, &*zed.command), ("Zed", "zed"));
        for wrong in [
            json!({"openers": {"zed": {}}}),
            json!({"openers": {"zed": {"style": "window"}}}),
            json!({"openers": {"code": {"colour": "red"}}}),
            json!({"openers": ["zed"]}),
        ] {
            assert!(super::openers(&wrong).is_err(), "{wrong}");
        }
    }

    #[tokio::test]
    async fn lists_what_openspec_knows_on_the_computer_of_the_project() {
        let folder = tempfile::tempdir().unwrap();
        let bin = folder.path().join("bin");
        write_program(
            &bin.join("openspec"),
            r#"#!/bin/sh
case "$1" in
    store) echo '{"stores":[{"id":"team","root":"/srv/team"}],"status":[]}' ;;
    workset) echo '{"worksets":[{"name":"all","tool":"zed","members":[{"name":"app","path":"/srv/app"}]}],"status":[]}' ;;
    config) echo '{"openers":{"beadspec-zed":{"style":"workspace-file"}}}' ;;
esac
"#,
        );
        write_program(&bin.join("beadspec-zed"), "#!/bin/sh\n");
        let project = test_host::address(&bin, folder.path());
        let places = places(&OpenSpec::at(&project, "").unwrap()).await.unwrap();
        assert_eq!(places.stores[0].folder, "/srv/team");
        assert_eq!(places.worksets[0].tool.as_deref(), Some("zed"));
        assert_eq!(places.worksets[0].members[0].path, "/srv/app");
        assert_eq!(places.tools_problem, None);
        let tool = |id| places.tools.iter().find(|tool| tool.id == id).unwrap();
        assert_eq!(tool("beadspec-zed").problem, None);
        let agent = tool("claude").problem.as_deref().unwrap();
        assert!(agent.contains(AGENTS_SWITCH), "{agent}");
    }

    #[test]
    fn finds_a_program_by_name_and_by_path() {
        assert!(is_on_path("sh") && is_on_path("/bin/sh"));
        assert!(!is_on_path("beadspec-no-such-program") && !is_on_path("/no/such/program"));
    }
}
