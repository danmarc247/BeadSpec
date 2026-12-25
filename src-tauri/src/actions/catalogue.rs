//! What BeadSpec+ can do with the tools, as data.
//!
//! The backend builds every command from this list and from checked values. The window gets
//! the same list through `src/bindings.ts` and makes its menus, forms and search from it.
//! To add an action, add an entry here and, if it changes data, a test in `tests/actions.rs`
//! that runs it and its undo with the real tool.
use serde::Serialize;
use specta::Type;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Tool {
    Beads,
    Gitnexus,
    Ruflo,
}

/// A text for project managers and one for developers.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Type)]
pub struct Wording {
    pub manager: &'static str,
    pub developer: &'static str,
}

const fn same(text: &'static str) -> Wording {
    Wording {
        manager: text,
        developer: text,
    }
}

/// How much stands between the click and the effect.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Risk {
    /// Changes nothing.
    Reads,
    /// Can be undone. Runs at once, unless there is no undo here; then it asks.
    Reversible,
    /// Changes much, sends data away, costs money or stops something. Always asks.
    Consequences,
    /// Destroys something for good. Always asks and says what is lost.
    Destroys,
}

/// The page of the menu an action is on, in the order of the menu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Section {
    Change,
    /// Links to other issues, on a page of its own.
    Connect,
    /// Last, below a line.
    Remove,
}

/// Why an action cannot be used, or does not make sense, for these issues.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Condition {
    /// Shown for one issue only.
    OneIssue,
    /// Greyed out with a reason while the issue is closed.
    NotClosed,
    /// Shown only for an open gate issue.
    OpenGate,
    /// Operates on the project or tool rather than selected issues.
    ProjectWide,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ParameterKind {
    /// Another issue of the project.
    Issue,
    /// Single-line text such as a label, key, namespace, or reason.
    Text,
    /// Text of any length.
    LongText,
}

/// A value that the person enters first.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Type)]
pub struct Parameter {
    pub name: &'static str,
    pub kind: ParameterKind,
    pub label: &'static str,
}

