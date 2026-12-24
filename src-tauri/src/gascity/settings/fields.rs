//! The settings that can be shown and changed, with the names and presets of Gas City 1.5.3.
use super::model::*;

pub(super) struct Field {
    pub key: &'static str,
    pub label: &'static str,
    pub help: &'static str,
    pub kind: SettingKind,
    pub choices: &'static [(&'static str, &'static str)],
    pub preset: Option<&'static str>,
}

impl Field {
    pub fn show(&self, value: Option<String>, file: Option<String>) -> CitySetting {
        let choice = |(value, label): &(&str, &str)| SettingChoice {
            value: (*value).into(),
            label: (*label).into(),
        };
        CitySetting {
            key: self.key.into(),
            label: self.label.into(),
            help: self.help.into(),
            kind: self.kind,
            choices: self.choices.iter().map(choice).collect(),
            preset: self.preset.map(str::to_owned),
            value,
            file,
        }
    }
}

const fn field(
    key: &'static str,
    kind: SettingKind,
    label: &'static str,
    help: &'static str,
) -> Field {
    Field {
        key,
        label,
        help,
        kind,
        choices: &[],
        preset: None,
    }
}

impl Field {
    const fn preset(mut self, preset: &'static str) -> Self {
        self.preset = Some(preset);
        self
    }
    const fn choices(mut self, choices: &'static [(&'static str, &'static str)]) -> Self {
        self.choices = choices;
        self
    }
}

use SettingKind::*;

const RUNTIME: &[Field] = &[
    field("session.provider", Program, "Runtime", "Where the sessions of the agents run. Running sessions stay in the old runtime, so stop the city before the change.").choices(&[
        ("", "tmux on this computer"),
        ("subprocess", "Processes without a terminal"),
        ("acp", "Agent Client Protocol"),
        ("herdr", "herdr"),
        ("k8s", "Kubernetes"),
        ("hybrid", "tmux and Kubernetes together"),
        ("t3bridge", "T3 Code"),
    ]),
    field("session.socket", Text, "tmux socket", "The name of the tmux server of this city. Without it, the city name is used."),
    field("session.remote_match", Text, "Sessions for Kubernetes", "With tmux and Kubernetes together: sessions with this text in their name run in Kubernetes."),
    field("session.startup_timeout", Duration, "Time to start an agent", "Afterwards the start counts as failed.").preset("60s"),
    field("session.setup_timeout", Duration, "Time for a setup command", "For the commands before an agent starts.").preset("10s"),
    field("session.setup_max_timeout", Duration, "Longest time for a setup command", "With it, the time above counts only while the command prints nothing."),
    field("session.progress_stall_timeout", Duration, "Restart without progress", "Restarts an agent without work that was quiet for this long. At least 5m. Off without a value."),
    field("session.claim_holder_stall_timeout", Duration, "Restart during work", "Restarts an agent that has work and was quiet for this long. At least 5m. This interrupts its work. Off without a value."),
    field("session.nudge_ready_timeout", Duration, "Wait before a nudge", "How long Gas City waits for the agent to be ready.").preset("10s"),
    field("session.nudge_retry_interval", Duration, "Pause between nudge checks", "").preset("500ms"),
    field("session.nudge_poll_interval", Duration, "Look for waiting nudges every", "A longer time causes less load with many sessions.").preset("2s"),
    field("session.nudge_lock_timeout", Duration, "Wait for the nudge lock", "").preset("30s"),
    field("session.debounce_ms", Number, "Pause after keys, in ms", "").preset("500"),
    field("session.display_ms", Number, "Show messages for, in ms", "").preset("5000"),
    field("session.acp.handshake_timeout", Duration, "ACP: time for the handshake", "").preset("30s"),
    field("session.acp.nudge_busy_timeout", Duration, "ACP: wait for a busy agent", "").preset("60s"),
    field("session.acp.output_buffer_lines", Number, "ACP: lines of output to keep", "").preset("1000"),
    field("session.k8s.namespace", Text, "Kubernetes: namespace", "").preset("gc"),
    field("session.k8s.context", Text, "Kubernetes: context", "Without it, the current context of kubectl is used."),
    field("session.k8s.image", Text, "Kubernetes: image", "The container image of the agents."),
    field("session.k8s.prebaked", Switch, "Kubernetes: files are in the image", "Gas City then does not copy the files of the city.").preset("false"),
    field("session.k8s.cpu_request", Text, "Kubernetes: CPU request", "").preset("500m"),
    field("session.k8s.mem_request", Text, "Kubernetes: memory request", "").preset("1Gi"),
    field("session.k8s.cpu_limit", Text, "Kubernetes: CPU limit", "").preset("2"),
    field("session.k8s.mem_limit", Text, "Kubernetes: memory limit", "").preset("4Gi"),
];

