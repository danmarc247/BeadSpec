//! Which projects a client may use, and what each of them has.
use super::page::{page, Page};
use super::reply::{Problem, Reply};
use super::Server;
use crate::commands::project::{
    detect_capabilities_for_path, detect_local_capabilities, project_id_from_path, ProjectMeta,
};
use crate::db::pool::canonical_path;
use crate::settings::StoredSettings;
use rmcp::schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq)]
pub struct Project {
    pub id: String,
    pub name: String,
    /// The path, or the address of a project on another machine.
    pub path: String,
}

impl Project {
    /// The project at a path, if the folder exists.
    pub fn at(path: &str, name: Option<&str>) -> Option<Self> {
        let path = canonical_path(path).ok()?;
        let folder = path.rsplit(['/', '\\']).find(|part| !part.is_empty());
        Some(Self {
            id: project_id_from_path(&path),
            name: name
                .filter(|name| !name.trim().is_empty())
                .or(folder)
                .unwrap_or(&path)
                .to_owned(),
            path: path.clone(),
        })
    }

    pub fn is_remote(&self) -> bool {
        !matches!(crate::ssh::SshWorkspace::parse(&self.path), Ok(None))
            || !matches!(crate::wsl::WslWorkspace::parse(&self.path), Ok(None))
    }

    /// The path as a person writes it, without the prefix Windows adds.
    fn shown_path(&self) -> String {
        dunce::simplified(Path::new(&self.path))
            .to_string_lossy()
            .into_owned()
    }

    fn describe(&self) -> Value {
        json!({"id": self.id, "name": self.name, "path": self.shown_path()})
    }
}

/// A project given on the command line.
pub async fn named(path: &str) -> Result<Project, String> {
    let project = Project::at(path, None)
        .ok_or_else(|| format!("--project {path}: this folder does not exist."))?;
    match detect_capabilities_for_path(&project.path).await {
        Ok(found) if found.has_any_module() => Ok(project),
        Ok(_) => Err(format!("--project {path}: there is no project here.")),
        Err(error) => Err(format!("--project {path}: {error}")),
    }
}

/// The project that a folder belongs to: the closest one up to the root of the Git checkout.
/// Outside Git only the folder itself counts. The home folder never does, because Beads keeps
/// its own settings there.
pub fn enclosing(folder: &Path, home: Option<&Path>) -> Option<PathBuf> {
    let home = home.and_then(|home| dunce::canonicalize(home).ok());
    let below_home = |dir: &&Path| Some(*dir) != home.as_deref();
    let root = folder
        .ancestors()
        .take_while(below_home)
        .find(|dir| dir.join(".git").exists())
        .unwrap_or(folder);
    folder
        .ancestors()
        .take_while(below_home)
        .take_while(|dir| dir.starts_with(root))
        .find(|dir| detect_local_capabilities(dir).has_any_module())
        .map(Path::to_path_buf)
}

/// Every project that can be chosen.
pub struct Known(Vec<Project>);

impl Known {
    pub fn saved(data_dir: &Path) -> Self {
        let saved = saved_projects(data_dir);
        let projects = saved
            .iter()
            .filter_map(|(path, name)| Project::at(path, Some(name)));
        Self(projects.collect())
    }

    pub async fn load(named: &[Project], data_dir: Option<&Path>) -> Self {
        let found = crate::commands::project::list_projects()
            .await
            .unwrap_or_default();
        let mut projects = named.to_vec();
        projects.extend(data_dir.into_iter().flat_map(|dir| Self::saved(dir).0));
        projects.extend(
            found
                .iter()
                .filter_map(|ProjectMeta { project_path, .. }| Project::at(project_path, None)),
        );
        let mut seen = HashSet::new();
        projects.retain(|project| seen.insert(project.id.clone()));
        Self(projects)
    }

    /// Only by path or address.
    pub fn at_path(&self, wanted: &str) -> Option<Project> {
        let path = Path::new(wanted)
            .is_absolute()
            .then(|| canonical_path(wanted).ok())
            .flatten();
        let fits =
            |project: &&Project| project.path == wanted || Some(&project.path) == path.as_ref();
        self.0.iter().find(fits).cloned()
    }