/// `{issue}` stands for the ID, `{count}` for the number of issues, `{other}` for the value
/// of the parameter with that name.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Type)]
pub struct Question {
    pub one: &'static str,
    pub many: &'static str,
    /// The button that starts it.
    pub confirm: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Undo {
    /// The issues that it can change are saved first and put back.
    /// `except` is what does not come back, if anything.
    Rows { except: Option<&'static str> },
    /// Cannot be undone, or does not change tracked project data.
    None { reason: &'static str },
}

/// One part of a command line.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Arg {
    Text(&'static str),
    /// The IDs of the issues, each as an argument of its own.
    Issues,
    /// The value of a parameter, as an argument of its own.
    Value(&'static str),
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Type)]
pub struct ActionInfo {
    pub id: &'static str,
    pub tool: Tool,
    pub label: Wording,
    /// One sentence for the form and the page of the tool.
    pub help: Wording,
    /// A name from `src/components/ui/Icon.tsx`.
    pub icon: &'static str,
    /// More words to find it by.
    pub keywords: &'static str,
    pub risk: Risk,
    pub section: Section,
    pub conditions: &'static [Condition],
    pub parameters: &'static [Parameter],
    pub question: Question,
    /// The message when it is done, for one issue and for several.
    pub done: (&'static str, &'static str),
    pub undo: Undo,
    #[serde(skip)]
    pub command: &'static [Arg],
    /// The parameter that the command reads from its standard input.
    #[serde(skip)]
    pub input: Option<&'static str>,
}

const OTHER: &str = "other";
const EXACT: Undo = Undo::Rows { except: None };

pub const ALL: &[ActionInfo] = &[
    ActionInfo {
        id: "beads.note",
        tool: Tool::Beads,
        label: same("Add a note…"),
        help: Wording {
            manager: "Adds a paragraph to the notes of the issue. They are shown below the description.",
            developer: "Appends to the notes field of the issue.",
        },
        icon: "StickyNote",
        keywords: "notes append write",
        risk: Risk::Reversible,
        section: Section::Change,
        conditions: &[Condition::OneIssue],
        parameters: &[Parameter {
            name: "text",
            kind: ParameterKind::LongText,
            label: "Note",
        }],
        question: Question {
            one: "Add this note to {issue}?",
            many: "",
            confirm: "Add note",
        },
        done: ("Note added to {issue}.", ""),
        undo: EXACT,
        command: &[Arg::Text("note"), Arg::Issues, Arg::Text("--stdin")],
        input: Some("text"),
    },
    ActionInfo {
        id: "beads.relate",
        tool: Tool::Beads,
        label: same("Related to…"),
        help: Wording {
            manager: "Links two issues that belong together. Neither has to wait for the other.",
            developer: "Adds a relates-to link in both directions. It does not block.",
        },
        icon: "Link2",
        keywords: "relate link see also connect",
        risk: Risk::Reversible,
        section: Section::Connect,
        conditions: &[Condition::OneIssue],
        parameters: &[Parameter {
            name: OTHER,
            kind: ParameterKind::Issue,
            label: "Related issue",
        }],
        question: Question {
            one: "Link {issue} and {other}?",
            many: "",
            confirm: "Link",
        },
        done: ("{issue} and {other} are related.", ""),
        undo: EXACT,
        command: &[
            Arg::Text("dep"),
            Arg::Text("relate"),
            Arg::Issues,
            Arg::Value(OTHER),
        ],
        input: None,
    },
    ActionInfo {
        id: "beads.duplicate",
        tool: Tool::Beads,
        label: same("Duplicate of…"),
        help: Wording {
            manager: "Closes this issue and links it to the one that describes the same work.",
            developer: "Closes this issue with a duplicates link to the other one.",
        },
        icon: "Copy",
        keywords: "duplicate same double close",
        risk: Risk::Reversible,
        section: Section::Connect,
        conditions: &[Condition::OneIssue, Condition::NotClosed],
        parameters: &[Parameter {
            name: OTHER,
            kind: ParameterKind::Issue,
            label: "Issue to keep",
        }],
        question: Question {
            one: "Close {issue} as a duplicate of {other}?",
            many: "",
            confirm: "Close as duplicate",
        },
        done: ("{issue} closed as a duplicate of {other}.", ""),
        undo: EXACT,
        command: &[
            Arg::Text("duplicate"),
            Arg::Issues,
            Arg::Text("--of"),
            Arg::Value(OTHER),
        ],
        input: None,
    },
    ActionInfo {
        id: "beads.supersede",
        tool: Tool::Beads,
        label: same("Replaced by…"),
        help: Wording {
            manager: "Closes this issue and links it to the one that takes its place.",
            developer: "Closes this issue with a supersedes link to its replacement.",
        },
        icon: "Replace",
        keywords: "supersede replace replaced obsolete close",
        risk: Risk::Reversible,
        section: Section::Connect,
        conditions: &[Condition::OneIssue, Condition::NotClosed],
        parameters: &[Parameter {
            name: OTHER,
            kind: ParameterKind::Issue,
            label: "Replacement",
        }],
        question: Question {
            one: "Close {issue}, replaced by {other}?",
            many: "",
            confirm: "Close as replaced",
        },
        done: ("{issue} closed. {other} replaces it.", ""),
        undo: EXACT,
        command: &[
            Arg::Text("supersede"),
            Arg::Issues,
            Arg::Text("--with"),
            Arg::Value(OTHER),
        ],
        input: None,
    },
    ActionInfo {
        id: "beads.delete",
        tool: Tool::Beads,
        label: same("Delete"),
        help: Wording {
            manager: "Deletes the issue with its comments and removes its links to other issues.",
            developer: "Deletes the issue and its links. In the texts of linked issues, its ID becomes [deleted:ID].",
        },
        icon: "Trash2",
        keywords: "remove erase",
        risk: Risk::Reversible,
        section: Section::Remove,
        conditions: &[],
        parameters: &[],
        question: Question {
            one: "Delete {issue}?",
            many: "Delete {count} issues?",
            confirm: "Delete",
        },
        done: ("{issue} deleted.", "{count} issues deleted."),
        undo: Undo::Rows {
            except: Some("Entries of the audit log do not come back."),
        },
        command: &[Arg::Text("delete"), Arg::Issues, Arg::Text("--force")],
        input: None,
    },
    ActionInfo {
        id: "beads.rename_label",
        tool: Tool::Beads,
        label: same("Rename label…"),
        help: Wording {
            manager: "Renames a label on every issue that has it.",
            developer: "Renames a label across all issues in the project with bd label rename.",
        },
        icon: "Tag",
        keywords: "label rename merge tag",
        risk: Risk::Reversible,
        section: Section::Change,
        conditions: &[Condition::ProjectWide],
        parameters: &[
            Parameter {
                name: "old_label",
                kind: ParameterKind::Text,
                label: "Current label",
            },
            Parameter {
                name: "new_label",
                kind: ParameterKind::Text,
                label: "New label",
            },
        ],
        question: Question {
            one: "Rename label {old_label} to {new_label}?",
            many: "",
            confirm: "Rename label",
        },
        done: ("Renamed label {old_label} to {new_label}.", ""),
        undo: EXACT,
        command: &[
            Arg::Text("label"),
            Arg::Text("rename"),
            Arg::Value("old_label"),
            Arg::Value("new_label"),
        ],
        input: None,
    },
    ActionInfo {
        id: "beads.resolve_gate",
        tool: Tool::Beads,
        label: same("Resolve gate…"),
        help: Wording {
            manager: "Closes a waiting gate so blocked work can continue.",
            developer: "Runs bd gate resolve to close the gate and unblock waiters.",
        },
        icon: "CheckCircle2",
        keywords: "gate resolve unblock close",
        risk: Risk::Consequences,
        section: Section::Change,
        conditions: &[Condition::OneIssue, Condition::OpenGate],
        parameters: &[Parameter {
            name: "reason",
            kind: ParameterKind::Text,
            label: "Reason",
        }],
        question: Question {
            one: "Resolve gate {issue}?",
            many: "",
            confirm: "Resolve gate",
        },
        done: ("Gate {issue} resolved.", ""),
        undo: Undo::Rows {
            except: Some("Work that started after the gate opened continues."),
        },
        command: &[
            Arg::Text("gate"),
            Arg::Text("resolve"),
            Arg::Issues,
            Arg::Text("--reason"),
            Arg::Value("reason"),
        ],
        input: None,
    },
    ActionInfo {
        id: "beads.prune_ephemeral",
        tool: Tool::Beads,
        label: same("Prune ephemeral steps…"),
        help: Wording {
            manager: "Removes closed temporary workflow steps from the project database.",
            developer: "Runs bd prune --force after showing a dry-run preview.",
        },
        icon: "Trash2",
        keywords: "prune ephemeral wisp cleanup workflow steps",
        risk: Risk::Consequences,
        section: Section::Remove,
        conditions: &[Condition::ProjectWide],
        parameters: &[],
        question: Question {
            one: "Prune closed ephemeral steps?",
            many: "",
            confirm: "Prune steps",
        },
        done: ("Pruned closed ephemeral steps.", ""),
        undo: Undo::Rows {
            except: Some("Entries of the audit log do not come back."),
        },
        command: &[Arg::Text("prune"), Arg::Text("--force")],
        input: None,
    },
    ActionInfo {
        id: "gitnexus.reindex",
        tool: Tool::Gitnexus,
        label: same("Re-index code map"),
        help: Wording {
            manager: "Refreshes the GitNexus code map for this project. Tracked project files are unchanged.",
            developer: "Runs gitnexus analyze --index-only without modifying tracked project files.",
        },
        icon: "RefreshCw",
        keywords: "gitnexus index analyze reindex code map flows",
        risk: Risk::Reads,
        section: Section::Change,
        conditions: &[Condition::ProjectWide],
        parameters: &[],
        question: Question {
            one: "Re-index this project with GitNexus?",
            many: "",
            confirm: "Re-index",
        },
        done: ("GitNexus index updated.", ""),
        undo: Undo::None {
            reason: "Only the local GitNexus index is refreshed; tracked project files are unchanged.",
        },
        command: &[Arg::Text("analyze"), Arg::Text("--index-only")],
        input: None,
    },
    ActionInfo {
        id: "ruflo.delete_memory",
        tool: Tool::Ruflo,
        label: same("Delete memory note…"),
        help: Wording {
            manager: "Deletes a saved memory note from Ruflo for this project.",
            developer: "Runs ruflo memory delete for the given key and namespace.",
        },
        icon: "Trash2",
        keywords: "ruflo memory note delete remove forget",
        risk: Risk::Consequences,
        section: Section::Remove,
        conditions: &[Condition::ProjectWide],
        parameters: &[
            Parameter {
                name: "key",
                kind: ParameterKind::Text,
                label: "Key",
            },
            Parameter {
                name: "namespace",
                kind: ParameterKind::Text,
                label: "Namespace",
            },
        ],
        question: Question {
            one: "Delete memory note {key}?",
            many: "",
            confirm: "Delete note",
        },
        done: ("Deleted memory note {key}.", ""),
        undo: Undo::None {
            reason: "Deleted Ruflo memory notes are not automatically restored here.",
        },
        command: &[
            Arg::Text("memory"),
            Arg::Text("delete"),
            Arg::Text("--key"),
            Arg::Value("key"),
            Arg::Text("--namespace"),
            Arg::Value("namespace"),
        ],
        input: None,
    },
];

pub fn find(id: &str) -> Result<&'static ActionInfo, String> {
    ALL.iter()
        .find(|action| action.id == id)
        .ok_or_else(|| format!("There is no action '{id}'"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_entry_is_complete() {
        let mut ids = std::collections::HashSet::new();
        for action in ALL {
            assert!(ids.insert(action.id), "{} is there twice", action.id);
            let single_form = action.conditions.contains(&Condition::OneIssue)
                || action.conditions.contains(&Condition::ProjectWide);
            assert_eq!(
                action.question.many.is_empty(),
                single_form,
                "{}",
                action.id
            );
            assert_eq!(action.done.1.is_empty(), single_form, "{}", action.id);
            let project_wide = action.conditions.contains(&Condition::ProjectWide);
            assert_eq!(
                action.command.contains(&Arg::Issues),
                !project_wide,
                "{}",
                action.id
            );
            // Every value is used once: in the command or as its input.
            for parameter in action.parameters {
                let used = action.command.contains(&Arg::Value(parameter.name));
                assert_ne!(used, action.input == Some(parameter.name), "{}", action.id);
            }
            for arg in action.command {
                if let Arg::Value(name) = arg {
                    assert!(action.parameters.iter().any(|known| known.name == *name));
                }
            }
        }
    }
}