const EVENTS: &[Field] = &[
    field("events.provider", Program, "Event log", "Where the city writes its events. A script gets them as described in the reference of Gas City.").choices(&[("", "File .gc/events.jsonl")]),
    field("events.rotation.enabled", Switch, "Start a new file when it is large", "").preset("true"),
    field("events.rotation.max_size_bytes", Number, "Largest file, in bytes", "").preset("268435456"),
    field("events.rotation.archive_retain_age", Duration, "Keep old files for", "Older files are deleted. Without a value, all are kept."),
    field("events.rotation.check_interval_records", Number, "Check the size after this many events", "").preset("1024"),
    field("events.rotation.check_interval_seconds", Number, "Check the size after this many seconds", "").preset("60"),
    field("events.mirror.path", Text, "Copy of the event log", "Full path of a second file outside .gc, for a program that collects logs. Its folder must exist and only your account may write to it. Gas City 1.5.3 does not have this setting."),
    field("events.mirror.mode", Text, "Rights of the copy", "").preset("0640"),
    field("events.mirror.max_size_bytes", Number, "Largest copy, in bytes", "0 leaves the rotation to another program.").preset("104857600"),
];

const BEADS: &[Field] = &[
    field("beads.provider", Program, "Store of the beads", "Existing beads are not moved. After a change, the city looks for its beads in the other store.").choices(&[
        ("", "bd (preset)"),
        ("file", "Files without bd"),
    ]),
    field("beads.backend", Choice, "Database of bd", "Existing beads are not moved.").choices(&[
        ("", "Dolt (preset)"),
        ("doltlite", "DoltLite, without a server"),
    ]),
];

pub(super) const GROUPS: [(&str, &[Field]); 3] =
    [("runtime", RUNTIME), ("events", EVENTS), ("beads", BEADS)];

