//! Lifecycle actions: instructions that an agent follows at a step of a change. Neither OpenSpec
//! nor BeadSpec+ runs them.
use std::path::Path;

use serde_json::Value;

use super::forms::{read_form, Draft, Fields, Form};
use super::{
    check_change_name, cli_problem, save_configuration, string, strings, Node, OpenSpec, Place,
    PlanningSave,
};

/// An action at one hook, with the names filled in by OpenSpec.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct LifecycleAction {
    pub id: String,
    /// `suggest` or `auto`.
    pub mode: String,
    pub title: String,
    pub description: Option<String>,
    pub instructions: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct HookActions {
    /// Such as `change.archive.before`.
    pub hook: String,
    pub actions: Vec<LifecycleAction>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PresetActions {
    pub preset: String,
    pub hooks: Vec<HookActions>,
    pub problem: Option<String>,
}

/// An action as the project configuration defines it.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ActionDefinition {
    pub id: String,
    pub title: String,
    pub description: String,
    pub instructions: String,
}

/// When an action is due. The triggers of one hook apply in their order.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ActionTrigger {
    pub hook: String,
    pub action: String,
    /// `suggest` or `auto`.
    pub mode: String,
}

/// The actions that the project itself defines.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ActionSettings {
    pub actions: Vec<ActionDefinition>,
    pub triggers: Vec<ActionTrigger>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct LifecycleSettings {
    pub own: ActionSettings,
    /// Identifies the configuration that these settings come from.
    pub hash: Option<String>,
    pub presets: Vec<PresetActions>,
    /// Why OpenSpec cannot use the actions.
    pub problem: Option<String>,
}

/// A step of a change that can have actions.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "operation", rename_all = "snake_case")]
pub enum LifecycleOperation {
    Create {
        preset: Option<String>,
        schema: Option<String>,
    },
    Apply {
        change: String,
    },
    Archive {
        change: String,
    },
}

/// What an agent does before and after one step of a change.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct OperationActions {
    pub before: Vec<LifecycleAction>,
    pub completed: Vec<LifecycleAction>,
    pub problem: Option<String>,
}

fn read_actions(list: &Value) -> Vec<LifecycleAction> {
    list.as_array()
        .into_iter()
        .flatten()
        .map(|action| LifecycleAction {
            id: string(&action["id"]),
            mode: string(&action["mode"]),
            title: string(&action["title"]),
            description: action["description"].as_str().map(str::to_owned),
            instructions: string(&action["instructions"]),
        })
        .collect()
}

fn problem(error: &Value) -> Option<String> {
    let issues = strings(&error["issues"]);
    if issues.is_empty() {
        error["message"].as_str().map(str::to_owned)
    } else {
        Some(issues.join("\n"))
    }
}

fn read_presets(output: &Value) -> Vec<PresetActions> {
    let hooks = |preset: &Value| {
        let hooks = preset["hooks"].as_array().into_iter().flatten();
        hooks
            .map(|entry| HookActions {
                hook: string(&entry["hook"]),
                actions: read_actions(&entry["actions"]),
            })
            .collect()
    };
    let presets = output["presets"].as_array().into_iter().flatten();
    presets
        .map(|preset| PresetActions {
            preset: string(&preset["name"]),
            hooks: hooks(preset),
            problem: problem(&preset["error"]),
        })
        .collect()
}

fn text_of(node: &Node, key: &str) -> String {
    node.get(key)
        .and_then(Node::text)
        .unwrap_or_default()
        .into()
}

impl Form for ActionSettings {
    const KEYS: &'static [&'static str] = &["lifecycle"];

    /// OpenSpec checks the settings itself, so a field of the wrong type is empty.
    fn read(fields: &Fields) -> Result<Self, String> {
        let actions = match fields.at(&["lifecycle", "actions"])? {
            Some(Node::Map(actions)) => &actions[..],
            _ => &[],
        };
        let triggers = fields.at(&["lifecycle", "triggers"])?;
        Ok(Self {
            actions: actions
                .iter()
                .map(|(id, action)| ActionDefinition {
                    id: id.clone(),
                    title: text_of(action, "title"),
                    description: text_of(action, "description"),
                    instructions: text_of(action, "instructions").trim_end().into(),
                })
                .collect(),
            triggers: triggers
                .map_or(&[][..], Node::list)
                .iter()
                .map(|trigger| ActionTrigger {
                    hook: text_of(trigger, "on"),
                    action: text_of(trigger, "action"),
                    mode: text_of(trigger, "mode"),
                })
                .collect(),
        })
    }

    fn write(&self, old: &Self, draft: &mut Draft) -> Result<(), String> {
        if self != old {
            draft.set(&["lifecycle"], self.node())?;
        }
        if draft.text.trim().is_empty() {
            // OpenSpec uses this workflow without a setting too, and a file needs one.
            draft.set(&["schema"], Some(Node::Text("spec-driven".into())))?;
        }
        Ok(())
    }
}

