//! Lists the workflows that a project can use, with their templates.
use std::path::Path;

use serde_json::Value;

use super::place::{read_text, Place};
use super::{schema_name, string, OpenSpec};
use crate::commands::spec_review::blocking;
use crate::commands::spec_review::files::{remote_files, SpecFile};
use crate::commands::spec_review::workflow::program::ProjectFiles;
use crate::openspec_tasks::files::tracked;
use crate::openspec_yaml::{self as yaml, Node};

/// One document that a workflow asks for.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct WorkflowDocument {
    pub id: String,
    pub description: String,
    /// Path or pattern inside the change folder.
    pub output: String,
    /// File below `templates/`.
    pub template: String,
    pub requires: Vec<String>,
}

/// A workflow with its files.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct WorkflowDefinition {
    pub name: String,
    pub description: String,
    /// `project`, `user` or `package`. Only a project workflow can be edited.
    pub source: String,
    pub folder: String,
    pub is_default: bool,
    /// Sources of the same name that this one hides.
    pub hides: Vec<String>,
    pub documents: Vec<WorkflowDocument>,
    /// The file with the tasks that are counted while building.
    pub tasks: Option<String>,
    /// `schema.yaml` and the templates. Paths of a project workflow start at the project.
    pub files: Vec<SpecFile>,
    /// Why the definition could not be read.
    pub problem: Option<String>,
}

const DEFAULT_SCHEMA: &str = "spec-driven";

/// The workflow of the project configuration.
fn default_schema(config: Option<&str>) -> String {
    config
        .and_then(|text| yaml::parse(text).ok())
        .and_then(|root| root.get("schema")?.text().map(str::to_owned))
        .filter(|schema| schema_name(schema))
        .unwrap_or_else(|| DEFAULT_SCHEMA.into())
}

/// The workflow that a project uses, wherever the project is.
pub(in super::super) async fn project_schema(cli: &OpenSpec) -> String {
    let place = match cli.files() {
        ProjectFiles::Here(dir) => Place::Here(dir),
        ProjectFiles::There(ssh) => Place::There(ssh.clone()),
    };
    let config = place.configuration().await.ok().and_then(|(_, file)| file);
    default_schema(config.as_ref().map(|file| file.text.as_str()))
}

/// Files below `templates/`, from that folder.
fn template_names(folder: &Path) -> Vec<String> {
    let mut names = Vec::new();
    let mut pending = vec![String::new()];
    while let Some(dir) = pending.pop() {
        let entries = std::fs::read_dir(folder.join("templates").join(&dir));
        for entry in entries.into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = [dir.as_str(), &name].join(if dir.is_empty() { "" } else { "/" });
            match entry.file_type() {
                _ if name.starts_with('.') => {}
                Ok(kind) if kind.is_dir() => pending.push(path),
                Ok(kind) if kind.is_file() => names.push(path),
                _ => {}
            }
        }
    }
    names.sort();
    names
}

fn read_documents(root: &Node) -> Vec<WorkflowDocument> {
    let text = |node: &Node, key| node.get(key).and_then(Node::text).unwrap_or("").to_owned();
    root.get("artifacts")
        .map_or(&[][..], Node::list)
        .iter()
        .map(|artifact| WorkflowDocument {
            id: text(artifact, "id"),
            description: text(artifact, "description"),
            output: text(artifact, "generates"),
            template: text(artifact, "template"),
            requires: artifact
                .get("requires")
                .map_or(&[][..], Node::list)
                .iter()
                .filter_map(|id| id.text().map(str::to_owned))
                .collect(),
        })
        .collect()
}

/// The texts of a workflow, with paths from its folder. `schema.yaml` comes first.
#[derive(Default)]
pub(super) struct Texts {
    files: Vec<SpecFile>,
    /// Why one of them is missing.
    problem: Option<String>,
}

pub(super) fn texts_here(folder: &Path) -> Texts {
    let mut texts = Texts::default();
    let templates = template_names(folder);
    for path in std::iter::once("schema.yaml".to_owned())
        .chain(templates.iter().map(|name| format!("templates/{name}")))
    {
        match read_text(&folder.join(&path), &path) {
            Ok(Some(file)) => texts.files.push(file),
            Ok(None) => {}
            Err(error) => {
                texts.problem.get_or_insert(error);
            }
        }
    }
    texts
}

/// Prints `path NUL text NUL` for the files of each workflow folder.
const PRINT: &str = r#"
print='for file do printf "%s\000" "$file"; cat "$file" || exit 1; printf "\000"; done'
for folder do
    [ ! -f "$folder/schema.yaml" ] || sh -c "$print" sh "$folder/schema.yaml" || exit 1
    [ ! -d "$folder/templates" ] ||
        find "$folder/templates" -name '.?*' -prune -o -type f -size -2048 -exec sh -c "$print" sh {} + || exit 1
done
"#;

fn texts_in(files: &[SpecFile], folder: &str) -> Texts {
    let prefix = format!("{}/", folder.trim_end_matches('/'));
    let mut files: Vec<SpecFile> = files
        .iter()
        .filter_map(|file| {
            Some(SpecFile {
                path: file.path.strip_prefix(&prefix)?.into(),
                ..file.clone()
            })
        })
        .collect();
    files.sort_by_key(|file| (file.path != "schema.yaml", file.path.clone()));
    Texts {
        files,
        problem: None,
    }
}

/// Reads one row of `openspec schema which --all`.
pub(super) fn read_workflow(row: &Value, default: &str, texts: Texts) -> WorkflowDefinition {
    let (name, source) = (string(&row["name"]), string(&row["source"]));
    let Texts {
        mut files,
        mut problem,
    } = texts;
    if source == "project" {
        for file in &mut files {
            file.path = format!("openspec/schemas/{name}/{}", file.path);
        }
    }
    let root = files
        .first()
        .filter(|file| file.path.ends_with("schema.yaml"))
        .map(|file| yaml::parse(&file.text));
    let root = match root {
        Some(Ok(root)) => root,
        Some(Err(error)) => {
            problem.get_or_insert(format!("schema.yaml cannot be read. {error}"));
            Node::Map(Vec::new())
        }
        None => Node::Map(Vec::new()),
    };
    WorkflowDefinition {
        is_default: name == default,
        description: root
            .get("description")
            .and_then(Node::text)
            .unwrap_or_default()
            .into(),
        hides: row["shadows"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|other| string(&other["source"]))
            .collect(),
        documents: read_documents(&root),
        tasks: tracked(&root).map(str::to_owned),
        folder: string(&row["path"]),
        name,
        source,
        files,
        problem,
    }
}

pub(super) async fn workflows(cli: &OpenSpec) -> Result<Vec<WorkflowDefinition>, String> {
    let rows = cli.json(&["schema", "which", "--all", "--json"]).await?;
    let rows = rows
        .as_array()
        .cloned()
        .ok_or("OpenSpec did not list its workflows")?;
    let default = project_schema(cli).await;
    let folder = |row: &Value| string(&row["path"]);
    let OpenSpec::Remote(remote) = cli else {
        let read = move || {
            let read = |row| read_workflow(row, &default, texts_here(Path::new(&folder(row))));
            Ok(rows.iter().map(read).collect())
        };
        return blocking(read).await;
    };
    let folders: Vec<String> = rows.iter().map(folder).collect();
    let args: Vec<&str> = folders.iter().map(String::as_str).collect();
    let output = remote.script(PRINT, &args).await?;
    let files = remote_files(&mut output.split('\0'))?;
    Ok(rows
        .iter()
        .map(|row| read_workflow(row, &default, texts_in(&files, &folder(row))))
        .collect())
}