const AGENT: &[Field] = &[
    field(
        "suspended",
        Switch,
        "Paused",
        "A paused agent gets no work.",
    ),
    field(
        "provider",
        Text,
        "Provider",
        "The coding tool of the agent.",
    ),
    field("session", Choice, "Session", "")
        .choices(&[("", "Preset"), ("acp", "Agent Client Protocol")]),
    field(
        "scope",
        Choice,
        "Scope",
        "One agent for the city, or one for each rig.",
    )
    .choices(&[("", "Not set"), ("city", "City"), ("rig", "Rig")]),
    field("work_dir", Text, "Working folder", ""),
    field(
        "prompt_template",
        Text,
        "Prompt file",
        "Relative to the folder of the file with the patch.",
    ),
    field("nudge", Text, "Nudge", "The text that wakes the agent."),
    field(
        "start_command",
        Text,
        "Start command",
        "Replaces the command of the provider. It runs with your rights.",
    ),
    field("args", List, "Arguments of the provider", "One per line."),
    field(
        "option_defaults",
        Map,
        "Options of the provider",
        "One name=value per line.",
    ),
    field(
        "upstream",
        Text,
        "Upstream",
        "The model endpoint from the settings of the city.",
    ),
    field(
        "max_active_sessions",
        Number,
        "Most sessions",
        "-1 for no limit.",
    ),
    field("min_active_sessions", Number, "Fewest sessions", ""),
    field(
        "scale_check",
        Text,
        "Scale command",
        "Prints how many sessions are needed. It runs again and again.",
    ),
    field("pool.min", Number, "Pool: fewest", ""),
    field("pool.max", Number, "Pool: most", ""),
    field("pool.check", Text, "Pool: check command", ""),
    field(
        "pool.drain_timeout",
        Duration,
        "Pool: time to finish work",
        "",
    ),
    field("pool.on_boot", Text, "Pool: command at the start", ""),
    field("pool.on_death", Text, "Pool: command after a crash", ""),
    field("idle_timeout", Duration, "End after no activity", ""),
    field(
        "sleep_after_idle",
        Text,
        "Sleep after no activity",
        "A duration, or off.",
    ),
    field("max_session_age", Duration, "Restart after", ""),
    field(
        "max_session_age_jitter",
        Duration,
        "Spread of the restarts",
        "",
    ),
    field(
        "assigned_work_defer_limit",
        Number,
        "Postpone a restart during work",
        "How many times.",
    ),
    field(
        "auto_reclaim_stale_claims",
        Switch,
        "Take back work that is stuck",
        "",
    ),
    field("lifecycle", Choice, "Lifecycle", "")
        .choices(&[("", "Not set"), ("one_shot", "Ends after one task")]),
    field("wake_mode", Choice, "After waking up", "").choices(&[
        ("", "Not set"),
        ("resume", "Continue the conversation"),
        ("fresh", "New conversation"),
    ]),
    field("resume_command", Text, "Command to continue", ""),
    field("attach", Switch, "Can be attached", ""),
    field("mouse_mode", Choice, "Mouse in tmux", "").choices(&[
        ("", "Not set"),
        ("on", "On"),
        ("off", "Off"),
    ]),
    field("tmux_alias", Text, "Name in tmux", ""),
    field(
        "depends_on",
        List,
        "Starts after",
        "Other agents, one per line.",
    ),
    field("default_sling_formula", Text, "Formula for new work", ""),
    field("skills", List, "Skills", "Replaces the list. One per line."),
    field(
        "skills_append",
        List,
        "More skills",
        "Added to the list. One per line.",
    ),
    field(
        "inject_assigned_skills",
        Switch,
        "Name its skills in the prompt",
        "",
    ),
    field(
        "mcp",
        List,
        "MCP servers",
        "Replaces the list. One per line.",
    ),
    field(
        "mcp_append",
        List,
        "More MCP servers",
        "Added to the list. One per line.",
    ),
    field(
        "inject_fragments",
        List,
        "Prompt fragments",
        "Replaces the list. One per line.",
    ),
    field(
        "inject_fragments_append",
        List,
        "More prompt fragments",
        "Added to the list. One per line.",
    ),
    field(
        "append_fragments",
        List,
        "Fragments at the end of the prompt",
        "One per line.",
    ),
    field(
        "overlay_dir",
        Text,
        "Overlay folder",
        "Its files are copied into the working folder.",
    ),
    field(
        "install_agent_hooks",
        List,
        "Hooks for tools",
        "Replaces the list. One per line.",
    ),
    field(
        "install_agent_hooks_append",
        List,
        "More hooks for tools",
        "Added to the list. One per line.",
    ),
    field("hooks_installed", Switch, "Hooks are already installed", ""),
    field(
        "pre_start",
        List,
        "Commands before the start",
        "Replaces the list. One per line. They run with your rights.",
    ),
    field(
        "pre_start_append",
        List,
        "More commands before the start",
        "One per line. They run with your rights.",
    ),
    field(
        "session_setup",
        List,
        "Commands for a new session",
        "Replaces the list. One per line. They run with your rights.",
    ),
    field(
        "session_setup_append",
        List,
        "More commands for a new session",
        "One per line. They run with your rights.",
    ),
    field(
        "session_setup_script",
        Text,
        "Script for a new session",
        "It runs with your rights.",
    ),
    field(
        "session_live",
        List,
        "Commands for a running session",
        "Replaces the list. One per line. They run with your rights.",
    ),
    field(
        "session_live_append",
        List,
        "More commands for a running session",
        "One per line. They run with your rights.",
    ),
    field(
        "env",
        Names,
        "Environment variables",
        "Values can be secrets. BeadSpec+ shows only the names. Set values in the file.",
    ),
    field(
        "env_remove",
        List,
        "Remove environment variables",
        "One name per line.",
    ),
];

