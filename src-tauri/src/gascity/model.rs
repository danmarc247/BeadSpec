//! UI-ready shapes returned by the Gas City commands.
use crate::progress::ItemRef;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

/// What we know about a city without starting anything.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CityState {
    /// The supervisor's API lists the city as running.
    Running,
    /// The supervisor knows the city and is still bringing it up.
    Starting,
    /// The supervisor is up, but this city is not running in it.
    Stopped,
    SupervisorOff,
    /// `gc` reports a supervisor process, but its API does not answer.
    ApiUnreachable,
    /// A city on an SSH host. The API is not reachable from here.
    Remote,
    /// The city folder, or its `city.toml`, no longer exists.
    Missing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CitySource {
    /// Live data from the supervisor's HTTP API.
    Api,
    /// Output of `gc` commands.
    Cli,
    /// Configuration and log files only.
    Files,
}

/// Where an answer came from and how complete it is.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SectionInfo {
    pub city_name: String,
    pub city_path: String,
    pub state: CityState,
    pub source: CitySource,
    /// Something could not be read. Missing values are unknown, not zero.
    pub partial: bool,
    pub problems: Vec<String>,
    /// More data exists, but reading it would start database servers.
    pub needs_details: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct GcInstall {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// Why a `gc` on PATH was not accepted, such as Graphviz's tool of the same name.
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ProjectRole {
    City,
    /// A folder inside a city that is not one of its rigs.
    InsideCity,
    Rig,
    None,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct CityMatch {
    pub city_name: String,
    pub city_path: String,
    pub rig_name: Option<String>,
    /// Listed in the machine's city registry. `gc stop` removes a city from it.
    pub registered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct GasCityContext {
    pub project_path: String,
    pub remote: bool,
    pub role: ProjectRole,
    /// More than one entry means the project belongs to several cities.
    pub matches: Vec<CityMatch>,
    pub problems: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SupervisorInfo {
    /// `None` when neither the API nor `gc` could tell.
    pub running: Option<bool>,
    pub version: Option<String>,
    pub dashboard_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityRig {
    pub name: String,
    /// `None` when the city names the rig but has no folder for it on this machine.
    pub path: Option<String>,
    pub exists: bool,
    pub has_beads: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CitySummary {
    pub name: String,
    pub path: String,
    pub registered: bool,
    pub state: CityState,
    pub rigs: Vec<CityRig>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct GasCityList {
    pub gc: GcInstall,
    pub supervisor: SupervisorInfo,
    pub cities: Vec<CitySummary>,
    pub truncated: bool,
    pub problems: Vec<String>,
}

/// An issue and the project it can be opened in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct BeadLink {
    pub id: String,
    pub title: Option<String>,
    pub status: Option<String>,
    pub issue_type: Option<String>,
    pub project_path: Option<String>,
    pub rig: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AgentCounts {
    pub running: u32,
    pub total: u32,
    pub suspended: Option<u32>,
    pub quarantined: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WorkCounts {
    pub ready: u32,
    pub in_progress: u32,
    pub open: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WorkingItem {
    pub bead: BeadLink,
    pub assignee: String,
    pub agent_name: Option<String>,
    /// Whether the assignee is a session that runs now. `None` when the sessions
    /// could not be read.
    pub live: Option<bool>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum AttentionKind {
    Mail,
    Question,
    Claim,
    Order,
    Run,
    Agent,
    Rig,
    Health,
    /// Has a `worker` that says more.
    Worker,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum WorkerProblem {
    /// Runs, and does not claim the task it was given.
    Idle,
    /// Stops without claiming it, and the next session does the same.
    Replaced,
    /// Claimed the task, and stops again and again before it is done.
    Unfinished,
}

/// What the data says about the cause. Without any, causes are only possibilities.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum WorkerEvidence {
    /// gc could not read the task when the worker stopped.
    TaskUnreadable,
    /// The worker wrote that it cannot write to `.git`.
    GitReadOnly,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct StuckWorker {
    pub problem: WorkerProblem,
    pub agent: String,
    /// How often it stopped in the last 15 minutes. Zero for an idle one.
    pub stops: u32,
    /// Other tasks that were given to the same idle agent.
    pub waiting: u32,
    pub provider: Option<String>,
    /// `None` when no session says which tool it runs.
    pub is_codex: Option<bool>,
    pub model: Option<String>,
    /// Only known for Codex, from how gc starts it.
    pub sandboxed: Option<bool>,
    pub evidence: Vec<WorkerEvidence>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AttentionItem {
    pub kind: AttentionKind,
    pub title: String,
    pub detail: Option<String>,
    pub bead: Option<BeadLink>,
    pub at: Option<String>,
    /// Session, mail, order or rig that commands for this item refer to.
    pub target: Option<String>,
    pub worker: Option<StuckWorker>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityOverview {
    pub info: SectionInfo,
    pub version: Option<String>,
    pub uptime_seconds: Option<u32>,
    pub suspended: bool,
    pub agents: Option<AgentCounts>,
    pub work: Option<WorkCounts>,
    pub unread_mail: Option<u32>,
    pub rig_count: u32,
    pub working: Vec<WorkingItem>,
    pub working_total: u32,
    pub needs_you: Vec<AttentionItem>,
    pub needs_you_total: u32,
    pub stuck: Vec<AttentionItem>,
    pub stuck_total: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentState {
    Working,
    Idle,
    Stopped,
    Suspended,
    Quarantined,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AgentRow {
    pub name: String,
    pub rig: Option<String>,
    pub pool: Option<String>,
    pub scale: Option<String>,
    pub provider: Option<String>,
    pub description: Option<String>,
    pub state: AgentState,
    /// Supplied by Gas City itself, not one of the user's agents.
    pub housekeeping: bool,
    pub session: Option<SessionRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionRow {
    pub id: String,
    pub session_name: Option<String>,
    pub title: Option<String>,
    pub alias: Option<String>,
    pub agent: Option<String>,
    pub rig: Option<String>,
    pub provider: Option<String>,
    pub state: String,
    pub live: bool,
    pub attached: bool,
    pub last_active: Option<String>,
    pub active_bead: Option<BeadLink>,
    /// Kind of question the session waits on, such as `tool-approval`.
    pub waiting_for: Option<String>,
    pub bead: BeadLink,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityAgents {
    pub info: SectionInfo,
    pub agents: Vec<AgentRow>,
    /// Sessions that do not belong to a listed agent.
    pub other_sessions: Vec<SessionRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RigRow {
    pub name: String,
    pub path: Option<String>,
    pub prefix: Option<String>,
    pub default_branch: Option<String>,
    /// The city's own entry (HQ), not a project.
    pub hq: bool,
    pub suspended: Option<bool>,
    pub exists: bool,
    pub has_beads: bool,
    pub agents_running: Option<u32>,
    pub agents_total: Option<u32>,
    pub also_in: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityRigs {
    pub info: SectionInfo,
    pub rigs: Vec<RigRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConvoyRow {
    pub bead: BeadLink,
    pub closed: Option<u32>,
    pub total: u32,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityConvoys {
    pub info: SectionInfo,
    pub convoys: Vec<ConvoyRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConvoyMember {
    pub bead: BeadLink,
    pub assignee: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConvoyDetail {
    pub info: SectionInfo,
    pub bead: BeadLink,
    pub closed: Option<u32>,
    pub total: Option<u32>,
    pub owner: Option<String>,
    /// The branch that the work of its issues goes to.
    pub target: Option<String>,
    /// `direct`, `mr` or `local`.
    pub merge: Option<String>,
    /// Who gets mail when it is done.
    pub notify: Option<String>,
    /// It stays open until a person finishes it.
    pub owned: bool,
    pub members: Vec<ConvoyMember>,
    pub truncated: bool,
}

/// An open issue of a convoy that was given to no agent.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct StrandedRow {
    pub issue: BeadLink,
    pub convoy: BeadLink,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityStranded {
    pub info: SectionInfo,
    pub issues: Vec<StrandedRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct OrderRow {
    pub name: String,
    pub description: Option<String>,
    pub rig: Option<String>,
    /// `formula` or `exec`.
    pub kind: Option<String>,
    pub formula: Option<String>,
    pub trigger: Option<String>,
    /// Interval, cron schedule, event name or check command, by trigger.
    pub when: Option<String>,
    pub enabled: bool,
    /// Comes from an imported pack instead of the city's own `orders/` folder.
    pub from_pack: bool,
    pub due: Option<bool>,
    pub reason: Option<String>,
    pub last_run: Option<String>,
    pub last_outcome: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityOrders {
    pub info: SectionInfo,
    pub orders: Vec<OrderRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MailRow {
    pub bead: BeadLink,
    pub from: String,
    pub to: String,
    pub subject: String,
    pub body: String,
    pub created_at: Option<String>,
    pub read: bool,
    pub for_you: bool,
    /// Where the message is kept. Needed to answer it.
    pub rig: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityMail {
    pub info: SectionInfo,
    pub messages: Vec<MailRow>,
    /// Only your own mail could be read, not mail between agents.
    pub only_yours: bool,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityEventRow {
    pub key: String,
    /// Set where events of several cities are read together.
    pub city: Option<String>,
    pub at: Option<String>,
    pub kind: String,
    pub actor: Option<String>,
    pub subject: Option<String>,
    pub detail: Option<String>,
    pub failure: bool,
    pub bead: Option<BeadLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityActivity {
    pub info: SectionInfo,
    pub events: Vec<CityEventRow>,
    /// Routine events left out of `events`.
    pub hidden: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct UsageWindow {
    pub model_calls: u32,
    pub input_tokens: f64,
    pub output_tokens: f64,
    pub cache_tokens: f64,
    pub compute_seconds: f64,
    pub cost_usd: f64,
    /// Calls with no known price. The cost leaves them out.
    pub unpriced: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityUsage {
    pub info: SectionInfo,
    pub available: bool,
    pub today: Option<UsageWindow>,
    pub last_24h: Option<UsageWindow>,
}

/// What one run has used so far.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RunCost {
    pub run_id: String,
    pub usage: UsageWindow,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityRunCosts {
    pub info: SectionInfo,
    pub runs: Vec<RunCost>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RunRow {
    pub bead: BeadLink,
    pub formula: Option<String>,
    pub status: String,
    pub target: Option<String>,
    pub started_at: Option<String>,
    pub updated_at: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityRuns {
    pub info: SectionInfo,
    pub available: bool,
    pub runs: Vec<RunRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct CityMessage {
    pub id: String,
    pub rig: Option<String>,
    pub from: String,
    pub subject: String,
    pub body: String,
    pub at: Option<String>,
}

/// A step of a run that gc will not try again, or a whole run that failed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct FailedStep {
    pub id: String,
    pub title: String,
    pub run_id: String,
    /// Missing when the run itself failed.
    pub run_title: Option<String>,
    pub rig: Option<String>,
    pub reason: Option<String>,
    pub at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityNeeds {
    pub info: SectionInfo,
    /// Sessions with a question that gc can see. Others may wait without gc knowing.
    pub questions: Vec<SessionRow>,
    pub mail: Vec<CityMessage>,
    pub failed: Vec<FailedStep>,
    pub stuck: Vec<AttentionItem>,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct SessionQuestion {
    pub request_id: String,
    pub kind: String,
    pub prompt: String,
    pub tool: Option<String>,
    pub command: Option<String>,
    pub description: Option<String>,
    /// `false` when gc knows only a part of the request, so nobody should allow it from here.
    pub is_complete: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum SessionAnswer {
    /// gc took it. Whether the agent acted on it shows only later.
    Sent,
    /// The question is gone, or another one took its place. Nothing was sent.
    NotWaiting,
}

/// Whether an agent of a city can take an issue that is handed over now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum DispatchState {
    Ready,
    /// Can be sent, and starts once the issues before it are done.
    Waits,
    /// Not sent, because no agent would take it.
    LeftOut,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum LeftOutReason {
    Missing,
    Closed,
    /// Holds other issues, which are listed in its place.
    Group,
    /// A person or an agent has it already.
    Taken,
    /// Waits for the answer of a person.
    Question,
    Blocked,
    PutOff,
    /// Carries a label that keeps Gas City away from it.
    Held,
    /// A record that Beads or Gas City keeps for itself.
    System,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct DispatchIssue {
    pub id: String,
    pub title: String,
    pub status: String,
    pub issue_type: String,
    pub priority: i32,
    pub assignee: Option<String>,
    pub state: DispatchState,
    pub reason: Option<LeftOutReason>,
    pub waits_for: Vec<ItemRef>,
    /// The agent it was handed to before.
    pub sent_to: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct DispatchPlan {
    /// What starts now, then what waits, then what is left out.
    pub issues: Vec<DispatchIssue>,
    /// How many issues did not fit in the list.
    pub more: u32,
}

/// An agent or a pool of agents that can take issues of one project.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct DispatchTarget {
    /// The full name that gc routes to.
    pub name: String,
    /// How many can run at the same time. `None` when gc does not say.
    pub max: Option<u32>,
    pub running: u32,
    pub busy: u32,
    pub suspended: bool,
    pub provider: Option<String>,
    /// Start settings of the provider. An agent can have its own, which gc does not list.
    pub permission_mode: Option<String>,
    pub effort: Option<String>,
    /// The agent works without asking for permission.
    pub unrestricted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DispatchTargets {
    pub info: SectionInfo,
    /// `None` when the project is the city itself.
    pub rig: Option<String>,
    pub city_suspended: bool,
    pub rig_suspended: bool,
    pub targets: Vec<DispatchTarget>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum SendOutcome {
    /// gc took it. An agent starts on it later.
    Sent,
    /// The issue has changed since the preview, and nothing was sent.
    LeftOut,
    Refused,
    /// No answer came back, so it may have arrived.
    Unsure,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct SendResult {
    pub outcome: SendOutcome,
    pub reason: Option<LeftOutReason>,
    pub message: Option<String>,
}

/// One entry of the conversation between an agent and whoever writes to it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct SessionTurn {
    /// `user` is everything that was sent to the agent, also by Gas City itself.
    pub role: String,
    pub text: String,
    pub at: Option<String>,
}

/// A session as it is right now. Reading it does not disturb the agent.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionLook {
    pub session: SessionRow,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub permission_mode: Option<String>,
    /// `None` when gc cannot tell.
    pub is_busy: Option<bool>,
    /// The last lines of its terminal, while it runs.
    pub screen: Option<String>,
    pub turns: Vec<SessionTurn>,
    /// There are earlier turns. More pages show them.
    pub truncated: bool,
    pub problems: Vec<String>,
}

/// A change that takes effect at once. Names are the full names of gc.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CityChange {
    /// A paused agent, rig or city finishes what it does and starts nothing new.
    PauseCity,
    ResumeCity,
    PauseRig {
        name: String,
    },
    ResumeRig {
        name: String,
    },
    PauseAgent {
        name: String,
    },
    ResumeAgent {
        name: String,
    },
    /// Ends the process and keeps the conversation.
    SleepSession {
        id: String,
    },
    WakeSession {
        id: String,
    },
    /// Ends the process. Gas City starts it again, with the same conversation if its
    /// provider can continue one.
    RestartSession {
        id: String,
    },
    /// Ends what the agent does now. The session stays open and waits for a message.
    StopTurn {
        id: String,
    },
    /// Ends the conversation. It cannot be opened again.
    CloseSession {
        id: String,
    },
    /// It can run at once, when it missed a time of its schedule.
    EnableOrder {
        name: String,
    },
    DisableOrder {
        name: String,
    },
    /// Unfinished steps stay unfinished for good.
    CancelRun {
        id: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum WriteOutcome {
    /// gc took it. Whether the agent read it shows only in the conversation.
    Sent,
    /// The agent waits for an answer to a question first. Nothing was sent.
    HasQuestion,
    /// The conversation has ended. Nothing was sent.
    Closed,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct OrderArgument {
    pub name: String,
    pub description: Option<String>,
    pub required: bool,
}

/// What came of an order that was run by hand.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct OrderRun {
    /// What the script wrote.
    pub output: Option<String>,
    /// The run a formula started, and who it was given to.
    pub run: Option<BeadLink>,
    pub agent: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RunStep {
    pub bead: BeadLink,
    /// `pending`, `active`, `completed`, `failed`, `canceled` or `skipped`.
    pub status: String,
    pub assignee: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RunLook {
    pub run: RunRow,
    pub steps: Vec<RunStep>,
}

/// A loop repeats a formula until its check passes, its limit is reached or a person ends it.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct LoopRow {
    pub bead: BeadLink,
    /// `active`, `waiting_manual` or `terminated`.
    pub state: String,
    /// Rounds so far and the limit, such as `2/5`.
    pub iteration: Option<String>,
    /// Who decides after a round: `manual`, `condition` or `hybrid`.
    pub gate: Option<String>,
    pub formula: Option<String>,
    pub target: Option<String>,
    pub rig: Option<String>,
    /// Why it ended, in the word of gc. Missing when it runs or gc has not reported it yet.
    pub reason: Option<String>,
    pub updated_at: Option<String>,
    pub retry_of: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityLoops {
    pub info: SectionInfo,
    pub loops: Vec<LoopRow>,
    pub total: u32,
    pub truncated: bool,
}

/// A session that sleeps until issues are closed.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WaitRow {
    pub id: String,
    pub session: Option<String>,
    pub session_id: Option<String>,
    /// `pending` or `ready`, else a word for an ended wait.
    pub state: String,
    pub issues: Vec<BeadLink>,
    /// One closed issue is enough.
    pub any: bool,
    pub note: Option<String>,
    pub created_at: Option<String>,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CityWaits {
    pub info: SectionInfo,
    pub waits: Vec<WaitRow>,
    pub total: u32,
    pub truncated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CityReport {
    Health,
    Readiness,
    Services,
    Maintenance,
    History,
    Thread,
    Skills,
    Mcp,
    Trace,
    Reliability,
    Doctor,
    Github,
    Metrics,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CityOperation {
    Maintain,
    RestartService,
    RepairMonitor,
    DeriveProvider,
    RenameProvider,
    RemoveProvider,
    ChangeProvider,
    DeleteAgent,
    ChangeBranch,
    ChangePrefix,
    MoveRig,
    RemoveRig,
    ArchiveMail,
    DeleteMail,
    CloseConvoy,
    AddItem,
    RemoveItem,
    RenameSession,
    PermissionMode,
    Pin,
    Unpin,
}

/// What a new session is started from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum SessionSource {
    /// An agent of the city, with its instructions and settings.
    Agent,
    /// A coding agent alone, without instructions of the city.
    Provider,
}

/// Empty texts are left out, and gc then uses its own values.
#[derive(Debug, Clone, Deserialize, Type)]
pub struct NewSession {
    pub source: SessionSource,
    pub name: String,
    /// For commands and mail. No other session may have it.
    pub alias: String,
    pub title: String,
    pub message: String,
    /// Start settings of the provider, such as `model`.
    pub options: BTreeMap<String, String>,
}

/// One value of a start setting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ProviderChoice {
    pub value: String,
    pub label: String,
}

/// A start setting that gc knows for a provider, such as the model.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ProviderOption {
    pub key: String,
    pub label: String,
    /// What a new session uses. Empty when the provider decides.
    pub value: String,
    pub choices: Vec<ProviderChoice>,
}

/// A coding agent that gc can start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct CityProvider {
    pub name: String,
    pub display_name: String,
    pub builtin: bool,
    /// Has settings in this city.
    pub in_city: bool,
    pub options: Vec<ProviderOption>,
}

#[derive(Debug, Serialize, Type)]
pub struct CityProviders {
    pub info: SectionInfo,
    pub providers: Vec<CityProvider>,
}

#[derive(Debug, Serialize, Type)]
pub struct CityReportRow {
    pub cells: Vec<(String, String)>,
}
#[derive(Debug, Serialize, Type)]
pub struct CityReportData {
    pub info: SectionInfo,
    pub rows: Vec<CityReportRow>,
    pub truncated: bool,
}

/// An empty provider or prompt leaves the choice to the city.
#[derive(Debug, Clone, Deserialize, Type)]
pub struct NewAgent {
    pub name: String,
    pub provider: String,
    /// The instructions. gc fills in fields such as `{{ .AgentName }}`.
    pub prompt: String,
    pub paused: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ReminderState {
    Waiting,
    Sending,
    /// gc gave up. It keeps these for an hour.
    Failed,
}

/// A message that gc delivers when the session can read it. gc calls it a nudge.
#[derive(Debug, Clone, Serialize, Type)]
pub struct CityReminder {
    pub id: String,
    pub state: ReminderState,
    /// The name of an agent or session.
    pub agent: String,
    pub session_id: Option<String>,
    pub text: String,
    pub created_at: Option<String>,
    pub deliver_after: Option<String>,
    pub expires_at: Option<String>,
    pub attempts: u32,
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct CityReminders {
    pub reminders: Vec<CityReminder>,
    pub truncated: bool,
}

/// A project that Gas City copies from a git address into the folder of the city.
#[derive(Debug, Clone, Deserialize, Type)]
pub struct RigClone {
    pub name: String,
    pub address: String,
    pub prefix: String,
    pub branch: String,
}

/// What gc can say about the account of a provider.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ProviderState {
    Ready,
    NeedsSignIn,
    NotInstalled,
    /// Its own settings contradict each other or cannot be read.
    BadSettings,
    /// The check itself failed, so nothing is known.
    Unknown,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct ProviderCheck {
    pub name: String,
    pub display_name: String,
    pub state: ProviderState,
    pub detail: Option<String>,
    /// The provider's own command to sign in. It asks in a terminal.
    pub sign_in: Option<String>,
}
