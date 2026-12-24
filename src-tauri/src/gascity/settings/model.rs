//! What the page about the settings of a city shows, and what it can change.
use crate::gascity::model::SectionInfo;
use crate::gascity::packs::model::PackUndo;
use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum SettingKind {
    Text,
    /// Such as `90s` or `1h30m`.
    Duration,
    Number,
    Switch,
    /// One of `choices`.
    Choice,
    /// One of `choices`, or `exec:` and the path of a script.
    Program,
    /// One entry per line.
    List,
    /// `name=value` per line.
    Map,
    /// Names of environment variables. Their values can be secrets, so they are never sent.
    Names,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SettingChoice {
    /// Empty for what Gas City does without the setting.
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CitySetting {
    /// Such as `events.rotation.enabled`. In a patch, it starts at the patch.
    pub key: String,
    pub label: String,
    pub help: String,
    pub kind: SettingKind,
    pub choices: Vec<SettingChoice>,
    /// What Gas City uses without the setting.
    pub preset: Option<String>,
    pub value: Option<String>,
    /// The file with the value.
    pub file: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SettingGroup {
    /// `runtime`, `events` or `beads`.
    pub id: String,
    pub settings: Vec<CitySetting>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SettingsCheck {
    /// Gas City can start with these settings.
    pub ok: bool,
    pub problems: Vec<String>,
    pub warnings: Vec<String>,
}

/// Where the state of the city itself is kept: sessions, mail, orders and nudges.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CityStorage {
    /// The class, and the store it is assigned to. Empty when everything is with the beads.
    pub classes: Vec<StorageClass>,
    pub stores: Vec<StorageStore>,
    pub file: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct StorageClass {
    pub name: String,
    pub store: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct StorageStore {
    pub name: String,
    pub provider: String,
    pub path: Option<String>,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type,
)]
#[serde(rename_all = "snake_case")]
pub enum PatchKind {
    Agent,
    Rig,
    Provider,
    NamedSession,
    GithubMonitor,
}

/// Which `[[patches]]` entry of which file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PatchPlace {
    /// `city.toml` or `pack.toml`.
    pub file: String,
    pub kind: PatchKind,
    /// The position in its list. `None` for a new one.
    pub at: Option<u32>,
    pub name: String,
    pub rig: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CityPatch {
    pub place: PatchPlace,
    pub settings: Vec<CitySetting>,
    /// Keys that BeadSpec+ keeps and cannot edit.
    pub others: Vec<String>,
}

/// What a new patch can be about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PatchOffer {
    pub kind: PatchKind,
    pub targets: Vec<PatchTarget>,
    pub settings: Vec<CitySetting>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PatchTarget {
    pub name: String,
    pub rig: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum OriginKind {
    City,
    Agent,
    Rig,
    Provider,
}

/// Where the values of one part of the city come from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SettingOrigin {
    pub kind: OriginKind,
    pub name: String,
    /// The file, or the pack with the name it has in the city.
    pub from: String,
    pub values: Vec<OriginValue>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct OriginValue {
    pub key: String,
    /// `None` for an environment variable, which can be a secret.
    pub value: Option<String>,
    pub from: String,
    /// A patch changed it.
    pub patched: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CitySettings {
    pub info: SectionInfo,
    pub check: SettingsCheck,
    pub groups: Vec<SettingGroup>,
    pub storage: CityStorage,
    pub patches: Vec<CityPatch>,
    pub offers: Vec<PatchOffer>,
    pub origins: Vec<SettingOrigin>,
    /// The files that were read, in the order in which Gas City puts them together.
    pub files: Vec<String>,
    /// The last change of the settings or packs, if it can be taken back.
    pub undo: Option<PackUndo>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SettingValue {
    pub key: String,
    /// `None` takes the setting out of the file.
    pub value: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CityEdit {
    /// In `city.toml`.
    Values {
        values: Vec<SettingValue>,
    },
    /// `Some` puts the state of the city into a SQLite store of its own in this folder. `None`
    /// leaves it with the beads.
    Storage {
        path: Option<String>,
    },
    Patch {
        place: PatchPlace,
        values: Vec<SettingValue>,
    },
    RemovePatch {
        place: PatchPlace,
    },
}
