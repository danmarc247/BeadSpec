//! The tools: names, descriptions, what they need and who answers them.
use super::projects::{Module, Modules, Project};
use super::reply::{Problem, Reply};
use super::{beads, changes, focus, insight, projects, Server};
use rmcp::handler::server::common::schema_for_input;
use rmcp::model::{JsonObject, Tool, ToolAnnotations};
use rmcp::schemars::JsonSchema;
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;

/// What a tool does to the project.
#[derive(Clone, Copy, PartialEq)]
enum Effect {
    Read,
    /// Adds something and leaves the rest as it is.
    Add,
    /// Replaces or removes something.
    Change,
    /// Changes only what this program works with, or what the window shows.
    Session,
}

/// What a project must have.
#[derive(Clone, Copy)]
enum Need {
    Nothing,
    AnyProject,
    One(Module),
}

pub struct Spec {
    pub name: &'static str,
    need: Need,
    effect: Effect,
    description: &'static str,
    schema: fn() -> Result<Arc<JsonObject>, String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
struct NoArgs {}

macro_rules! tools {
    ($($name:literal $need:expr, $effect:ident, $args:ty, $description:literal;)*) => {
        &[$(Spec {
            name: $name,
            need: $need,
            effect: Effect::$effect,
            description: $description,
            schema: schema_for_input::<$args>,
        }),*]
    };
}

const BEADS: Need = Need::One(Module::Beads);
const OPENSPEC: Need = Need::One(Module::OpenSpec);

#[rustfmt::skip]
static TOOLS: &[Spec] = tools! {
    "project_list" Need::Nothing, Read, projects::ListArgs,
        "List the projects BeadSpec+ knows, with the modules of each.";
    "project_current" Need::Nothing, Read, NoArgs,
        "Show the project that calls without `project` use, and its modules.";
    "project_select" Need::Nothing, Session, projects::SelectArgs,
        "Choose the project for later calls. The offered tools change with it.";
    "issue_list" BEADS, Read, beads::ListArgs,
        "List issues, most urgent first. Leaves out closed issues unless `status` asks for them.";
    "issue_ready" BEADS, Read, beads::ReadyArgs,
        "List issues that can be started now, with the reason and what each one unblocks.";
    "issue_show" BEADS, Read, beads::ShowArgs,
        "Show one issue with its texts, dependencies and `revision`. Long texts are cut; pass `field` to read one in full.";
    "issue_create" BEADS, Add, beads::CreateArgs,
        "Create an issue. Every call creates a new one.";
    "issue_update" BEADS, Change, beads::UpdateArgs,
        "Change status, priority, labels or assignee of an issue. Pass `expected_revision` from issue_show, so that a change by someone else is not overwritten.";
    "issue_comment" BEADS, Add, beads::CommentArgs,
        "Add a comment to an issue. Every call adds one.";
    "issue_link" BEADS, Add, beads::LinkArgs,
        "Record that an issue depends on another one.";
    "issue_unlink" BEADS, Change, beads::UnlinkArgs,
        "Remove the dependency of an issue on another one.";
    "decision_list" BEADS, Read, beads::DecisionsArgs,
        "List issues that wait for a decision by a person.";
    "decision_answer" BEADS, Change, beads::AnswerArgs,
        "Record the person's answer to a decision and close it. Use this only for an answer the person gave you.";
    "change_list" OPENSPEC, Read, changes::ListArgs,
        "List OpenSpec changes with the progress of their tasks and issues.";
    "change_read" OPENSPEC, Read, changes::ReadArgs,
        "List the documents of an OpenSpec change, or read one of them by its `path`.";
    "change_validate" OPENSPEC, Read, changes::ValidateArgs,
        "Check an OpenSpec change with the OpenSpec command.";
    "change_task_context" OPENSPEC, Read, changes::TaskContextArgs,
        "Build a budgeted (~8k chars) task-scoped context pack with linked requirements, design, and REQ-* code/test references.";
    "change_issues" BEADS, Read, changes::IssuesArgs,
        "List the issues that belong to an OpenSpec change.";
    "change_link_issue" BEADS, Add, changes::LinkArgs,
        "Mark an issue as part of an OpenSpec change.";
    "city_overview" Need::One(Module::GasCity), Read, insight::CityArgs,
        "Show the Gas City of the project: agents, work, and what waits for a person or is stuck.";
    "code_impact" Need::One(Module::Code), Read, insight::ImpactArgs,
        "Show what a change to a function, class or other symbol can affect, from the GitNexus index.";
    "focus_issue" BEADS, Session, focus::IssueArgs,
        "Show an issue in the BeadSpec+ window, if the person lets it follow you.";
    "focus_change" OPENSPEC, Session, focus::ChangeArgs,
        "Show an OpenSpec change in the BeadSpec+ window, if the person lets it follow you.";
    "focus_view" Need::AnyProject, Session, focus::ViewArgs,
        "Show a view of the project in the BeadSpec+ window, if the person lets it follow you.";
};

/// Tools about the issues of a change need both modules.
fn needs_openspec(spec: &Spec) -> bool {
    spec.name.starts_with("change_")
}

impl Spec {
    /// The definition a client sees.
    pub fn tool(&self) -> Tool {
        let mut schema = (self.schema)()
            .map(|schema| (*schema).clone())
            .unwrap_or_default();
        if !matches!(self.need, Need::Nothing) {
            let project = json!({
                "type": "string",
                "description": "Id, name or path of another project than the current one.",
            });
            if let Value::Object(properties) = schema
                .entry("properties")
                .or_insert_with(|| Value::Object(JsonObject::new()))
            {
                properties.insert("project".into(), project);
            }
        }
        let read = self.effect == Effect::Read;
        let annotations = ToolAnnotations::new()
            .read_only(read)
            .destructive(self.effect == Effect::Change)
            .idempotent(matches!(self.effect, Effect::Read | Effect::Session))
            .open_world(false);
        Tool::new(self.name, self.description, schema).with_annotations(annotations)
    }

