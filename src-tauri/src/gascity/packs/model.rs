//! What the page about packs shows.
use crate::gascity::model::SectionInfo;
use crate::gascity::settings::model::CityEdit;
use serde::{Deserialize, Serialize};
use specta::Type;

/// The packs of the public registry and of the registries that were added on this computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackCatalogue {
    pub packs: Vec<CataloguePack>,
    /// When the public registry was read. `None` when it never was.
    pub read_at: Option<String>,
    /// Why its packs are an older copy, or missing.
    pub problem: Option<String>,
    /// The registries in the settings of Gas City.
    pub registries: Vec<PackRegistry>,
    /// Why these settings could not be read.
    pub registries_problem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackRegistry {
    pub name: String,
    /// `None` when the address contains a password or token.
    pub source: Option<String>,
    /// The preset of Gas City. Its packs are part of the public registry, so they are not repeated.
    pub preset: bool,
    pub count: u32,
    pub read_at: Option<String>,
    /// Why its packs are an older copy, or missing.
    pub problem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CataloguePack {
    /// The name, with `<registry>:` before it when it is not from the public registry.
    pub id: String,
    /// The registry on this computer that lists it. `None` for the public one.
    pub registry: Option<String>,
    /// Unique in the registry, such as `slack-full` or `someone/their-pack`.
    pub name: String,
    /// The name that `gc import add` gets. Agents and commands of the pack start with it.
    pub import_name: String,
    pub description: String,
    pub source: String,
    pub publisher: Option<String>,
    /// Maintained by the makers of Gas City.
    pub maintained: bool,
    pub featured: bool,
    /// Newest first. Withdrawn versions are left out.
    pub releases: Vec<PackRelease>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackRelease {
    pub version: String,
    pub commit: String,
    pub hash: Option<String>,
    pub description: Option<String>,
}

/// One pack at one commit.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct PackRef {
    pub source: String,
    pub commit: String,
    /// The SHA-256 in the registry, to compare the files with.
    pub hash: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PackProblem {
    /// `git` is not installed.
    NoGit,
    /// No connection, or the server did not answer.
    Unreachable,
    /// The repository or the commit does not exist any more.
    Gone,
    /// Not in a public repository, or its files make no sense.
    Unreadable,
}

/// What is in a pack, or why that is not known.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackLookup {
    pub source: String,
    pub commit: String,
    pub contents: Option<PackContents>,
    pub problem: Option<PackProblem>,
    /// The words of `git`, for the technical details.
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackContents {
    pub name: Option<String>,
    pub requires_gc: Option<String>,
    /// Whether the files are the ones in the registry. `None` without a hash to compare.
    pub hash_matches: Option<bool>,
    /// SHA-256 of the folder, computed the way Gas City does.
    pub hash: String,
    pub agents: Vec<PackAgent>,
    pub orders: Vec<PackOrder>,
    pub formulas: Vec<PackFormula>,
    pub commands: Vec<PackPart>,
    pub skills: Vec<PackPart>,
    pub services: Vec<PackPart>,
    /// Checks that `gc doctor` runs.
    pub checks: Vec<PackPart>,
    /// Other packs that this one brings in.
    pub imports: Vec<PackImport>,
    /// Everything of the pack that can run on the computer.
    pub runs: Vec<PackRun>,
    pub readme: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackPart {
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackAgent {
    pub name: String,
    pub description: Option<String>,
    /// `city` or `rig`: one for the city, or one for each rig.
    pub scope: Option<String>,
    pub provider: Option<String>,
    /// The city starts it and keeps it running.
    pub always_on: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackOrder {
    pub name: String,
    pub description: Option<String>,
    pub trigger: Option<String>,
    pub when: Option<String>,
    pub formula: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackFormula {
    pub name: String,
    pub description: Option<String>,
    /// A building block of other formulas. It cannot be started.
    pub internal: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackImport {
    pub name: String,
    pub source: String,
    /// Known when the pack names it, or when it is in the same repository.
    pub commit: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum RunMoment {
    /// Some seconds after the pack was added to a running city, and at every start of the city.
    AtOnce,
    /// An agent that the city keeps running. It uses the AI account.
    AlwaysOn,
    /// When its order is due.
    Schedule,
    /// Again and again while the city runs.
    Repeatedly,
    /// When an agent starts or ends, or by the coding tool while it works.
    WithAgent,
    /// Only when a person or an agent asks for it.
    OnRequest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum RunKind {
    Service,
    Agent,
    Order,
    AllAgents,
    Runtime,
    Provider,
    McpServer,
    Hook,
    Command,
    Check,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackRun {
    pub moment: RunMoment,
    pub kind: RunKind,
    pub name: String,
    /// The exact command, or the setting it comes from.
    pub command: String,
    pub file: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", content = "rig", rename_all = "snake_case")]
pub enum PackScope {
    City,
    /// One project of the city.
    Rig(String),
    /// Given to every rig that is added from now on.
    NewRigs,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CityPack {
    /// The name in the city, which is not always the one in the registry.
    pub name: String,
    pub scope: PackScope,
    pub source: String,
    /// The versions that an update may choose from, such as `^0.1`.
    pub constraint: Option<String>,
    /// `None` when Gas City did not write down which version it uses.
    pub version: Option<String>,
    pub commit: Option<String>,
    /// A folder on the computer of the city, which has no versions.
    pub local: bool,
    /// Every city has it, and cannot work without it.
    pub built_in: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityPacks {
    pub info: SectionInfo,
    pub packs: Vec<CityPack>,
    /// What is wrong with the packs, in the words of `gc import check`.
    pub issues: Vec<PackIssue>,
    /// Whether `gc import check` answered.
    pub checked: bool,
    /// `None` also when the files were changed since.
    pub undo: Option<PackUndo>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackIssue {
    /// Such as `missing-cache`.
    pub code: String,
    /// Name and scope of the pack in `CityPack`. `None` when it is about all.
    pub pack: Option<String>,
    pub scope: Option<PackScope>,
    pub text: String,
}

/// What to change about the packs of a city.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PackChange {
    Add(PackWanted),
    Update(PackWanted),
    Remove {
        name: String,
        scope: PackScope,
    },
    /// Downloads missing or changed files again.
    Repair,
    /// Values and patches in `city.toml` and `pack.toml`.
    Settings {
        /// Such as `Runtime`, to name the change afterwards.
        title: String,
        edits: Vec<CityEdit>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackWanted {
    /// The name in the city.
    pub name: String,
    pub source: String,
    pub scope: PackScope,
    /// For `--version`: a version, a range or `sha:` and a commit. `None` takes the newest one.
    pub version: Option<String>,
    /// The commit that the page showed. With another one, the change is refused.
    pub commit: Option<String>,
}

/// What a change does, tried in a copy of the configuration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackPreview {
    /// Names this preview when the change is made.
    pub id: String,
    /// The arguments of each `gc` command, without `--city`.
    pub commands: Vec<Vec<String>>,
    pub files: Vec<PackFileChange>,
    pub packs: Vec<PackMove>,
    /// The packs of the change, read from the files that Gas City downloaded for it. The pack that
    /// was asked for comes first. The commit is empty for a folder without versions.
    pub contents: Vec<PackLookup>,
    /// Why the change cannot be made.
    pub refused: Option<PackRefusal>,
    /// Why the city does not work even without the change.
    pub broken: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackFileChange {
    pub name: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// One source in `packs.lock` that comes, goes or changes its version.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackMove {
    pub source: String,
    pub from: Option<String>,
    pub from_commit: Option<String>,
    pub to: Option<String>,
    pub to_commit: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackRefusal {
    pub reason: PackRefusalReason,
    /// The words of `gc`.
    pub detail: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PackRefusalReason {
    /// `gc` did not make the change.
    Refused,
    /// The server of the pack wants a user name, a token or a key.
    NeedsAccess,
    /// This version of Gas City does not have the setting, and would ignore it.
    UnknownSetting,
    /// `gc` made it, but the city could not start with it.
    Invalid,
    /// `gc` took another version than the one on the page.
    OtherVersion,
    /// The configuration does not work in a copy, so nothing can be said about the change.
    NotTried,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackOutcome {
    /// Why the change was taken back. The files are then the same as before.
    pub undone: Option<String>,
    /// Why the city does not work, although the change was made.
    pub broken: Option<String>,
}

/// The last change of a city, which can be taken back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackUndo {
    pub change: PackChange,
    pub at: String,
    /// BeadSpec+ was ended during the change.
    pub interrupted: bool,
}

/// How Gas City gets into a repository that is not public.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PackAccessKind {
    /// A file with a token that BeadSpec+ wrote.
    Token,
    TokenFile,
    Variable,
    Program,
    SshKey,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PackAccess {
    /// A server, or a server and the start of a path. `None` applies to every address.
    pub address: Option<String>,
    pub username: Option<String>,
    pub kind: PackAccessKind,
    /// The file, the name of the variable or the name of the program. Never a secret.
    pub value: String,
    /// For all cities on this computer, not only for this one.
    pub everywhere: bool,
    /// It comes from an environment variable that Gas City reads without an entry.
    pub from_environment: bool,
}
