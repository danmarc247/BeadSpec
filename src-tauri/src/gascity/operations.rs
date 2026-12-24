//! Fixed, city-scoped supervisor and gc reports. Only the displayed fields cross IPC.
//! In particular MCP command lines, environment, URLs and headers stay private.
use super::*;
use reqwest::Method;
use serde_json::json;

pub(super) fn target(value: &str) -> Result<&str, String> {
    let value = value.trim();
    if value.is_empty()
        || value.starts_with('-')
        || value.len() > 256
        || value.chars().any(char::is_control)
        || value.split('/').any(|s| matches!(s, "" | "." | ".."))
        || value.contains('\\')
    {
        return Err("Enter a valid Gas City name or ID.".into());
    }
    Ok(value)
}

/// The part of an issue ID before the dash.
pub(super) fn prefix(value: &str) -> Result<&str, String> {
    let value = value.trim();
    let is_word = value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if value.is_empty() || value.len() > 32 || !is_word || value.starts_with('-') {
        return Err("Use up to 32 letters, digits, - and _ for the prefix.".into());
    }
    Ok(value)
}

fn folder(value: &str) -> Result<&str, String> {
    let value = value.trim();
    if !Path::new(value).is_absolute() || !Path::new(value).is_dir() {
        return Err("Choose an existing folder on this computer.".into());
    }
    Ok(value)
}

fn field(row: &Value, key: &str) -> Option<String> {
    match row.get(key)? {
        Value::String(_) => text(row, key),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(if *b { "Yes" } else { "No" }.into()),
        Value::Array(values) => {
            let ids = values
                .iter()
                .filter_map(Value::as_str)
                .take(50)
                .collect::<Vec<_>>()
                .join(", ");
            (!ids.is_empty()).then(|| ids.chars().take(4000).collect())
        }
        _ => None,
    }
}

fn project(report: CityReport, value: &Value) -> Result<(Vec<CityReportRow>, bool), String> {
    use CityReport::*;
    let (key, fields): (&str, &[&str]) = match report {
        Health => ("", &["city", "status", "version", "uptime_sec"]),
        Readiness => ("items", &["display_name", "status", "detail"]),
        Services => (
            "items",
            &[
                "service_name",
                "state",
                "kind",
                "local_state",
                "publication_state",
                "reason",
                "updated_at",
            ],
        ),
        Maintenance => (
            "",
            &[
                "enabled",
                "in_flight",
                "next_scheduled",
                "interval_seconds",
                "last_run",
            ],
        ),
        History => (
            "entries",
            &[
                "created_at",
                "exit_code",
                "duration_ms",
                "signal",
                "error",
                "bead_id",
            ],
        ),
        Thread => (
            "items",
            &["subject", "from", "to", "created_at", "body", "id"],
        ),
        Skills => ("entries", &["name", "source", "path"]),
        Mcp => (
            "servers",
            &["name", "transport", "source", "description", "layer"],
        ),
        Reliability => (
            "groups",
            &[
                "sessions",
                "crashed",
                "drained",
                "idle_killed",
                "quarantined",
                "unhealthy_total",
            ],
        ),
        Github => (
            "results",
            &[
                "title",
                "monitor",
                "owner",
                "repo",
                "number",
                "state",
                "actionable",
                "failure_kind",
                "failed_checks",
                "pending_checks",
                "base_ref_name",
                "head_ref_name",
                "rig",
                "repair_route",
                "url",
            ],
        ),
    };
    let invalid = || "This version of Gas City returned an unfamiliar report.".to_string();
    let mut rows = vec![];
    let mut push = |name: Option<&String>, row: &Value| {
        let mut cells = vec![];
        if let Some(name) = name {
            cells.push(("name".into(), name.clone()));
        }
        if report == Reliability {
            for k in [
                "provider",
                "model",
                "prompt_version",
                "rig",
                "agent",
                "template",
            ] {
                if let Some(v) = field(&row["key"], k) {
                    cells.push((k.into(), v));
                }
            }
        }
        for k in fields {
            if let Some(v) = field(row, k) {
                cells.push(((*k).into(), v));
            }
        }
        if report == Maintenance {
            for k in [
                "stage",
                "started_at",
                "finished_at",
                "before_bytes",
                "after_bytes",
                "err",
            ] {
                if let Some(v) = field(&row["last_run"], k) {
                    cells.push((k.into(), v));
                }
            }
        }
        if cells.is_empty() {
            return Err(invalid());
        }
        rows.push(CityReportRow { cells });
        Ok(())
    };
    let count = if key.is_empty() {
        push(None, value)?;
        1
    } else if let Some(Value::Object(map)) = value.get(key) {
        // What an agent can use is listed under its name.
        for (name, row) in map.iter().take(MAX_ROWS) {
            push(Some(name), row)?;
        }
        map.len()
    } else {
        let items = match value.get(key) {
            Some(Value::Array(rows)) => rows.as_slice(),
            Some(Value::Null) => &[],
            _ => return Err(invalid()),
        };
        for row in items.iter().take(MAX_ROWS) {
            push(None, row)?;
        }
        items.len()
    };
    Ok((
        rows,
        count > MAX_ROWS
            || flag(value, "capped")
            || number(value, "total").is_some_and(|n| n as usize > count && report != Reliability),
    ))
}

