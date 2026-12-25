//! Runs the actions of the [`catalogue`] and takes them back.
//!
//! The window sends the ID of an action and its values, never a command. An action that has no
//! undo here, or that changes several issues, is not run at first: the answer is a question with
//! a token, and only a second request with that token runs it.
pub mod catalogue;
pub mod rows;
pub mod undo_store;

use crate::bd::api::BeadsDataSource;
use crate::commands::external::is_valid_issue_id;
use crate::settings::AppSettings;
use catalogue::{ActionInfo, Arg, Condition, ParameterKind, Risk, Tool, Undo};
use rows::{Memento, Rows};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use undo_store::{new_id, Entry, UndoStore};

/// The longest text that can be entered.
const MAX_TEXT: usize = 100_000;
/// The longest single-line value that can be entered.
const MAX_LINE: usize = 500;
/// How long a question can stay open.
const TOKEN_AGE: Duration = Duration::from_secs(15 * 60);
/// The first version of bd that the undo was tested with.
const TESTED_BD: (u64, u64, u64) = (1, 4, 1);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ActionRequest {
    pub action: String,
    pub issues: Vec<String>,
    /// By the name of the parameter.
    pub values: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
pub struct ActionQuestion {
    /// Send this back with the same request to go ahead.
    pub token: String,
    pub title: String,
    /// What else has to be known, each a sentence or two.
    pub details: Vec<String>,
    /// The issues it is about, with their titles.
    pub issues: Vec<(String, String)>,
    /// The command that will run, if it is one.
    pub command: Option<String>,
    pub confirm: String,
    /// Whether it can be undone afterwards.
    pub has_undo: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ActionOutcome {
    /// Nothing was changed yet.
    Asks { question: ActionQuestion },
    Done {
        message: String,
        /// The entry to undo it with.
        undo: Option<String>,
        /// The tool reported an error after it had changed something.
        error: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ActionUndoOutcome {
    Asks {
        question: ActionQuestion,
    },
    Undone {
        title: String,
        /// Issues that are not exactly as they were.
        different: Vec<String>,
    },
    /// Nothing was changed, because these issues are not as the action left them.
    ChangedSince {
        title: String,
        issues: Vec<String>,
    },
}

/// Questions that wait for an answer. An action and an undo run one after another.
#[derive(Default)]
pub struct Actions {
    questions: Mutex<Questions>,
}

#[derive(Default)]
pub(crate) struct Questions {
    next: u64,
    open: HashMap<String, (String, Instant)>,
}

impl Questions {
    pub(crate) fn ask(&mut self, about: String) -> String {
        self.open
            .retain(|_, (_, asked)| asked.elapsed() < TOKEN_AGE);
        self.next += 1;
        let token = self.next.to_string();
        self.open.insert(token.clone(), (about, Instant::now()));
        token
    }
    /// Whether this was the answer to a question about the same thing. Works once.
    pub(crate) fn is_answer(&mut self, token: Option<&str>, about: &str) -> bool {
        let asked = token.and_then(|token| self.open.remove(token));
        asked.is_some_and(|(asked, at)| asked == about && at.elapsed() < TOKEN_AGE)
    }
}

/// An action with its values, all of them checked.
struct Prepared<'a> {
    info: &'static ActionInfo,
    request: &'a ActionRequest,
    args: Vec<&'a str>,
}

impl<'a> Prepared<'a> {
    fn new(request: &'a ActionRequest) -> Result<Self, String> {
        let info = catalogue::find(&request.action)?;
        let project_wide = info.conditions.contains(&Condition::ProjectWide);
        if project_wide {
            if !request.issues.is_empty() {
                return Err("This action applies to the whole project, not selected issues".into());
            }
        } else {
            if request.issues.is_empty() {
                return Err("Choose an issue first".into());
            }
            if request.issues.len() > 1 && info.conditions.contains(&Condition::OneIssue) {
                return Err("This works with one issue at a time".into());
            }
            for (at, id) in request.issues.iter().enumerate() {
                check_id(id)?;
                if request.issues[..at].contains(id) {
                    return Err(format!("{id} is there twice"));
                }
            }
        }
        for parameter in info.parameters {
            let value = request
                .values
                .get(parameter.name)
                .map_or("", String::as_str);
            match parameter.kind {
                ParameterKind::Issue if value.is_empty() => {
                    return Err("Choose the other issue".into());
                }
                ParameterKind::Issue => {
                    check_id(value)?;
                    if request.issues.iter().any(|id| id == value) {
                        return Err("Choose another issue than this one".into());
                    }
                }
                ParameterKind::Text if value.trim().is_empty() => {
                    return Err(format!("Enter {}", parameter.label.to_lowercase()));
                }
                ParameterKind::Text
                    if value.len() > MAX_LINE
                        || value.contains('\0')
                        || value.contains('\n')
                        || value.contains('\r') =>
                {
                    return Err(format!("{} must be one short line", parameter.label));
                }
                ParameterKind::Text if value.trim_start().starts_with('-') => {
                    return Err(format!("{} cannot start with '-'", parameter.label));
                }
                ParameterKind::Text => {}
                ParameterKind::LongText if value.trim().is_empty() => {
                    return Err("Enter a text".into());
                }
                ParameterKind::LongText if value.len() > MAX_TEXT || value.contains('\0') => {
                    return Err("This text is too long".into());
                }
                ParameterKind::LongText => {}
            }
        }
        if info.id == "beads.rename_label"
            && request.values.get("old_label") == request.values.get("new_label")
        {
            return Err("Choose a different new label".into());
        }
        let known = |name: &String| info.parameters.iter().any(|known| known.name == name);
        if let Some(name) = request.values.keys().find(|name| !known(name)) {
            return Err(format!("There is no value '{name}'"));
        }
        let mut args = Vec::new();
        for arg in info.command {
            match arg {
                Arg::Text(text) => args.push(*text),
                Arg::Issues => args.extend(request.issues.iter().map(String::as_str)),
                Arg::Value(name) => args.push(&request.values[*name]),
            }
        }
        Ok(Self {
            info,
            request,
            args,
        })
    }

    fn other(&self) -> Option<&'a str> {
        let is_issue = |parameter: &&catalogue::Parameter| parameter.kind == ParameterKind::Issue;
        let parameter = self.info.parameters.iter().find(is_issue)?;
        self.request.values.get(parameter.name).map(String::as_str)
    }

    /// The text for one or for several issues, with their names and parameter values in it.
    fn fill(&self, one: &str, many: &str) -> String {
        let issues = &self.request.issues;
        let text = if issues.len() <= 1 { one } else { many };
        let mut out = text
            .replace("{issue}", issues.first().map_or("", String::as_str))
            .replace("{count}", &issues.len().to_string())
            .replace("{other}", self.other().unwrap_or(""));
        for (name, value) in &self.request.values {
            out = out.replace(&format!("{{{name}}}"), value);
        }
        out
    }

    fn check_rows(&self, rows: &Rows) -> Result<(), String> {
        let ids = self.request.issues.iter().map(String::as_str);
        for id in ids.chain(self.other()) {
            let row = rows
                .get(id)
                .ok_or_else(|| format!("{id} no longer exists"))?;
            let is_subject = self.other() != Some(id);
            let must_be_open = self.info.conditions.contains(&Condition::NotClosed);
            if is_subject && must_be_open && row["status"] == "closed" {
                return Err(format!("{id} is already closed"));
            }
            if is_subject
                && self.info.conditions.contains(&Condition::OpenGate)
                && !is_open_gate(row)
            {
                return Err(format!("{id} is not an open gate"));
            }
        }
        if let Some(other) = self.other() {
            let id = &self.request.issues[0];
            if rows::are_linked(rows, id, other) {
                return Err(format!(
                    "{id} and {other} are already linked. Remove that link first."
                ));
            }
        }
        Ok(())
    }

    fn command_line(&self) -> String {
        let program = match self.info.tool {
            Tool::Beads => "bd",
            Tool::Gitnexus => "gitnexus",
            Tool::Ruflo => "ruflo",
        };
        let args = self.args.iter().map(|arg| shown(arg));
        std::iter::once(program.to_owned())
            .chain(args)
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// For reading only: this is never run.
pub(crate) fn shown(arg: &str) -> String {
    let plain = |c: char| c.is_alphanumeric() || "-_./:=".contains(c);
    if !arg.is_empty() && arg.chars().all(plain) {
        arg.to_owned()
    } else {
        format!("\"{arg}\"")
    }
}

fn check_id(id: &str) -> Result<(), String> {
    if is_valid_issue_id(id) {
        Ok(())
    } else {
        Err(format!("'{id}' is not an issue ID"))
    }
}

fn is_open_gate(row: &Value) -> bool {
    row["issue_type"] == "gate" && row["status"] != "closed"
}

fn title_of(rows: &Rows, id: &str) -> (String, String) {
    let title = rows.get(id).and_then(|row| row["title"].as_str());
    (id.to_owned(), title.unwrap_or("").to_owned())
}

/// Why it is not certain that an undo works in this project.
fn untested(source: &BeadsDataSource) -> Option<String> {
    if source.is_wsl() || source.is_ssh() {
        let place = if source.is_wsl() {
            "in WSL"
        } else {
            "on another computer"
        };
        return Some(format!("undo has not been tested for projects {place}"));
    }
    let version = source.bd_version();
    (!is_tested(version)).then(|| {
        let version = if version.is_empty() {
            "of this version"
        } else {
            version
        };
        format!("undo has not been tested with Beads {version}")
    })
}

fn is_tested(version: &str) -> bool {
    let mut numbers = version
        .trim_start_matches('v')
        .split(['.', '-'])
        .map_while(|part| part.parse::<u64>().ok());
    let mut next = || numbers.next();
    let version = (next(), next(), next());
    matches!(version, (Some(major), Some(minor), Some(patch))
        if major == TESTED_BD.0 && (major, minor, patch) >= TESTED_BD)
}

impl Actions {
    /// Run a Beads action, or ask first. `token` is the answer to the question of an earlier call.
    pub async fn run(
        &self,
        source: &BeadsDataSource,
        store: &UndoStore,
        request: &ActionRequest,
        token: Option<&str>,
    ) -> Result<ActionOutcome, String> {
        self.run_with_settings(source, store, None, request, token)
            .await
    }

    /// Run any catalogue action, or ask first. Non-Beads actions use `settings` for tool paths.
    pub async fn run_with_settings(
        &self,
        source: &BeadsDataSource,
        store: &UndoStore,
        settings: Option<&Arc<StdMutex<AppSettings>>>,
        request: &ActionRequest,
        token: Option<&str>,
    ) -> Result<ActionOutcome, String> {
        let action = Prepared::new(request)?;
        let project = source.project_path.as_str();
        let about = format!("{project}\n{}", serde_json::json!(request));
        // Held until the end, so that no other action changes what is compared here.
        let mut questions = self.questions.lock().await;
        let is_confirmed = questions.is_answer(token, &about);

        match action.info.tool {
            Tool::Gitnexus => {
                let Some(settings) = settings else {
                    return Err("GitNexus settings are unavailable".into());
                };
                let binary = settings
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .binary_paths
                    .gitnexus
                    .clone();
                let run = crate::gitnexus::analyze::AnalyzeRun::claim(project, &binary, false)
                    .await
                    .map_err(|err| err.message)?;
                run.execute().await.map_err(|err| err.message)?;
                return Ok(ActionOutcome::Done {
                    message: action.fill(action.info.done.0, action.info.done.1),
                    undo: None,
                    error: None,
                });
            }
            Tool::Ruflo => {
                if matches!(action.info.risk, Risk::Consequences | Risk::Destroys) && !is_confirmed
                {
                    let mut details = vec![format!(
                        "Namespace: {}",
                        request.values.get("namespace").map_or("", String::as_str)
                    )];
                    if let Undo::None { reason } = action.info.undo {
                        details.push(reason.to_owned());
                    }
                    let question = ActionQuestion {
                        token: questions.ask(about),
                        title: action.fill(action.info.question.one, action.info.question.many),
                        details,
                        issues: Vec::new(),
                        command: Some(action.command_line()),
                        confirm: action.info.question.confirm.into(),
                        has_undo: false,
                    };
                    return Ok(ActionOutcome::Asks { question });
                }
                let Some(settings) = settings else {
                    return Err("Ruflo settings are unavailable".into());
                };
                let ruflo = crate::ruflo::Ruflo::for_project(project, settings)?;
                let key = request.values.get("key").map_or("", String::as_str);
                let namespace = request.values.get("namespace").map_or("", String::as_str);
                ruflo.delete(key, namespace).await?;
                return Ok(ActionOutcome::Done {
                    message: action.fill(action.info.done.0, action.info.done.1),
                    undo: None,
                    error: None,
                });
            }
            Tool::Beads => {}
        }

        let before = rows::read(source).await?;
        action.check_rows(&before)?;
        let before_rows = if action.info.id == "beads.rename_label" {
            let old_label = request.values.get("old_label").map_or("", String::as_str);
            let new_label = request.values.get("new_label").map_or("", String::as_str);
            let matching: Vec<&str> = before
                .iter()
                .filter_map(|(id, row)| {
                    let labels = row["labels"].as_array()?;
                    let has = labels
                        .iter()
                        .filter_map(Value::as_str)
                        .any(|label| label == old_label || label == new_label);
                    has.then_some(id.as_str())
                })
                .collect();
            if matching.is_empty() {
                return Err(format!("No issue has label '{old_label}'"));
            }
            rows::around(&before, &matching)
        } else if action.info.id == "beads.prune_ephemeral" {
            before.clone()
        } else {
            let ids: Vec<&str> = request
                .issues
                .iter()
                .map(String::as_str)
                .chain(action.other())
                .collect();
            rows::around(&before, &ids)
        };
        let ids_len = request.issues.len() + usize::from(action.other().is_some());
        let mut memento = Memento {
            before: before_rows,
            after: None,
        };
        let linked = memento.before.len().saturating_sub(ids_len);
        let mut entry = Entry {
            id: new_id(),
            project: project.to_owned(),
            action: request.action.clone(),
            title: action.fill(action.info.done.0, action.info.done.1),
            memento: memento.clone(),
        };

        let except = match action.info.undo {
            Undo::Rows { except } => except,
            Undo::None { .. } => None,
        };
        let mut has_undo = matches!(action.info.undo, Undo::Rows { .. });
        let mut details = Vec::new();
        if action.info.id == "beads.delete" && linked > 0 {
            details.push(match linked {
                1 => "1 linked issue loses its link.".to_owned(),
                _ => format!("{linked} linked issues lose their links."),
            });
        }
        if action.info.id == "beads.prune_ephemeral" && !is_confirmed {
            if let Ok(preview) = source
                .run_cli_with(&["prune", "--dry-run"], None, Duration::from_secs(30))
                .await
            {
                let summary = preview.trim();
                if !summary.is_empty() {
                    let first_line = summary.lines().next().unwrap_or(summary);
                    details.push(format!("Dry run: {first_line}"));
                }
            }
        }
        let gates = |id: &&str| before.get(*id).is_some_and(is_open_gate);
        let releases = !matches!(action.info.id, "beads.note" | "beads.relate")
            && request.issues.iter().any(|id| gates(&id.as_str()));
        if releases {
            details.push(
                "This releases the work that waits for the gate. Undo brings the gate back, but does not stop work that has started."
                    .into(),
            );
        }
        let mut must_ask = releases
            || request.issues.len() > 1
            || matches!(action.info.risk, Risk::Consequences | Risk::Destroys);
        if has_undo {
            if memento.largest_size() > store.entry_limit() {
                has_undo = false;
                details.push(format!(
                    "You cannot undo this: the issues are larger than the {} MB that BeadSpec+ keeps for one undo.",
                    store.entry_limit() / (1024 * 1024)
                ));
            } else if let Err(error) = store.save(&entry) {
                // Tried before the question, so that the question can say it.
                has_undo = false;
                details.push(format!(
                    "You cannot undo this: the present state could not be saved ({error})."
                ));
            } else if let Some(reason) = untested(source) {
                must_ask = true;
                details.push(format!(
                    "BeadSpec+ saves the issues first, but {reason}. It may not work."
                ));
            } else {
                details.push("You can undo this until one of these issues changes again.".into());
                details.extend(except.map(str::to_owned));
            }
        }

        if (must_ask || !has_undo) && !is_confirmed {
            store.remove(project, &entry.id);
            let question = ActionQuestion {
                token: questions.ask(about),
                title: action.fill(action.info.question.one, action.info.question.many),
                details,
                issues: request
                    .issues
                    .iter()
                    .map(|id| title_of(&before, id))
                    .collect(),
                command: Some(action.command_line()),
                confirm: action.info.question.confirm.into(),
                has_undo,
            };
            return Ok(ActionOutcome::Asks { question });
        }

        let input = action.info.input.map(|name| request.values[name].as_str());
        let timeout = Duration::from_secs(120);
        let own = source
            .own_writes()
            .begin_action(memento.before.keys().cloned().collect());
        let result = source.run_cli_with(&action.args, input, timeout).await;
        // From here on the entry stays, unless it is certain that nothing changed.
        let now = rows::read(source).await.map_err(|error| {
            let sent = result.as_ref().err().cloned();
            sent.unwrap_or_else(|| {
                format!("The change was sent, but it could not be confirmed: {error}")
            })
        })?;
        own.changed(rows::changes(&memento.before, &now));
        memento.finish(&now);
        if memento.is_empty() {
            store.remove(project, &entry.id);
            return Err(match result {
                Err(error) => error,
                Ok(_) => "bd accepted the change, but nothing is different".into(),
            });
        }
        entry.memento = memento;
        // The unfinished entry is still there if this fails, and asks before it is used.
        let saved = has_undo && store.save(&entry).is_ok();
        Ok(ActionOutcome::Done {
            message: entry.title.clone(),
            undo: saved.then_some(entry.id),
            error: result.err(),
        })
    }

    /// Undo an action, unless one of its issues has changed since then.
    pub async fn undo(
        &self,
        source: &BeadsDataSource,
        store: &UndoStore,
        id: &str,
        token: Option<&str>,
    ) -> Result<ActionUndoOutcome, String> {
        let project = source.project_path.as_str();
        let about = format!("{project}\nundo {id}");
        let mut questions = self.questions.lock().await;
        let is_confirmed = questions.is_answer(token, &about);
        let mut entry = store.get(project, id)?;
        let now = rows::read(source).await?;
        let title = entry.title.clone();
        let issues = entry.memento.changed_since(&now);
        if !issues.is_empty() {
            return Ok(ActionUndoOutcome::ChangedSince { title, issues });
        }
        if entry.memento.after.is_none() && !is_confirmed {
            let question = ActionQuestion {
                token: questions.ask(about),
                title: "Restore these issues?".into(),
                details: vec![
                    "BeadSpec+ stopped before this action or its undo was finished, so it cannot tell whether the issues changed later.".into(),
                    "Changes that were made after the action are lost.".into(),
                ],
                issues: entry.memento.before.keys().map(|id| title_of(&entry.memento.before, id)).collect(),
                command: None,
                confirm: "Restore".into(),
                has_undo: false,
            };
            return Ok(ActionUndoOutcome::Asks { question });
        }
        // If it stops halfway, the issues are neither as before nor as after.
        entry.memento.after = None;
        store.save(&entry)?;
        let restored = &entry.memento.before;
        let own = source
            .own_writes()
            .begin_action(restored.keys().cloned().collect());
        let different = entry.memento.restore(source).await?;
        own.changed(rows::changes(&now, restored));
        store.remove(project, id);
        Ok(ActionUndoOutcome::Undone { title, different })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(action: &str, issues: &[&str], values: &[(&str, &str)]) -> ActionRequest {
        ActionRequest {
            action: action.into(),
            issues: issues.iter().map(|id| (*id).into()).collect(),
            values: values
                .iter()
                .map(|(name, value)| ((*name).into(), (*value).into()))
                .collect(),
        }
    }

    #[test]
    fn builds_the_command_from_the_catalogue() {
        let dup = request("beads.duplicate", &["T-1"], &[("other", "T-2")]);
        let action = Prepared::new(&dup).unwrap();
        assert_eq!(action.args, ["duplicate", "T-1", "--of", "T-2"]);
        assert_eq!(action.command_line(), "bd duplicate T-1 --of T-2");
        let done = action.fill(action.info.done.0, action.info.done.1);
        assert_eq!(done, "T-1 closed as a duplicate of T-2.");

        let rename = request(
            "beads.rename_label",
            &[],
            &[("old_label", "wip"), ("new_label", "in-review")],
        );
        let rename_action = Prepared::new(&rename).unwrap();
        assert_eq!(
            rename_action.command_line(),
            "bd label rename wip in-review"
        );
        assert_eq!(
            rename_action.fill(rename_action.info.done.0, rename_action.info.done.1),
            "Renamed label wip to in-review."
        );

        let gate = request(
            "beads.resolve_gate",
            &["T-9"],
            &[("reason", "Checks passed")],
        );
        let gate_action = Prepared::new(&gate).unwrap();
        assert_eq!(
            gate_action.command_line(),
            "bd gate resolve T-9 --reason \"Checks passed\""
        );

        let prune = request("beads.prune_ephemeral", &[], &[]);
        assert_eq!(
            Prepared::new(&prune).unwrap().command_line(),
            "bd prune --force"
        );

        let reindex = request("gitnexus.reindex", &[], &[]);
        assert_eq!(
            Prepared::new(&reindex).unwrap().command_line(),
            "gitnexus analyze --index-only"
        );

        let del_mem = request(
            "ruflo.delete_memory",
            &[],
            &[("key", "note-1"), ("namespace", "default")],
        );
        assert_eq!(
            Prepared::new(&del_mem).unwrap().command_line(),
            "ruflo memory delete --key note-1 --namespace default"
        );
    }

    #[test]
    fn refuses_what_is_not_in_the_catalogue() {
        for bad in [
            request("beads.sql", &["T-1"], &[]),
            request("beads.delete", &[], &[]),
            request("beads.delete", &["--all"], &[]),
            request("beads.delete", &["T-1", "T-1"], &[]),
            request("beads.delete", &["T-1"], &[("force", "x")]),
            request("beads.duplicate", &["T-1"], &[]),
            request("beads.duplicate", &["T-1"], &[("other", "T-1")]),
            request("beads.duplicate", &["T-1"], &[("other", "--with=x")]),
            request("beads.duplicate", &["T-1", "T-2"], &[("other", "T-3")]),
            request("beads.note", &["T-1"], &[("text", " \n")]),
            request("beads.note", &["T-1"], &[("text", "a\0b")]),
            request(
                "beads.rename_label",
                &["T-1"],
                &[("old_label", "a"), ("new_label", "b")],
            ),
            request(
                "beads.rename_label",
                &[],
                &[("old_label", "a"), ("new_label", "a")],
            ),
            request(
                "beads.rename_label",
                &[],
                &[("old_label", "--force"), ("new_label", "b")],
            ),
            request("beads.resolve_gate", &["T-1"], &[("reason", "")]),
            request("gitnexus.reindex", &["T-1"], &[]),
            request(
                "ruflo.delete_memory",
                &[],
                &[("key", "-x"), ("namespace", "default")],
            ),
        ] {
            assert!(Prepared::new(&bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_token_answers_one_question_once() {
        let mut questions = Questions::default();
        let token = questions.ask("a".into());
        assert!(!questions.is_answer(None, "a"));
        assert!(!questions.is_answer(Some("7"), "a"));
        assert!(questions.is_answer(Some(&token), "a"));
        assert!(!questions.is_answer(Some(&token), "a"));
        let token = questions.ask("a".into());
        assert!(!questions.is_answer(Some(&token), "b"));
    }

    #[test]
    fn undo_is_promised_only_for_tested_versions() {
        for (version, tested) in [
            ("1.4.1", true),
            ("v1.5.0", true),
            ("1.4.0", false),
            ("2.0.0", false),
            ("", false),
            ("dev", false),
        ] {
            assert_eq!(is_tested(version), tested, "{version}");
        }
    }
}