impl ActionSettings {
    fn node(&self) -> Option<Node> {
        if self.actions.is_empty() && self.triggers.is_empty() {
            return None;
        }
        let group = |fields: &[(&str, &str)]| {
            let fields = fields.iter().filter(|(_, text)| !text.trim().is_empty());
            let field = |(key, text): &(&str, &str)| {
                ((*key).to_owned(), Node::Text(text.trim().to_owned()))
            };
            Node::Map(fields.map(field).collect())
        };
        let actions = self.actions.iter().map(|action| {
            let fields = [
                ("title", action.title.as_str()),
                ("description", &action.description),
                ("instructions", &action.instructions),
            ];
            (action.id.clone(), group(&fields))
        });
        let triggers = self.triggers.iter().map(|trigger| {
            group(&[
                ("on", trigger.hook.as_str()),
                ("action", &trigger.action),
                ("mode", &trigger.mode),
            ])
        });
        Some(Node::Map(vec![
            ("actions".into(), Node::Map(actions.collect())),
            ("triggers".into(), Node::List(triggers.collect())),
        ]))
    }
}

pub(in crate::commands::spec_review::workflow) async fn read(
    cli: &OpenSpec,
    place: &Place,
) -> Result<LifecycleSettings, String> {
    let (path, file) = place.configuration().await?;
    let read = read_form::<ActionSettings>(path, file);
    let output = cli.json(&["lifecycle", "actions", "--json"]).await?;
    let own = read.form.ok_or_else(|| {
        let problem = read.problem.unwrap_or_default();
        format!("Cannot read the actions in {path}. {problem}")
    })?;
    Ok(LifecycleSettings {
        own,
        hash: read.file.map(|file| file.hash),
        presets: read_presets(&output),
        problem: cli_problem(&output).map(|problem| problem.message),
    })
}

pub(in crate::commands::spec_review::workflow) async fn save(
    cli: Result<OpenSpec, String>,
    place: &Place,
    form: ActionSettings,
    expected_hash: Option<String>,
    accept_warnings: bool,
    scratch: &Path,
) -> Result<PlanningSave, String> {
    save_configuration(cli, place, form, expected_hash, accept_warnings, scratch).await
}

fn operation_args(operation: &LifecycleOperation) -> Result<Vec<String>, String> {
    let (name, flags) = match operation {
        LifecycleOperation::Create { preset, schema } => {
            let flag = |name: &str, value: &Option<String>| {
                value.as_ref().map(|value| format!("--{name}={value}"))
            };
            let flags = [flag("preset", preset), flag("schema", schema)];
            ("create", flags.into_iter().flatten().collect())
        }
        LifecycleOperation::Apply { change } | LifecycleOperation::Archive { change } => {
            check_change_name(change)?;
            let is_apply = matches!(operation, LifecycleOperation::Apply { .. });
            (
                if is_apply { "apply" } else { "archive" },
                vec![format!("--change={change}")],
            )
        }
    };
    let mut args = vec!["instructions".to_owned(), name.into(), "--json".into()];
    args.extend(flags);
    Ok(args)
}

