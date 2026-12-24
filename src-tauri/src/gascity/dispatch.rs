//! Hands issues of a project to the agents of a city.
//!
//! Every agent that takes one runs on the account of its owner and can cost money, so nothing
//! here sends more than one named issue per call, and nothing is sent twice on its own.
use super::api::ApiError;
use super::formulas::CityFormulaSelection;
use super::model::*;
use super::read::{
    configured_agents, flag, is_built_in_agent, list, split_rig, status_agents, text, without_slot,
};
use super::{City, GasCity, Gather};
use crate::bd::snapshot::IssueSnapshot;
use crate::needs_you::{item_ref, open_blockers};
use crate::progress::clean_item_title;
use crate::progress::states::{is_question, ItemState, Items, Role};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const MAX_ISSUES: usize = 200;
/// Gas City keeps its agents away from issues with these labels.
const HOLD_LABELS: [&str; 2] = ["hold:mayor", "hold:external"];

/// What handing over `ids` would do now. A group stands for the issues inside it.
pub fn plan(snapshot: &IssueSnapshot, ids: &[String], now_ms: f64) -> DispatchPlan {
    let items = Items::new(snapshot.rows().collect(), now_ms);
    let index: HashMap<&str, usize> = items
        .rows
        .iter()
        .enumerate()
        .map(|(at, row)| (row.task.id.as_str(), at))
        .collect();
    let mut children: HashMap<usize, Vec<usize>> = HashMap::new();
    for (at, parent) in items.parents.iter().enumerate() {
        if let Some(parent) = parent {
            children.entry(*parent).or_default().push(at);
        }
    }

    let mut issues = Vec::new();
    let mut seen = HashSet::new();
    let mut open: Vec<usize> = Vec::new();
    for id in ids {
        match index.get(id.as_str()) {
            Some(&at) => open.push(at),
            None => issues.push(missing(id)),
        }
    }
    while let Some(at) = open.pop() {
        if !seen.insert(at) {
            continue;
        }
        if items.roles[at] == Role::Group {
            open.extend(children.get(&at).into_iter().flatten().copied());
        }
        issues.push(issue(&items, at));
    }
    issues.sort_by(|a, b| {
        (a.state as u8, a.priority, &a.id).cmp(&(b.state as u8, b.priority, &b.id))
    });
    let more = issues.len().saturating_sub(MAX_ISSUES);
    issues.truncate(MAX_ISSUES);
    DispatchPlan {
        issues,
        more: super::read::count(more),
    }
}

fn missing(id: &str) -> DispatchIssue {
    DispatchIssue {
        id: id.to_owned(),
        title: id.to_owned(),
        status: "unknown".into(),
        issue_type: "task".into(),
        priority: 2,
        assignee: None,
        state: DispatchState::LeftOut,
        reason: Some(LeftOutReason::Missing),
        waits_for: Vec::new(),
        sent_to: None,
    }
}

fn issue(items: &Items<'_>, at: usize) -> DispatchIssue {
    let row = items.rows[at];
    let task = &row.task;
    let reason = left_out(items, at);
    let waits_for: Vec<_> = open_blockers(items, at)
        .into_iter()
        .map(|before| item_ref(items.rows[before]))
        .collect();
    DispatchIssue {
        id: task.id.clone(),
        title: clean_item_title(&task.title),
        status: task.status.clone(),
        issue_type: task.task_type.clone(),
        priority: task.priority,
        assignee: task.assignee.clone().filter(|name| !name.is_empty()),
        state: match reason {
            Some(_) => DispatchState::LeftOut,
            None if waits_for.is_empty() => DispatchState::Ready,
            None => DispatchState::Waits,
        },
        waits_for: if reason.is_none() {
            waits_for
        } else {
            Vec::new()
        },
        reason,
        sent_to: row.routed_to.clone(),
    }
}