/// The public address of a service, or the one that works on the computer of the city.
fn service_address(api: &Api, city: &str, service: &Value) -> Option<String> {
    let public = text(service, "url").filter(|url| {
        reqwest::Url::parse(url).is_ok_and(|url| matches!(url.scheme(), "http" | "https"))
    });
    public.or_else(|| {
        let mut url = api.base.clone();
        let name = text(service, "service_name")?;
        let parts = ["v0", "city", city, "svc", &name, ""];
        url.path_segments_mut().ok()?.pop_if_empty().extend(parts);
        Some(url.into())
    })
}

impl GasCity {
    pub async fn report(
        &self,
        path: &str,
        report: CityReport,
        subject: &str,
    ) -> Result<CityReportData, String> {
        use CityReport::*;
        let city = self.open(path).await?;
        city.writable()?;
        let mut gather = Gather::new(&city);
        let answer = match report {
            Health => city.api(&["health"], &[]).await,
            Readiness => city.api(&["readiness"], &[]).await,
            Services => city.api(&["services"], &[]).await,
            Maintenance => city.api(&["maintenance", "status"], &[]).await,
            History => {
                city.api(
                    &["orders", "history"],
                    &[("scoped_name", target(subject)?), ("limit", "200")],
                )
                .await
            }
            Thread => city.api(&["mail", "thread", target(subject)?], &[]).await,
            _ => {
                if !city.still_runs().await {
                    return Err("The city is no longer running.".into());
                }
                match report {
                    Skills if subject.is_empty() => city.quiet(&["skill", "list", "--json"]).await,
                    Skills => {
                        city.quiet(&["skill", "list", "--agent", target(subject)?, "--json"])
                            .await
                    }
                    Mcp => {
                        city.quiet(&["mcp", "list", "--agent", target(subject)?, "--json"])
                            .await
                    }
                    Reliability => city.quiet(&["analyze", "reliability", "--json"]).await,
                    Github => {
                        city.quiet(&[
                            "github",
                            "pr",
                            "backfill",
                            "--all",
                            "--timeout",
                            "30s",
                            "--json",
                        ])
                        .await
                    }
                    _ => unreachable!(),
                }
            }
        };
        if let Answer::Failed(reason) = answer {
            return Err(reason);
        }
        let value = gather
            .take(answer)
            .ok_or("The city did not return this report.")?;
        let (mut rows, truncated) = project(report, &value)?;
        if let (Services, Some((api, name))) = (report, &city.api) {
            for (row, service) in rows.iter_mut().zip(list(&value, "items")) {
                if let Some(address) = service_address(api, name, service) {
                    row.cells.push(("address".into(), address));
                }
            }
        }
        Ok(CityReportData {
            info: gather.finish(&city),
            rows,
            truncated,
        })
    }

    pub async fn start_loop(
        &self,
        path: &str,
        agent: &str,
        rig: Option<&str>,
        formula: formulas::CityFormulaSelection,
        options: Option<LoopOptions>,
    ) -> Result<(), String> {
        let city = self.open(path).await?;
        city.writable()?;
        let agent = target(agent)?;
        let rig = rig.map(target).transpose()?;
        if !self
            .agents(path, false)
            .await?
            .agents
            .iter()
            .any(|row| row.name == agent && row.rig.as_deref() == rig && !row.housekeeping)
        {
            return Err("The selected agent or rig is no longer available.".into());
        }
        let catalogue = city.formula_catalogue(rig).await?;
        catalogue
            .formulas
            .iter()
            .find(|f| f.name == formula.name)
            .ok_or("The formula is no longer available.")?
            .validate(&formula)?;
        let options = options.unwrap_or_default();
        let extra = options.arguments()?;
        let mut args = vec![
            "converge",
            "create",
            "--target",
            agent,
            "--formula",
            target(&formula.name)?,
            "--json",
        ];
        args.extend(extra.iter().map(String::as_str));
        if let Some(rig) = rig {
            args.extend(["--rig", rig]);
        }
        let vars: Vec<_> = formula
            .vars
            .iter()
            .map(|(key, value)| format!("{key}={value}"))
            .collect();
        for var in &vars {
            args.extend(["--var", var]);
        }
        if !city.still_runs().await {
            return Err("The city is no longer running.".into());
        }
        city.host
            .gc_json(city.gc.as_deref(), Some(&city.files.path), &args)
            .await
            .map(drop)
            .map_err(|_| {
                "Could not confirm loop creation. Check Waits & loops before trying again.".into()
            })
    }

