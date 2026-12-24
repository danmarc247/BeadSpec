//! The project configuration and the details of a change as forms. A form changes only the
//! settings that it shows.
use std::path::Path;

use super::{OpenSpec, Place, PlanningSave, Save};
use crate::commands::spec_review::files::SpecFile;
use crate::openspec_yaml::{self as yaml, Node};

/// The extra rules for one document of a workflow.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DocumentRules {
    pub document: String,
    pub rules: Vec<String>,
}

/// The settings of a project that a form can show.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ProjectSettings {
    pub schema: String,
    pub context: String,
    pub rules: Vec<DocumentRules>,
    pub apply_guidance: Vec<String>,
    pub archive_guidance: Vec<String>,
}

/// The details of a change that a form can show.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeDetails {
    pub schema: String,
    pub preset: String,
    /// `YYYY-MM-DD`.
    pub created: String,
    pub goal: String,
    pub affected_areas: Vec<String>,
    pub initiative_store: String,
    pub initiative_id: String,
    pub skip_specs: bool,
    pub retire_capabilities: Vec<String>,
}

/// A settings file, and its content for a form.
#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct SettingsFile<T> {
    pub path: String,
    /// `None` when there is no such file yet.
    pub file: Option<SpecFile>,
    /// `None` when the file has to be edited as text. `problem` says why.
    pub form: Option<T>,
    pub problem: Option<String>,
    /// Settings in the file that the form does not show.
    pub other: Vec<String>,
}

/// Reads typed values. A value of another type means that the form cannot show the file.
pub(super) struct Fields(Node);

impl Fields {
    fn wrong<T>(key: &str, expected: &str) -> Result<T, String> {
        Err(format!("“{key}” is not {expected}."))
    }
    pub(super) fn at(&self, path: &[&str]) -> Result<Option<&Node>, String> {
        let mut node = &self.0;
        for key in path {
            match node.get(key) {
                Some(next) if next.is_nothing() => return Ok(None),
                Some(next) => node = next,
                None if matches!(node, Node::Map(_)) => return Ok(None),
                None => return Self::wrong(path[0], "a group of settings"),
            }
        }
        Ok(Some(node))
    }
    fn optional_text(&self, path: &[&str]) -> Result<String, String> {
        match self.at(path)? {
            None => Ok(String::new()),
            Some(Node::Text(text)) => Ok(text.clone()),
            Some(_) => Self::wrong(&path.join("."), "text"),
        }
    }
    fn list_of(key: &str, node: &Node) -> Result<Vec<String>, String> {
        let texts: Option<Vec<String>> = match node {
            Node::List(items) => items.iter().map(|i| i.text().map(str::to_owned)).collect(),
            _ => None,
        };
        texts.map_or_else(|| Self::wrong(key, "a list of texts"), Ok)
    }
    fn list_of_texts(&self, path: &[&str]) -> Result<Vec<String>, String> {
        self.at(path)?
            .map_or(Ok(Vec::new()), |node| Self::list_of(&path.join("."), node))
    }
    fn switch(&self, key: &str) -> Result<bool, String> {
        match self.at(&[key])? {
            None => Ok(false),
            Some(Node::Plain(value)) if value == "true" => Ok(true),
            Some(Node::Plain(value)) if value == "false" => Ok(false),
            Some(_) => Self::wrong(key, "true or false"),
        }
    }
}

/// Changes one top-level key after the other.
pub(super) struct Draft {
    pub(super) text: String,
    root: Node,
    notes: Vec<String>,
}

impl Draft {
    pub(super) fn set(&mut self, path: &[&str], value: Option<Node>) -> Result<(), String> {
        self.root = self.root.clone().with(path, value);
        let changed = yaml::set(&self.text, path[0], self.root.get(path[0]))?;
        self.text = changed.text;
        if changed.lost_comments {
            self.notes
                .push(format!("Comments inside “{}” will be removed.", path[0]));
        }
        Ok(())
    }
}

fn some_text(text: &str) -> Option<Node> {
    Some(text)
        .filter(|text| !text.trim().is_empty())
        .map(|text| Node::Text(text.into()))
}

fn some_texts(texts: &[String]) -> Option<Node> {
    let texts: Vec<&String> = texts.iter().filter(|t| !t.trim().is_empty()).collect();
    (!texts.is_empty()).then(|| Node::texts(texts))
}

pub(super) trait Form: Default + PartialEq + Clone {
    /// The top-level keys that the form shows.
    const KEYS: &'static [&'static str];
    fn read(fields: &Fields) -> Result<Self, String>;
    /// Writes the fields that differ from `old`.
    fn write(&self, old: &Self, draft: &mut Draft) -> Result<(), String>;
}