/// Why no agent would take an issue. gc accepts such an issue all the same and says nothing.
fn left_out(items: &Items<'_>, at: usize) -> Option<LeftOutReason> {
    let row = items.rows[at];
    let task = &row.task;
    let has_owner = task.assignee.as_ref().is_some_and(|name| !name.is_empty());
    let state = match items.roles[at] {
        _ if task.status == "closed" => return Some(LeftOutReason::Closed),
        Role::System | Role::Dropped(_) => return Some(LeftOutReason::System),
        Role::Group => return Some(LeftOutReason::Group),
        Role::Item(state) => state,
    };
    if task.task_type == "epic" {
        Some(LeftOutReason::Group)
    } else if is_question(row) {
        Some(LeftOutReason::Question)
    } else if HOLD_LABELS
        .iter()
        .any(|hold| task.labels.iter().any(|label| label == hold))
    {
        Some(LeftOutReason::Held)
    } else if has_owner || matches!(task.status.as_str(), "in_progress" | "hooked") {
        Some(LeftOutReason::Taken)
    } else if state == ItemState::Postponed || task.status == "deferred" {
        Some(LeftOutReason::PutOff)
    } else if task.status != "open" {
        Some(LeftOutReason::Blocked)
    } else {
        None
    }
}

/// The start settings that gc lists for a provider, in the words of its own settings page.
fn start_setting(provider: &Value, key: &str) -> Option<String> {
    let value = text(provider.get("effective_defaults")?, key)?;
    let schema = list(provider, "options_schema");
    let choices = schema
        .iter()
        .find(|option| text(option, "key").as_deref() == Some(key))
        .map_or(&[][..], |option| list(option, "choices"));
    let label = choices
        .iter()
        .find(|choice| text(choice, "value").as_ref() == Some(&value))
        .and_then(|choice| text(choice, "label"));
    Some(label.unwrap_or(value))
}

/// The highest number of sessions, from texts such as `scaled (min=0, max=2)`.
fn pool_max(label: &str) -> Option<u32> {
    let (_, max) = label.split_once("max=")?;
    max.trim_end_matches(')').parse().ok()
}

/// Agents that belong to `rig`, or to the city itself without one.
fn targets(
    rig: Option<&str>,
    status: &Value,
    config: &Value,
    providers: &Value,
    sessions: &[SessionRow],
) -> Vec<DispatchTarget> {
    let listed = status_agents(status);
    let group = |agent: &Value| {
        let name = text(agent, "qualified_name")?;
        Some(text(agent, "group_name").unwrap_or_else(|| without_slot(&name).to_owned()))
    };
    let mut names: Vec<(String, Option<Value>)> = configured_agents(list(config, "agents"))
        .into_iter()
        .filter_map(|agent| Some((text(&agent, "qualified_name")?, Some(agent))))
        .collect();
    // An agent with the name of its provider looks like the entry that gc derives for every
    // provider. The status lists only the real one.
    let real = listed.iter().filter_map(|agent| {
        let (name, group) = (text(agent, "qualified_name")?, group(agent)?);
        (name == group || without_slot(&name) == group).then_some(group)
    });
    for name in real {
        if !names.iter().any(|(known, _)| *known == name) {
            let (dir, base) = split_rig(&name);
            let agent = list(config, "agents").iter().find(|agent| {
                text(agent, "name").as_deref() == Some(base) && text(agent, "dir").as_deref() == dir
            });
            names.push((name.clone(), agent.cloned()));
        }
    }
    names.sort_by(|a, b| a.0.cmp(&b.0));
    names
        .into_iter()
        .filter(|(name, _)| split_rig(name).0 == rig && !is_built_in_agent(name))
        .map(|(name, agent)| {
            let agent = agent.unwrap_or_default();
            let members: Vec<_> = listed
                .iter()
                .filter(|member| group(member).as_ref() == Some(&name))
                .collect();
            let own = || {
                sessions.iter().filter(|session| {
                    session.live
                        && session
                            .agent
                            .as_deref()
                            .is_some_and(|agent| agent == name || without_slot(agent) == name)
                })
            };
            let provider = text(&agent, "provider")
                .or_else(|| text(config.get("workspace")?, "provider"))
                .map(|key| {
                    let of_city = config.pointer(&format!("/providers/{key}"));
                    let known = list(providers, "items")
                        .iter()
                        .find(|provider| text(provider, "name").as_ref() == Some(&key));
                    let label = known
                        .and_then(|provider| text(provider, "display_name"))
                        .or_else(|| text(of_city?, "display_name"))
                        .unwrap_or(key);
                    (label, known)
                });
            let known = provider.as_ref().and_then(|(_, known)| *known);
            DispatchTarget {
                max: members
                    .iter()
                    .find_map(|member| pool_max(&text(member, "scale_label")?))
                    .or_else(|| (!flag(&agent, "is_pool")).then_some(1)),
                running: super::read::count(own().count()),
                busy: super::read::count(own().filter(|s| s.active_bead.is_some()).count()),
                suspended: flag(&agent, "suspended")
                    || (!members.is_empty() && members.iter().all(|m| flag(m, "suspended"))),
                permission_mode: known.and_then(|p| start_setting(p, "permission_mode")),
                effort: known.and_then(|p| start_setting(p, "effort")),
                unrestricted: known
                    .and_then(|p| text(p.get("effective_defaults")?, "permission_mode"))
                    .as_deref()
                    == Some("unrestricted"),
                provider: provider.map(|(label, _)| label),
                name,
            }
        })
        .collect()
}