    pub async fn operate(
        &self,
        path: &str,
        action: CityOperation,
        id: &str,
        value: &str,
    ) -> Result<(), String> {
        use CityOperation::*;
        let city = self.open(path).await?;
        let (api, name) = city.writable()?;
        let id = match action {
            Maintain => "",
            _ => target(id)?,
        };
        let mut method = Method::POST;
        let (route, body) = match action {
            Maintain => (vec!["maintenance", "dolt-gc"], None),
            RepairMonitor => {
                if !city.still_runs().await {
                    return Err("The city is no longer running.".into());
                }
                return city
                    .host
                    .gc_json(
                        city.gc.as_deref(),
                        Some(&city.files.path),
                        &[
                            "github",
                            "pr",
                            "backfill",
                            id,
                            "--timeout",
                            "30s",
                            "--create-repair-beads",
                            "--json",
                        ],
                    )
                    .await
                    .map(drop)
                    .map_err(|e| e.message);
            }
            RestartService => (vec!["service", id, "restart"], None),
            DeleteMail => {
                method = Method::DELETE;
                (vec!["mail", id], None)
            }
            DeriveProvider => (
                vec!["providers"],
                Some(json!({"name":target(value)?,"base":id})),
            ),
            RenameProvider => {
                method = Method::PATCH;
                (
                    vec!["provider", id],
                    Some(json!({"display_name":target(value)?})),
                )
            }
            RemoveProvider => {
                method = Method::DELETE;
                (vec!["provider", id], None)
            }
            DeleteAgent | ChangeProvider => {
                let mut route = vec!["agent"];
                route.extend(id.split('/'));
                if route.len() > 3 {
                    return Err("Invalid agent name.".into());
                }
                if action == DeleteAgent {
                    method = Method::DELETE;
                    (route, None)
                } else {
                    method = Method::PATCH;
                    (route, Some(json!({"provider":target(value)?})))
                }
            }
            ChangeBranch | ChangePrefix | MoveRig => {
                method = Method::PATCH;
                let change = match action {
                    ChangeBranch => json!({"default_branch":target(value)?}),
                    ChangePrefix => json!({"prefix":prefix(value)?}),
                    _ => json!({"path":folder(value)?}),
                };
                (vec!["rig", id], Some(change))
            }
            RemoveRig => {
                method = Method::DELETE;
                (vec!["rig", id], None)
            }
            ArchiveMail => (vec!["mail", id, "archive"], None),
            CloseConvoy => (vec!["convoy", id, "close"], None),
            AddItem | RemoveItem => (
                vec![
                    "convoy",
                    id,
                    if action == AddItem { "add" } else { "remove" },
                ],
                Some(json!({"items":[target(value)?]})),
            ),
            RenameSession => {
                let title = value.trim();
                if title.is_empty() || title.len() > 256 || title.chars().any(char::is_control) {
                    return Err("Enter a session title of up to 256 bytes.".into());
                }
                (vec!["session", id, "rename"], Some(json!({"title":title})))
            }
            PermissionMode => (
                vec!["session", id, "permission-mode"],
                Some(json!({"permission_mode":target(value)?})),
            ),
            Pin | Unpin => {
                if !city.still_runs().await {
                    return Err("The city is no longer running.".into());
                }
                let args = match action {
                    Pin => ["session", "pin"],
                    _ => ["session", "unpin"],
                };
                let command = [args[0], args[1], id, "--json"];
                return city
                    .host
                    .gc_json(city.gc.as_deref(), Some(&city.files.path), &command)
                    .await
                    .map(drop)
                    .map_err(|e| e.message);
            }
        };
        api.change(method, name, &route, &[], body.as_ref())
            .await
            .map(drop)
            .map_err(|e| e.message)
    }
}

