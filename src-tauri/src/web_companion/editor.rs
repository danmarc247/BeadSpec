//! Optional headless editor. The mutable observer list never grants access.
//! Only the named operations below can reach desktop write helpers.
use super::{api::resolve_source, ServerContext};
use crate::commands::{
    external::is_valid_issue_id,
    issue_changes::{change_all, create, IssueChange, NewIssue, SeenIssue},
    issue_fields::IssueField,
    needs_you::{answer, comment_once, AnswerThen},
};
use crate::gascity::{model::SessionQuestion, GasCity};
use crate::paths::{file_identity, FileIdentity};
use crate::permissions::{require_write, require_write_with_remote};
use crate::settings::{AppSettings, ModuleSwitches};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tokio::sync::Mutex;

const DENIED: &str = "This link cannot edit this project.";
const SETTINGS_ERROR: &str = "Cannot check project permissions in desktop settings.";

struct Grant {
    identity: FileIdentity,
    // Serialize the read/check/write sequence across tabs for this project.
    gate: Mutex<()>,
}

pub(crate) struct Editor {
    pub(super) token: String,
    grants: BTreeMap<String, Grant>,
    pub(super) data_dir: PathBuf,
    gas: GasCity,
}

impl Editor {
    pub(crate) fn new(token: String, paths: &[String]) -> Result<Self, String> {
        let mut grants = BTreeMap::new();
        for path in paths {
            let root = dunce::canonicalize(path)
                .map_err(|error| format!("Cannot grant access to '{path}': {error}"))?;
            if !root.is_dir() {
                return Err(format!("'{path}' is not a project directory"));
            }
            let identity = file_identity(&root).ok_or("Cannot identify the project folder")?;
            let key = root.to_str().ok_or("Invalid project folder name")?;
            grants.insert(
                key.to_owned(),
                Grant {
                    identity,
                    gate: Mutex::new(()),
                },
            );
        }
        Ok(Self {
            token,
            grants,
            data_dir: crate::paths::app_data_dir().ok_or(SETTINGS_ERROR)?,
            gas: GasCity::default(),
        })
    }

    pub(crate) fn projects(&self) -> impl Iterator<Item = &String> {
        self.grants.keys()
    }
}

// Unlike desktop startup, an unreadable or malformed policy must fail closed.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Policy {
    settings: AppSettings,
    modules: ModuleSwitches,
}

async fn policy(dir: &Path) -> Result<Policy, String> {
    match tokio::fs::read(dir.join("settings.json")).await {
        Ok(data) => serde_json::from_slice(&data).map_err(|_| SETTINGS_ERROR.into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Policy::default()),
        Err(_) => Err(SETTINGS_ERROR.into()),
    }
}

#[derive(Deserialize)]
#[serde(
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Request {
    WebProjectPermission {
        project_path: String,
    },
    CreateIssue {
        project_path: String,
        issue: NewIssue,
    },
    ChangeIssues {
        project_path: String,
        issues: Vec<SeenIssue>,
        change: IssueChange,
    },
    AddComment {
        project_path: String,
        issue_id: String,
        body: String,
    },
    SendComment {
        project_path: String,
        issue_id: String,
        text: String,
    },
    AnswerQuestion {
        project_path: String,
        issue_id: String,
        text: String,
        then: AnswerThen,
        comment_added: bool,
        expected_updated_at: String,
    },
    GetCityNeeds {
        city_path: String,
    },
    GetSessionQuestion {
        city_path: String,
        session_id: String,
    },
    AnswerCitySession {
        city_path: String,
        session_id: String,
        shown: SessionQuestion,
        allow: bool,
    },
}

impl Request {
    fn path(&self) -> &str {
        match self {
            Self::WebProjectPermission { project_path }
            | Self::CreateIssue { project_path, .. }
            | Self::ChangeIssues { project_path, .. }
            | Self::AddComment { project_path, .. }
            | Self::SendComment { project_path, .. }
            | Self::AnswerQuestion { project_path, .. } => project_path,
            Self::GetCityNeeds { city_path }
            | Self::GetSessionQuestion { city_path, .. }
            | Self::AnswerCitySession { city_path, .. } => city_path,
        }
    }
}