impl Form for ProjectSettings {
    const KEYS: &'static [&'static str] = &["schema", "context", "rules", "operations"];

    fn read(fields: &Fields) -> Result<Self, String> {
        let rules = match fields.at(&["rules"])? {
            None => Vec::new(),
            Some(Node::Map(entries)) => entries
                .iter()
                .map(|(document, rules)| {
                    Ok(DocumentRules {
                        document: document.clone(),
                        rules: Fields::list_of(&format!("rules.{document}"), rules)?,
                    })
                })
                .collect::<Result<_, String>>()?,
            Some(_) => return Fields::wrong("rules", "a group of settings"),
        };
        Ok(Self {
            schema: fields.optional_text(&["schema"])?,
            context: fields.optional_text(&["context"])?,
            rules,
            apply_guidance: fields.list_of_texts(&["operations", "apply", "guidance"])?,
            archive_guidance: fields.list_of_texts(&["operations", "archive", "guidance"])?,
        })
    }

    fn write(&self, old: &Self, draft: &mut Draft) -> Result<(), String> {
        if self.schema != old.schema {
            draft.set(&["schema"], some_text(&self.schema))?;
        }
        if self.context != old.context {
            draft.set(&["context"], some_text(&self.context))?;
        }
        if self.rules != old.rules {
            let rules: Vec<_> = self
                .rules
                .iter()
                .filter_map(|entry| Some((entry.document.clone(), some_texts(&entry.rules)?)))
                .collect();
            draft.set(&["rules"], (!rules.is_empty()).then_some(Node::Map(rules)))?;
        }
        for (operation, new, old) in [
            ("apply", &self.apply_guidance, &old.apply_guidance),
            ("archive", &self.archive_guidance, &old.archive_guidance),
        ] {
            if new != old {
                draft.set(&["operations", operation, "guidance"], some_texts(new))?;
            }
        }
        Ok(())
    }
}

impl Form for ChangeDetails {
    const KEYS: &'static [&'static str] = &[
        "schema",
        "preset",
        "created",
        "goal",
        "affected_areas",
        "initiative",
        "skip_specs",
        "retire_capabilities",
    ];

    fn read(fields: &Fields) -> Result<Self, String> {
        Ok(Self {
            schema: fields.optional_text(&["schema"])?,
            preset: fields.optional_text(&["preset"])?,
            created: fields.optional_text(&["created"])?,
            goal: fields.optional_text(&["goal"])?,
            affected_areas: fields.list_of_texts(&["affected_areas"])?,
            initiative_store: fields.optional_text(&["initiative", "store"])?,
            initiative_id: fields.optional_text(&["initiative", "id"])?,
            skip_specs: fields.switch("skip_specs")?,
            retire_capabilities: fields.list_of_texts(&["retire_capabilities"])?,
        })
    }

    fn write(&self, old: &Self, draft: &mut Draft) -> Result<(), String> {
        for (key, new, old) in [
            ("schema", &self.schema, &old.schema),
            ("preset", &self.preset, &old.preset),
            ("created", &self.created, &old.created),
            ("goal", &self.goal, &old.goal),
        ] {
            if new != old {
                draft.set(&[key], some_text(new))?;
            }
        }
        for (key, new, old) in [
            ("affected_areas", &self.affected_areas, &old.affected_areas),
            (
                "retire_capabilities",
                &self.retire_capabilities,
                &old.retire_capabilities,
            ),
        ] {
            if new != old {
                draft.set(&[key], some_texts(new))?;
            }
        }
        for (key, new, old) in [
            ("store", &self.initiative_store, &old.initiative_store),
            ("id", &self.initiative_id, &old.initiative_id),
        ] {
            if new != old {
                draft.set(&["initiative", key], some_text(new))?;
            }
        }
        if self.skip_specs != old.skip_specs {
            let value = self.skip_specs.then(|| Node::Plain("true".into()));
            draft.set(&["skip_specs"], value)?;
        }
        Ok(())
    }
}

pub(super) fn read_form<T: Form>(path: &str, file: Option<SpecFile>) -> SettingsFile<T> {
    let text = file.as_ref().map_or("", |file| file.text.as_str());
    let read = yaml::parse(text).and_then(|root| {
        let other = match &root {
            Node::Map(entries) => entries
                .iter()
                .map(|(key, _)| key.clone())
                .filter(|key| !T::KEYS.contains(&key.as_str()))
                .collect(),
            _ => Vec::new(),
        };
        Ok((T::read(&Fields(root))?, other))
    });
    let (form, problem, other) = match read {
        Ok((form, other)) => (Some(form), None, other),
        Err(problem) => (None, Some(problem), Vec::new()),
    };
    SettingsFile {
        path: path.into(),
        file,
        form,
        problem,
        other,
    }
}

/// The text of the file with the values of the form, and what gets lost.
pub(super) fn apply_form<T: Form>(text: &str, form: &T) -> Result<(String, Vec<String>), String> {
    let root = yaml::parse(text)?;
    let old = T::read(&Fields(root.clone()))?;
    let mut draft = Draft {
        text: text.into(),
        root,
        notes: Vec::new(),
    };
    form.write(&old, &mut draft)?;
    draft.notes.dedup();
    Ok((draft.text, draft.notes))
}

/// A form that is to be saved into `file`.
pub(super) struct FormSave<'a, T> {
    pub path: &'a str,
    pub file: Option<SpecFile>,
    pub form: T,
    pub expected_hash: Option<String>,
    pub accept_warnings: bool,
}

pub(super) async fn save_form<T: Form>(
    cli: Result<OpenSpec, String>,
    place: &Place,
    changes: FormSave<'_, T>,
    scratch: &Path,
) -> Result<PlanningSave, String> {
    let file = changes.file;
    if file.as_ref().map(|file| &file.hash) != changes.expected_hash.as_ref() {
        return Ok(PlanningSave::Conflict { file });
    }
    let text = file.as_ref().map_or("", |file| file.text.as_str());
    let (text, notes) = apply_form(text, &changes.form)?;
    let request = Save {
        path: changes.path,
        text: &text,
        expected_hash: changes.expected_hash.as_deref(),
        accept_warnings: changes.accept_warnings,
        notes,
    };
    super::save(cli, place, request, scratch).await
}