#[derive(serde::Deserialize, specta::Type)]
pub struct LoopOptions {
    pub iterations: u16,
    pub gate: String,
    pub condition: String,
    pub trigger: String,
    pub timeout_seconds: u32,
    pub timeout_action: String,
    pub title: String,
    pub evaluate_prompt: String,
}
impl Default for LoopOptions {
    fn default() -> Self {
        Self {
            iterations: 5,
            gate: "manual".into(),
            condition: String::new(),
            trigger: String::new(),
            timeout_seconds: 300,
            timeout_action: "iterate".into(),
            title: String::new(),
            evaluate_prompt: String::new(),
        }
    }
}
impl LoopOptions {
    fn arguments(&self) -> Result<Vec<String>, String> {
        if !(1..=100).contains(&self.iterations)
            || !(1..=86400).contains(&self.timeout_seconds)
            || !matches!(self.gate.as_str(), "manual" | "condition" | "hybrid")
            || !matches!(
                self.timeout_action.as_str(),
                "iterate" | "retry" | "manual" | "terminate"
            )
            || (self.gate == "manual") != self.condition.is_empty()
            || self.title.len() > 256
            || self.evaluate_prompt.len() > 16384
        {
            return Err("Check the loop limit, gate script, timeout and prompt.".into());
        }
        let mut args = vec![
            "--gate".into(),
            self.gate.clone(),
            "--max-iterations".into(),
            self.iterations.to_string(),
        ];
        for (flag, value) in [
            ("--gate-condition", &self.condition),
            ("--trigger-condition", &self.trigger),
        ] {
            if !value.is_empty() {
                target(value)?;
                if value.contains(':') || value.trim() != value {
                    return Err("Use a relative executable path.".into());
                }
                args.extend([flag.into(), value.clone()]);
            }
        }
        if !self.condition.is_empty() {
            args.extend([
                "--gate-timeout".into(),
                format!("{}s", self.timeout_seconds),
                "--gate-timeout-action".into(),
                self.timeout_action.clone(),
            ]);
        }
        if !self.trigger.is_empty() {
            args.extend(["--trigger".into(), "event".into()]);
        }
        for (flag, value) in [
            ("--title", &self.title),
            ("--evaluate-prompt", &self.evaluate_prompt),
        ] {
            if !value.is_empty() {
                args.push(format!("{flag}={value}"))
            }
        }
        Ok(args)
    }
}