pub(super) async fn dispatch(
    editor: Option<&Editor>,
    ctx: &ServerContext,
    command: &str,
    args: Value,
) -> Result<Value, String> {
    let request = serde_json::from_value::<Request>(json!({(command): args}))
        .map_err(|error| format!("Invalid arguments: {error}"))?;
    let result = execute(editor, ctx, &request).await;
    if matches!(request, Request::WebProjectPermission { .. }) {
        return Ok(json!(if result.is_ok() {
            "normal"
        } else {
            "view_only"
        }));
    }
    result
}

async fn execute(
    editor: Option<&Editor>,
    ctx: &ServerContext,
    request: &Request,
) -> Result<Value, String> {
    let editor = editor.ok_or(DENIED)?;
    let path = request.path();
    let grant = editor.grants.get(path).ok_or(DENIED)?;
    let _guard = grant.gate.lock().await;
    let root = Path::new(path);
    if file_identity(root).as_ref() != Some(&grant.identity) {
        return Err(DENIED.into());
    }
    let Policy { settings, modules } = policy(&editor.data_dir).await?;
    require_write(&settings, path)?;
    let source = resolve_source(ctx, path).await?;
    if let Some(source) = &source {
        // A redirected worktree can point to another project with its own policy.
        // Grant the actual workspace explicitly instead of following that redirect.
        if source.project_path != path || source.beads_dir() != root.join(".beads") {
            return Err(DENIED.into());
        }
        require_write_with_remote(&settings, path, source.is_joined())?;
    }
    let beads = || source.as_ref().ok_or("This project has no Beads database");
    let city = || {
        let enabled = settings
            .project_integrations
            .get(path)
            .and_then(|integrations| integrations.get("gascity"))
            .copied()
            .unwrap_or(modules.enable_gas_city);
        if !enabled || !root.join("city.toml").is_file() {
            return Err(DENIED);
        }
        Ok(&editor.gas)
    };
    match request {
        Request::WebProjectPermission { .. } => Ok(Value::Null),
        Request::CreateIssue { issue, .. } => Ok(json!(create(beads()?, issue).await?)),
        Request::ChangeIssues { issues, change, .. } => {
            if issues.len() != 1
                || !matches!(
                    change,
                    IssueChange::Status { .. }
                        | IssueChange::Close { force: false, .. }
                        | IssueChange::Priority { .. }
                        | IssueChange::Assignee { .. }
                        | IssueChange::AddLabel { .. }
                        | IssueChange::RemoveLabel { .. }
                        | IssueChange::Edit {
                            field: IssueField::Title | IssueField::Description,
                            ..
                        }
                )
            {
                return Err("Only a single issue and supported fields can be edited here.".into());
            }
            let result = change_all(
                beads()?,
                issues,
                change,
                chrono::Local::now().fixed_offset(),
            )
            .await?;
            Ok(json!(result))
        }
        Request::AddComment {
            issue_id,
            body: text,
            ..
        }
        | Request::SendComment { issue_id, text, .. } => {
            check_id(issue_id)?;
            comment_once(beads()?, issue_id, text).await?;
            Ok(if matches!(request, Request::AddComment { .. }) {
                json!({"output":""})
            } else {
                Value::Null
            })
        }
        Request::AnswerQuestion {
            issue_id,
            text,
            then,
            comment_added,
            expected_updated_at,
            ..
        } => {
            check_id(issue_id)?;
            let source = beads()?;
            let current = source.get_issue(issue_id).await?;
            if expected_updated_at.is_empty()
                || current["updated_at"].as_str() != Some(expected_updated_at.as_str())
            {
                return Err("This question changed. Refresh it before answering.".into());
            }
            Ok(json!(
                answer(source, issue_id, text, *then, *comment_added).await?
            ))
        }
        Request::GetCityNeeds { .. } => {
            let mut needs = city()?.needs_you(path).await?;
            needs.mail.clear();
            needs.failed.clear();
            needs.stuck.clear();
            Ok(json!(needs))
        }
        Request::GetSessionQuestion { session_id, .. } => {
            Ok(json!(city()?.session_question(path, session_id).await?))
        }
        Request::AnswerCitySession {
            session_id,
            shown,
            allow,
            ..
        } => Ok(json!(
            city()?
                .answer_session(path, session_id, shown, *allow)
                .await?
        )),
    }
}

fn check_id(id: &str) -> Result<(), String> {
    if is_valid_issue_id(id) {
        Ok(())
    } else {
        Err("Invalid issue ID".into())
    }
}