    /// By id, path or name. The answer for a path that exists but is not known is the same as
    /// for one that does not exist.
    pub fn find(&self, wanted: &str) -> Result<Project, Problem> {
        let by_id = self.0.iter().find(|project| project.id == wanted);
        if let Some(project) = by_id.cloned().or_else(|| self.at_path(wanted)) {
            return Ok(project);
        }
        let mut named = self.0.iter().filter(|project| project.name == wanted);
        match (named.next(), named.next()) {
            (Some(project), None) => Ok(project.clone()),
            (Some(_), Some(_)) => Err(Problem::new(
                "ambiguous_project",
                "Several projects have this name.",
            )
            .hint("Use the id from project_list.")),
            _ => Err(
                Problem::new("unknown_project", "BeadSpec does not know this project.").hint(
                    "Use an id from project_list. The person can add a project in BeadSpec, or start this server with --project.",
                ),
            ),
        }
    }
}

/// Projects the person added in the app, as path and name.
fn saved_projects(data_dir: &Path) -> Vec<(String, String)> {
    let store: Option<Value> = std::fs::read_to_string(data_dir.join("app.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok());
    let rows = store.as_ref().map(|store| &store["saved-projects"]);
    rows.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let name = row["name"].as_str().unwrap_or_default();
            Some((row["project_path"].as_str()?.to_owned(), name.to_owned()))
        })
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Module {
    Beads,
    OpenSpec,
    GasCity,
    Code,
}

impl Module {
    const ALL: [Self; 4] = [Self::Beads, Self::OpenSpec, Self::GasCity, Self::Code];

    pub fn name(self) -> &'static str {
        match self {
            Self::Beads => "beads",
            Self::OpenSpec => "openspec",
            Self::GasCity => "gas_city",
            Self::Code => "code",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Presence {
    On,
    /// Switched off in the app.
    Off,
    Absent,
}

/// What a project has, and what of it is switched on.
#[derive(Debug, Clone, Copy)]
pub struct Modules([Presence; 4]);

impl Modules {
    pub async fn of(server: &Server, project: &Project) -> Result<Self, Problem> {
        let found = detect_capabilities_for_path(&project.path)
            .await
            .map_err(|error| {
                Problem::new("unreachable", "The project cannot be reached.").detail(error)
            })?;
        let StoredSettings { settings, modules } = server.settings();
        // Rigs and folders of a city count too. This reads files only.
        let in_city = || async {
            let context = server.gas.context(&project.path).await;
            context.is_ok_and(|context| !context.matches.is_empty())
        };
        let presence = |present: bool, on: bool| match (present, on) {
            (false, _) => Presence::Absent,
            (true, false) => Presence::Off,
            (true, true) => Presence::On,
        };
        Ok(Self([
            presence(found.has_beads, true),
            presence(
                found.has_openspec,
                modules.enable_open_spec && settings.features.openspec,
            ),
            presence(
                found.has_gas_city || in_city().await,
                modules.enable_gas_city,
            ),
            presence(found.has_gitnexus, modules.enable_git_code_views),
        ]))
    }

    pub fn get(&self, module: Module) -> Presence {
        self.0[module as usize]
    }

    pub fn require(&self, module: Module) -> Result<(), Problem> {
        let name = module.name();
        match self.get(module) {
            Presence::On => Ok(()),
            Presence::Off => Err(Problem::new(
                "module_off",
                format!("The person switched {name} off in BeadSpec."),
            )
            .hint("Work without it, or ask the person to switch it on in the settings.")),
            Presence::Absent => Err(Problem::new(
                "module_absent",
                format!("This project has no {name}."),
            )
            .hint("project_current shows what the project has.")),
        }
    }

    fn describe(&self) -> Value {
        let states = Module::ALL.map(|module| {
            let state = match self.get(module) {
                Presence::On => "on",
                Presence::Off => "off",
                Presence::Absent => "absent",
            };
            (module.name().to_owned(), Value::from(state))
        });
        Value::Object(Map::from_iter(states))
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ListArgs {
    /// Part of a name or path.
    search: Option<String>,
    /// Rows per answer, up to 100. Default 25.
    limit: Option<u32>,
    /// `next_cursor` of the previous answer.
    cursor: Option<String>,
}

pub async fn list(server: &Server, args: ListArgs) -> Result<Reply, Problem> {
    let search = args.search.unwrap_or_default().to_lowercase();
    let current = server.current();
    let rows = server
        .known()
        .await
        .0
        .into_iter()
        .filter(|project| {
            let text = format!("{}\n{}", project.name, project.path).to_lowercase();
            text.contains(&search)
        })
        .map(|project| {
            let key = format!("{}\0{}", project.name.to_lowercase(), project.path);
            (key, project)
        })
        .collect();
    let query = format!("projects\0{search}");
    let Page {
        rows,
        total,
        next_cursor,
    } = page(rows, &query, args.limit, args.cursor.as_deref())?;
    let mut projects = Vec::new();
    for project in rows {
        let mut row = project.describe();
        row["current"] = (Some(&project) == current.as_ref()).into();
        // Asking another machine would make the list as slow as the slowest of them.
        if project.is_remote() {
            row["remote"] = true.into();
        } else if let Ok(modules) = Modules::of(server, &project).await {
            row["modules"] = modules.describe();
        }
        projects.push(row);
    }
    Ok(Reply::data(json!({"projects": projects}))
        .fact("total", total)
        .fact("next_cursor", next_cursor))
}

async fn describe(server: &Server, project: &Project) -> Result<Reply, Problem> {
    let modules = Modules::of(server, project).await?;
    Ok(Reply::data(project.describe())
        .fact("project", project.id.clone())
        .fact("modules", modules.describe())
        .fact("read_only", server.read_only))
}

pub async fn current(server: &Server) -> Result<Reply, Problem> {
    match server.current() {
        Some(project) => describe(server, &project).await,
        None => Ok(Reply::default()
            .fact("project", Value::Null)
            .fact("read_only", server.read_only)
            .fact("hint", "Call project_list, then project_select.")),
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct SelectArgs {
    /// Id, name or absolute path of a project from project_list.
    project: String,
}

pub async fn select(server: &Server, args: SelectArgs) -> Result<Reply, Problem> {
    let project = server.project(Some(&args.project)).await?;
    let reply = describe(server, &project).await?;
    server.select(project);
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_closest_project_up_to_the_git_root_wins() {
        let dir = tempfile::tempdir().unwrap();
        let home = dunce::canonicalize(dir.path()).unwrap();
        let make = |path: &str| {
            let path = home.join(path);
            std::fs::create_dir_all(&path).unwrap();
            path
        };
        make(".beads");
        make("openspec");
        make("repo/.git");
        make("repo/packages/web/openspec");
        let find = |path: &str| enclosing(&make(path), Some(&home));
        assert_eq!(find("repo/src/deep"), Some(home.join("repo")));
        assert_eq!(
            find("repo/packages/web/src"),
            Some(home.join("repo/packages/web"))
        );
        assert_eq!(find("loose/openspec"), None);
        assert_eq!(find("loose"), Some(home.join("loose")));
        assert_eq!(enclosing(&home, Some(&home)), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_leads_to_the_project_behind_it() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real");
        std::fs::create_dir(&real).unwrap();
        std::os::unix::fs::symlink(&real, dir.path().join("link")).unwrap();
        let project = Project::at(&real.to_string_lossy(), None).unwrap();
        let known = Known(vec![project.clone()]);
        let link = dir.path().join("link");
        assert_eq!(known.find(&link.to_string_lossy()), Ok(project.clone()));
        // The window opens what it is given, so it must get the path and nothing else.
        assert_eq!(
            known.at_path(&link.to_string_lossy()),
            Some(project.clone())
        );
        assert_eq!(known.at_path(&project.name), None);
        assert_eq!(known.at_path(&project.id), None);
    }
}