    fn changes_projects(&self) -> bool {
        matches!(self.effect, Effect::Add | Effect::Change)
    }

    fn check(&self, modules: &Modules) -> Result<(), Problem> {
        let own = match self.need {
            Need::One(module) => Some(module),
            _ => None,
        };
        let also = needs_openspec(self).then_some(Module::OpenSpec);
        for module in own.into_iter().chain(also) {
            modules.require(module)?;
        }
        Ok(())
    }
}
pub fn find(name: &str) -> Option<&'static Spec> {
    TOOLS.iter().find(|spec| spec.name == name)
}

/// The tools that work right now.
pub async fn offered(server: &Server) -> Vec<Tool> {
    let modules = match server.current() {
        Some(project) => Modules::of(server, &project).await.ok(),
        None => None,
    };
    TOOLS
        .iter()
        .filter(|spec| !(server.read_only && spec.changes_projects()))
        .filter(|spec| match (&modules, spec.need) {
            (_, Need::Nothing) => true,
            (Some(modules), _) => spec.check(modules).is_ok(),
            (None, _) => false,
        })
        .map(Spec::tool)
        .collect()
}

fn invalid(message: impl Into<String>) -> Problem {
    Problem::new("invalid_arguments", message)
}

fn parse<T: DeserializeOwned>(arguments: JsonObject) -> Result<T, Problem> {
    serde_json::from_value(Value::Object(arguments)).map_err(|error| invalid(error.to_string()))
}

pub async fn call(
    server: &Server,
    spec: &Spec,
    mut arguments: JsonObject,
) -> Result<Reply, Problem> {
    match spec.name {
        "project_list" => return projects::list(server, parse(arguments)?).await,
        "project_current" => {
            parse::<NoArgs>(arguments)?;
            return projects::current(server).await;
        }
        "project_select" => return projects::select(server, parse(arguments)?).await,
        _ => {}
    }
    if server.read_only && spec.changes_projects() {
        return Err(
            Problem::new("read_only", "This server was started with --read-only.")
                .hint("Tell the person what you would change."),
        );
    }
    let wanted = match arguments.remove("project") {
        None | Some(Value::Null) => None,
        Some(Value::String(wanted)) => Some(wanted),
        Some(_) => return Err(invalid("`project` must be a string.")),
    };
    let project = server.project(wanted.as_deref()).await?;
    spec.check(&Modules::of(server, &project).await?)?;
    let reply = answer(server, &project, spec.name, arguments).await?;
    Ok(reply.fact("project", project.id))
}

async fn answer(
    server: &Server,
    project: &Project,
    name: &str,
    arguments: JsonObject,
) -> Result<Reply, Problem> {
    macro_rules! run {
        ($handler:path) => {
            $handler(server, project, parse(arguments)?).await
        };
    }
    match name {
        "issue_list" => run!(beads::list),
        "issue_ready" => run!(beads::ready),
        "issue_show" => run!(beads::show),
        "issue_create" => run!(beads::create),
        "issue_update" => run!(beads::update),
        "issue_comment" => run!(beads::comment),
        "issue_link" => run!(beads::link),
        "issue_unlink" => run!(beads::unlink),
        "decision_list" => run!(beads::decisions),
        "decision_answer" => run!(beads::answer),
        "change_list" => run!(changes::list),
        "change_read" => run!(changes::read),
        "change_validate" => run!(changes::validate),
        "change_task_context" => run!(changes::task_context),
        "change_issues" => run!(changes::issues),
        "change_link_issue" => run!(changes::link_issue),
        "city_overview" => run!(insight::city),
        "code_impact" => run!(insight::impact),
        "focus_issue" => run!(focus::issue),
        "focus_change" => run!(focus::change),
        "focus_view" => run!(focus::view),
        _ => Err(Problem::new("failed", "This tool is not finished.")),
    }
}