/// Names go into addresses and commands, so nothing that could mean something else there.
fn check_name(name: &str) -> Result<(), String> {
    let valid = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '/');
    if name.is_empty() || name.starts_with('-') || !name.chars().all(valid) {
        return Err(format!("invalid name '{name}'"));
    }
    Ok(())
}

pub(crate) struct IssueRoute<'a> {
    pub project_path: &'a str,
    pub city_path: &'a str,
    pub target: &'a str,
    pub issue_id: &'a str,
    pub formula: Option<&'a CityFormulaSelection>,
}

fn sling_body(target: &str, issue_id: &str, formula: Option<&CityFormulaSelection>) -> Value {
    // Gas City treats a formula without attached_bead_id as a standalone launch.
    match formula {
        Some(formula) => json!({
            "target": target,
            "attached_bead_id": issue_id,
            "formula": formula.name,
            "vars": formula.vars,
            "no_convoy": true,
        }),
        None => json!({"target": target, "bead": issue_id, "no_convoy": true}),
    }
}

impl GasCity {
    /// Opens a city together with the rig that a project is in it.
    async fn open_for_project(
        &self,
        project_path: &str,
        city_path: &str,
    ) -> Result<(City, Option<String>), String> {
        let city = self.open(city_path).await?;
        let context = self.context(project_path).await?;
        let found = context
            .matches
            .into_iter()
            .find(|found| found.city_path == city.address())
            .ok_or_else(|| format!("This project is not part of the city {}", city.files.name))?;
        Ok((city, found.rig_name))
    }

    /// Who can take issues of this project, and what could keep them from starting.
    pub async fn dispatch_targets(
        &self,
        project_path: &str,
        city_path: &str,
    ) -> Result<DispatchTargets, String> {
        let (city, rig) = self.open_for_project(project_path, city_path).await?;
        let mut gather = Gather::new(&city);
        if city.api.is_none() {
            return Ok(DispatchTargets {
                info: gather.finish(&city),
                rig,
                city_suspended: false,
                rig_suspended: false,
                targets: Vec::new(),
            });
        }
        let (status, config, providers, sessions) = tokio::join!(
            city.api(&["status"], &[]),
            city.api(&["config"], &[]),
            city.api(&["providers", "public"], &[]),
            city.api(&["sessions"], &[("limit", "500")]),
        );
        let mut take = |answer| gather.take(answer).unwrap_or_default();
        let (status, config) = (take(status), take(config));
        let (providers, sessions) = (take(providers), take(sessions));
        let sessions = city
            .reader()
            .sessions(list(&sessions, "items"), &[], &HashMap::new());
        let rig_suspended = rig.as_ref().is_some_and(|rig| {
            let of_status = list(&status, "rig_details").iter();
            of_status
                .chain(list(&config, "rigs"))
                .any(|row| text(row, "name").as_ref() == Some(rig) && flag(row, "suspended"))
        });
        Ok(DispatchTargets {
            targets: targets(rig.as_deref(), &status, &config, &providers, &sessions),
            city_suspended: flag(&status, "suspended"),
            rig_suspended,
            rig,
            info: gather.finish(&city),
        })
    }