#[derive(serde::Deserialize, specta::Type)]
pub struct ProviderSettings {
    command: String,
    args: Option<Vec<String>>,
    env: std::collections::BTreeMap<String, String>,
    acp_command: String,
    acp_args: Option<Vec<String>>,
}
impl ProviderSettings {
    fn body(self, create: bool, name: &str) -> Result<Value, String> {
        target(name)?;
        if name.contains('/') || (create && self.command.trim().is_empty()) {
            return Err("Enter a provider name and command.".into());
        }
        let mut body = json!({});
        for (key, value) in [("command", self.command), ("acp_command", self.acp_command)] {
            if !value.is_empty() {
                if value.starts_with('-')
                    || value.len() > 4096
                    || value.chars().any(char::is_control)
                {
                    return Err("Invalid executable.".into());
                }
                body[key] = json!(value);
            }
        }
        for (key, args) in [("args", self.args), ("acp_args", self.acp_args)] {
            if let Some(values) = args {
                if values.len() > 256 || values.iter().any(|a| a.len() > 16384 || a.contains('\0'))
                {
                    return Err("Invalid provider arguments.".into());
                }
                body[key] = json!(values);
            }
        }
        if !self.env.is_empty() {
            if self.env.len() > 128
                || self.env.iter().any(|(k, v)| {
                    k.is_empty()
                        || k.len() > 256
                        || !k.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
                        || v.contains('\0')
                        || v.len() > 16384
                })
            {
                return Err("Invalid environment entry.".into());
            }
            body["env"] = json!(self.env);
        }
        if body == json!({}) {
            return Err("Enter at least one setting.".into());
        }
        if create {
            body["name"] = json!(name);
        }
        Ok(body)
    }
}
impl GasCity {
    pub async fn configure_provider(
        &self,
        path: &str,
        name: &str,
        create: bool,
        settings: ProviderSettings,
    ) -> Result<(), String> {
        let body = settings.body(create, name)?;
        let city = self.open(path).await?;
        let (api, city_name) = city.writable()?;
        let (method, route) = if create {
            (Method::POST, vec!["providers"])
        } else {
            (Method::PATCH, vec!["provider", name])
        };
        api.change(method, city_name, &route, &[], Some(&body))
            .await
            .map(drop)
            .map_err(|_| {
                "Provider change could not be confirmed. Check settings before retrying.".into()
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn projection_keeps_unknowns_distinct_and_secrets_private() {
        assert!(project(CityReport::Services, &json!({})).is_err());
        assert!(project(CityReport::Health, &json!({"error":"bad"})).is_err());
        let servers = json!({"servers":[{"name":"git","args":["private"],"url":"private","transport":"stdio"}]});
        let (rows, cut) = project(CityReport::Mcp, &servers).unwrap();
        assert_eq!(rows[0].cells.len(), 2);
        assert!(!cut);
        let (rows, cut) = project(
            CityReport::Github,
            &json!({"capped":true,"results":[{"title":"x","failed_checks":["a","b"]}]}),
        )
        .unwrap();
        assert_eq!(rows[0].cells[1].1, "a, b");
        assert!(cut);
    }
    #[test]
    fn a_service_has_its_public_or_its_local_address() {
        let base = reqwest::Url::parse("http://127.0.0.1:8372/").unwrap();
        let api = Api::new(reqwest::Client::new(), base);
        let of = |service: Value| service_address(&api, "my city", &service);
        assert_eq!(
            of(json!({"service_name":"hello","mount_path":"/svc/hello"})).unwrap(),
            "http://127.0.0.1:8372/v0/city/my%20city/svc/hello/"
        );
        let public = json!({"service_name":"hello","url":"https://hello.example"});
        assert_eq!(of(public).unwrap(), "https://hello.example");
        let odd = json!({"service_name":"hello","url":"file:///etc/passwd"});
        assert!(of(odd).unwrap().starts_with("http://127.0.0.1"));
    }
    #[test]
    fn readiness_is_listed_by_name() {
        // The answer of gc 1.5.3 for a computer with one provider.
        let answer = json!({"items":{
            "claude":{"name":"claude","kind":"provider","display_name":"Claude Code","status":"configured"},
            "github_cli":{"name":"github_cli","kind":"tool","display_name":"GitHub CLI","status":"needs_auth",
                "detail":"gh auth status reports no stored login"}}});
        let (rows, cut) = project(CityReport::Readiness, &answer).unwrap();
        assert!(!cut);
        let cell = |at: usize, key: &str| {
            let cells = &rows[at].cells;
            cells
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.as_str())
        };
        assert_eq!(cell(0, "display_name"), Some("Claude Code"));
        assert_eq!(cell(0, "status"), Some("configured"));
        assert_eq!(cell(1, "name"), Some("github_cli"));
        assert!(cell(1, "detail").unwrap().contains("no stored login"));
        assert!(project(CityReport::Readiness, &json!({"items":"none"})).is_err());
    }
    #[test]
    fn loop_options_require_scoped_scripts_and_valid_limits() {
        let mut opts = LoopOptions {
            gate: "hybrid".into(),
            ..Default::default()
        };
        assert!(opts.arguments().is_err());
        opts.condition = "../other".into();
        assert!(opts.arguments().is_err());
        opts.condition = "checks/pass".into();
        opts.trigger = "checks/ready".into();
        let args = opts.arguments().unwrap();
        assert!(args.windows(2).any(|p| p == ["--trigger", "event"]));
        assert!(args
            .windows(2)
            .any(|p| p == ["--gate-condition", "checks/pass"]));
        opts.iterations = 0;
        assert!(opts.arguments().is_err());
    }
    #[test]
    fn provider_edits_only_send_changed_fields() {
        let mut settings:ProviderSettings=serde_json::from_value(json!({"command":"","acp_command":"","args":null,"acp_args":null,"env":{"bad=name":"foo"}})).unwrap();
        assert!(settings.body(false, "dev").is_err());
        settings = serde_json::from_value(
            json!({"command":"","acp_command":"","args":[],"acp_args":null,"env":{"MODE":"test"}}),
        )
        .unwrap();
        assert_eq!(
            settings.body(false, "dev").unwrap(),
            json!({"env":{"MODE":"test"},"args":[]})
        );
    }
    #[test]
    fn names_stay_in_scope() {
        for bad in ["", "--city", "../other", "a/../b", "x\ny"] {
            assert!(target(bad).is_err());
        }
        assert_eq!(target("rig/agent").unwrap(), "rig/agent");
    }
}