const RIG: &[Field] = &[
    field(
        "suspended",
        Switch,
        "Paused",
        "Agents of a paused rig get no work.",
    ),
    field(
        "suspended_on_start",
        Switch,
        "Paused at every start of the city",
        "",
    ),
    field("default_branch", Text, "Main branch", ""),
    field(
        "prefix",
        Text,
        "Prefix of its beads",
        "Existing beads keep their old prefix.",
    ),
    field("path", Text, "Folder", ""),
    field(
        "formula_vars",
        Map,
        "Values for formulas",
        "One name=value per line.",
    ),
];

const PROVIDER: &[Field] = &[
    field(
        "base",
        Text,
        "Based on",
        "Another provider, such as builtin:claude.",
    ),
    field("command", Text, "Command", "The program that is started."),
    field(
        "args",
        List,
        "Arguments",
        "Replaces the list. One per line.",
    ),
    field(
        "args_append",
        List,
        "More arguments",
        "Added to the list. One per line.",
    ),
    field("acp_command", Text, "Command for ACP", ""),
    field("acp_args", List, "Arguments for ACP", "One per line."),
    field("prompt_mode", Choice, "How it gets the prompt", "").choices(&[
        ("", "Not set"),
        ("arg", "As an argument"),
        ("flag", "With an option"),
        ("none", "Not at all"),
    ]),
    field(
        "prompt_flag",
        Text,
        "Option for the prompt",
        "Such as --prompt.",
    ),
    field("options_schema_merge", Choice, "List of options", "").choices(&[
        ("", "Not set"),
        ("replace", "Replace"),
        ("by_key", "Merge by name"),
    ]),
    field(
        "ready_delay_ms",
        Number,
        "Wait until it is ready, in ms",
        "",
    ),
    field(
        "accept_startup_dialogs",
        Switch,
        "Confirm its questions at the start",
        "Such as the question whether a folder is trusted.",
    ),
    field(
        "env",
        Names,
        "Environment variables",
        "Values can be secrets. BeadSpec+ shows only the names. Set values in the file.",
    ),
    field(
        "env_remove",
        List,
        "Remove environment variables",
        "One name per line.",
    ),
    field(
        "_replace",
        Switch,
        "Replace the whole provider",
        "Settings that are not in the patch are then lost.",
    ),
];

const NAMED_SESSION: &[Field] = &[field(
    "mode",
    Choice,
    "Runs",
    "An agent that always runs uses the AI account.",
)
.choices(&[
    ("", "Not set"),
    ("on_demand", "When there is work"),
    ("always", "Always"),
])];

const MONITOR: &[Field] = &[
    field("owner", Text, "GitHub owner", ""),
    field("repo", Text, "GitHub repository", ""),
    field("base_branches", List, "Target branches", "One per line."),
    field("rig", Text, "Rig", ""),
    field(
        "notify",
        List,
        "Notify",
        "Replaces the list. One agent per line.",
    ),
    field(
        "notify_append",
        List,
        "Notify also",
        "Added to the list. One agent per line.",
    ),
    field("repair_route", Text, "Agent for repairs", ""),
    field("repair_workflow", Text, "Formula for repairs", ""),
    field(
        "webhook_secret_env",
        Text,
        "Variable with the webhook secret",
        "Only the name of the variable.",
    ),
    field(
        "webhook_secret_key",
        Text,
        "Name of the webhook secret",
        "Only the name, not the secret.",
    ),
    field("poll_interval", Duration, "Ask GitHub every", ""),
    field("merge_queue", Choice, "Merge queue", "").choices(&[
        ("", "Not set"),
        ("ignore", "Ignore"),
        ("observe", "Observe"),
        ("repair", "Repair"),
    ]),
];

impl PatchKind {
    pub(super) const ALL: [Self; 5] = [
        Self::Agent,
        Self::Rig,
        Self::Provider,
        Self::NamedSession,
        Self::GithubMonitor,
    ];

    /// The name of the list below `[patches]`.
    pub(super) const fn table(self) -> &'static str {
        match self {
            Self::Agent => "agent",
            Self::Rig => "rigs",
            Self::Provider => "providers",
            Self::NamedSession => "named_session",
            Self::GithubMonitor => "github_pr_monitor",
        }
    }

    pub(super) const fn fields(self) -> &'static [Field] {
        match self {
            Self::Agent => AGENT,
            Self::Rig => RIG,
            Self::Provider => PROVIDER,
            Self::NamedSession => NAMED_SESSION,
            Self::GithubMonitor => MONITOR,
        }
    }

    /// The keys that say what the patch is about.
    pub(super) const fn target(self) -> &'static [&'static str] {
        match self {
            Self::Agent => &["name", "rig", "dir"],
            Self::NamedSession => &["template", "name", "dir"],
            _ => &["name"],
        }
    }
}