    /// Groups the issues in a convoy, so that their progress can be followed. No agent
    /// starts because of it.
    pub async fn create_convoy(
        &self,
        project_path: &str,
        city_path: &str,
        title: &str,
        issues: &[String],
    ) -> Result<String, String> {
        if title.trim().is_empty() || issues.is_empty() {
            return Err("A convoy needs a title and at least one issue".into());
        }
        let (city, rig) = self.open_for_project(project_path, city_path).await?;
        let (api, name) = city.writable()?;
        let mut body = json!({ "title": title.trim(), "items": issues });
        if let Some(rig) = rig {
            body["rig"] = rig.into();
        }
        let answer = api
            .post(name, &["convoys"], &[], Some(&body))
            .await
            .map_err(|error| error.message)?;
        text(&answer, "id").ok_or_else(|| "gc created a convoy but did not name it".into())
    }

    /// Hands one issue to an agent. `snapshot` must be current: the issue is checked again,
    /// because gc accepts one that no agent would take.
    pub async fn send_issue(
        &self,
        project_path: &str,
        city_path: &str,
        target: &str,
        issue_id: &str,
        snapshot: &IssueSnapshot,
        now_ms: f64,
    ) -> Result<SendResult, String> {
        self.route_issue(
            IssueRoute {
                project_path,
                city_path,
                target,
                issue_id,
                formula: None,
            },
            snapshot,
            now_ms,
        )
        .await
    }

    pub(crate) async fn route_issue(
        &self,
        route: IssueRoute<'_>,
        snapshot: &IssueSnapshot,
        now_ms: f64,
    ) -> Result<SendResult, String> {
        let IssueRoute {
            project_path,
            city_path,
            target,
            issue_id,
            formula,
        } = route;
        check_name(target)?;
        check_name(issue_id)?;
        let checked = plan(snapshot, &[issue_id.to_owned()], now_ms);
        let reason = checked
            .issues
            .iter()
            .find(|issue| issue.id == issue_id)
            .map_or(Some(LeftOutReason::Missing), |issue| issue.reason);
        if reason.is_some() {
            return Ok(SendResult {
                outcome: SendOutcome::LeftOut,
                reason,
                message: None,
            });
        }
        let (city, rig) = self.open_for_project(project_path, city_path).await?;
        if split_rig(target).0 != rig.as_deref() {
            return Err(format!("{target} does not work on this project"));
        }
        let (api, name) = city.writable()?;
        if let Some(selected) = formula {
            let catalogue = city.formula_catalogue(rig.as_deref()).await?;
            let current = catalogue
                .formulas
                .iter()
                .find(|f| f.name == selected.name)
                .ok_or("This formula is no longer available for this project")?;
            current.validate(selected)?;
        }
        // The convoy exists already. Without no_convoy, gc would add one per issue.
        let body = sling_body(target, issue_id, formula);
        let (outcome, message) = match api.post(name, &["sling"], &[], Some(&body)).await {
            Ok(reply) if formula.is_some_and(|selected| {
                reply["mode"] != "attached" || reply["attached_bead_id"] != issue_id
                    || reply["formula"] != selected.name || reply["status"] != "slung"
            }) => (
                SendOutcome::Unsure,
                Some("Gas City did not confirm the formula attachment. Check the issue before retrying.".into()),
            ),
            Ok(_) => (SendOutcome::Sent, None),
            Err(ApiError {
                status: Some(400..=499),
                message,
            }) => (SendOutcome::Refused, Some(message)),
            Err(error) => (SendOutcome::Unsure, Some(error.message)),
        };
        Ok(SendResult {
            outcome,
            reason: None,
            message,
        })
    }
}

#[cfg(test)]
#[path = "dispatch_tests.rs"]
mod tests;