/// The actions for one step, those of the preset first.
pub(in crate::commands::spec_review::workflow) async fn actions(
    cli: &OpenSpec,
    operation: &LifecycleOperation,
) -> Result<OperationActions, String> {
    let args = operation_args(operation)?;
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = cli.json(&args).await?;
    if let Some(problem) = cli_problem(&output) {
        return Err(problem.message);
    }
    Ok(OperationActions {
        before: read_actions(&output["lifecycle"]["before"]),
        completed: read_actions(&output["lifecycle"]["completed"]),
        problem: problem(&output["lifecycleError"]),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::spec_review::files::SpecFile;
    use crate::commands::spec_review::workflow::planning::forms::apply_form;

    const CONFIG: &str = "schema: spec-driven\n\n# Steps for agents\nlifecycle:\n  actions:\n    announce:\n      title: Announce it\n      instructions: |\n        Post a message.\n        Name the change.\n    check:\n      instructions: Check it\n  triggers:\n    - {on: change.archive.completed, action: announce, mode: suggest}\n    - {on: change.archive.completed, action: check, mode: auto}\nrules:\n  specs: [Be short]\n";

    fn read_text(text: &str) -> ActionSettings {
        read_form::<ActionSettings>(
            "openspec/config.yaml",
            Some(SpecFile::new("".into(), text.into())),
        )
        .form
        .unwrap()
    }

    #[test]
    fn settings_survive_a_round_trip_and_leave_the_rest_alone() {
        let mut own = read_text(CONFIG);
        assert_eq!(own.actions[0].id, "announce");
        assert_eq!(
            own.actions[0].instructions,
            "Post a message.\nName the change."
        );
        assert_eq!((own.actions[1].title.as_str(), own.triggers.len()), ("", 2));
        assert_eq!(apply_form(CONFIG, &own).unwrap().0, CONFIG);

        own.actions[1].title = "Check: \"twice\"".into();
        own.triggers.swap(0, 1);
        let (text, notes) = apply_form(CONFIG, &own).unwrap();
        assert!(text.starts_with("schema: spec-driven\n") && text.contains("[Be short]"));
        assert_eq!((read_text(&text), notes.len()), (own.clone(), 0));

        let (empty, _) = apply_form(CONFIG, &ActionSettings::default()).unwrap();
        assert!(!empty.contains("announce") && empty.contains("Be short"));
        assert_eq!(read_text(&empty), ActionSettings::default());

        // The last action of a file without other settings.
        let (only, _) = apply_form("", &own).unwrap();
        let (left, _) = apply_form(&only, &ActionSettings::default()).unwrap();
        assert_eq!(left, "schema: spec-driven\n");
    }

    #[test]
    fn asks_openspec_for_one_step() {
        let args = |operation| operation_args(&operation).map(|args| args.join(" "));
        let change = "add-keys".to_owned();
        assert_eq!(
            args(LifecycleOperation::Archive { change }).unwrap(),
            "instructions archive --json --change=add-keys"
        );
        let create = LifecycleOperation::Create {
            preset: Some("quality".into()),
            schema: None,
        };
        assert_eq!(
            args(create).unwrap(),
            "instructions create --json --preset=quality"
        );
        let change = "../x".to_owned();
        assert!(args(LifecycleOperation::Apply { change }).is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn only_settings_that_openspec_accepts_are_saved() {
        use crate::test_programs::write_program;
        let folder = tempfile::tempdir().unwrap();
        let config = folder.path().join("openspec/config.yaml");
        std::fs::create_dir_all(config.parent().unwrap()).unwrap();
        std::fs::write(&config, CONFIG).unwrap();
        // Rejects an action with the name "bad".
        write_program(
            &folder.path().join("cli"),
            "#!/bin/sh\ncase $1 in schemas) echo '[{\"name\":\"spec-driven\",\"artifacts\":[\"specs\"]}]'; exit ;; esac\nif grep -q bad openspec/config.yaml; then echo '{\"lifecycleError\":{\"issues\":[\"No such action\"]}}'; else echo '{\"hooks\":[],\"presets\":[{\"name\":\"team\",\"hooks\":[{\"hook\":\"change.create.before\",\"actions\":[{\"id\":\"ask\",\"mode\":\"auto\",\"title\":\"Ask\",\"instructions\":\"Ask\"}]}]}]}'; fi\n",
        );
        let cli = OpenSpec::Local {
            program: folder.path().join("cli"),
            dir: folder.path().into(),
        };
        let place = Place::Here(folder.path().into());
        let scratch = folder.path().join("scratch");
        let save = |settings: &LifecycleSettings| {
            let (cli, place, scratch) = (cli.clone(), &place, &scratch);
            let (own, hash) = (settings.own.clone(), settings.hash.clone());
            async move {
                save(Ok(cli), place, own, hash, false, scratch)
                    .await
                    .unwrap()
            }
        };
        let mut settings = read(&cli, &place).await.unwrap();
        assert_eq!(settings.presets[0].hooks[0].actions[0].title, "Ask");
        assert_eq!(settings.problem, None);

        settings.own.actions[1].id = "bad".into();
        let refused = save(&settings).await;
        assert!(
            matches!(&refused, PlanningSave::Problems { errors, .. } if errors == &["No such action"]),
            "{refused:?}"
        );
        assert_eq!(std::fs::read_to_string(&config).unwrap(), CONFIG);

        settings.own.actions.truncate(1);
        settings.own.triggers.truncate(1);
        let saved = save(&settings).await;
        assert!(matches!(saved, PlanningSave::Saved { .. }), "{saved:?}");
        assert_eq!(read(&cli, &place).await.unwrap().own, settings.own);
        // The settings on screen are out of date now.
        let stale = save(&settings).await;
        assert!(matches!(stale, PlanningSave::Conflict { .. }), "{stale:?}");
    }
}