/// `Err` says why Gas City would not take this value.
pub(super) fn check(field: &Field, value: &str) -> Result<(), String> {
    let label = field.label;
    let several = matches!(field.kind, List | Map);
    if value
        .chars()
        .any(|c| c.is_control() && !(several && c == '\n'))
    {
        return Err(format!("{label}: only one line of text is possible"));
    }
    let fine = match field.kind {
        Text => !value.is_empty(),
        Duration => is_duration(value),
        Number => value.parse::<i64>().is_ok(),
        Switch => matches!(value, "true" | "false"),
        Choice => field.choices.iter().any(|(one, _)| *one == value),
        Program => {
            let script = value.strip_prefix("exec:");
            script.is_some_and(|script| !script.trim().is_empty())
                || field.choices.iter().any(|(one, _)| *one == value)
        }
        List => true,
        Map => value
            .lines()
            .all(|line| line.split_once('=').is_some_and(|(key, _)| !key.is_empty())),
        Names => false,
    };
    let wanted = match field.kind {
        Duration => "a time such as 30s, 5m or 1h",
        Number => "a whole number",
        Map => "one name=value per line",
        Names => "values are set in the file",
        _ => "another value",
    };
    fine.then_some(())
        .ok_or_else(|| format!("{label}: enter {wanted}").replace("enter values", "values"))
}

/// The form of Go: `1h30m`, `1.5s`, `500ms` or `0`.
fn is_duration(text: &str) -> bool {
    let mut rest = text;
    if rest == "0" {
        return true;
    }
    while !rest.is_empty() {
        let end = rest.find(|c: char| !c.is_ascii_digit() && c != '.');
        let Some(end) = end.filter(|end| rest[..*end].parse::<f64>().is_ok()) else {
            return false;
        };
        rest = &rest[end..];
        let units = ["ms", "us", "ns", "h", "m", "s"];
        let Some(unit) = units.iter().find(|unit| rest.starts_with(**unit)) else {
            return false;
        };
        rest = &rest[unit.len()..];
    }
    !text.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_checked_before_a_file_is_written() {
        let find = |key: &str| {
            let fields = GROUPS.iter().flat_map(|(_, fields)| fields.iter());
            fields.chain(AGENT).find(|field| field.key == key).unwrap()
        };
        for (key, good, bad) in [
            ("session.startup_timeout", "1h30m", "5 minutes"),
            ("session.startup_timeout", "1.5s", "10"),
            ("session.debounce_ms", "20", "2.5"),
            ("session.provider", "k8s", "fake"),
            ("session.provider", "exec:/opt/run me", "exec:"),
            ("events.rotation.enabled", "false", "yes"),
            ("beads.backend", "doltlite", "dolt2"),
            ("option_defaults", "effort=max\nmodel=x", "effort"),
            ("args", "--a\n--b", "a\tb"),
            ("nudge", "Look", "a\nb"),
        ] {
            assert_eq!(check(find(key), good), Ok(()), "{key} {good}");
            assert!(check(find(key), bad).is_err(), "{key} {bad}");
        }
        assert!(check(find("env"), "A=secret").is_err());
    }

    #[test]
    fn every_setting_has_one_entry_and_a_choice_has_choices() {
        let mut lists: Vec<&[Field]> = GROUPS.iter().map(|(_, fields)| *fields).collect();
        lists.extend(PatchKind::ALL.map(PatchKind::fields));
        for list in lists {
            let mut keys: Vec<_> = list.iter().map(|field| field.key).collect();
            keys.sort_unstable();
            keys.dedup();
            assert_eq!(keys.len(), list.len());
            for field in list {
                assert_eq!(
                    matches!(field.kind, Choice | Program),
                    !field.choices.is_empty(),
                    "{}",
                    field.key
                );
            }
        }
    }
}
