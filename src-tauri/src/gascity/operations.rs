//! Fixed, city-scoped supervisor and gc reports. Only the displayed fields cross IPC.
//! In particular MCP command lines, environment, URLs and headers stay private.
use super::*;
use reqwest::Method;
use serde_json::json;

fn target(value: &str) -> Result<&str, String> {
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
        Harnesses => ("items", &["name", "display_name", "builtin", "city_level"]),
        Stranded => ("", &["stranded"]),
        Health => ("", &["city", "status", "version", "uptime_sec"]),
        Readiness => ("items", &["name", "status", "kind", "detail"]),
        Providers => ("providers", &["display_name", "status", "detail"]),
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
        Waits => (
            "waits",
            &[
                "session_name",
                "session_id",
                "state",
                "kind",
                "note",
                "dep_mode",
                "dep_ids",
                "expires_at",
                "id",
            ],
        ),
        Loops => (
            "entries",
            &[
                "title",
                "state",
                "iteration",
                "gate",
                "formula",
                "target",
                "rig",
                "id",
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
        Trace => (
            "records",
            &[
                "record_type",
                "ts",
                "template",
                "session_name",
                "reason_code",
                "outcome_code",
                "tick_id",
                "trace_id",
            ],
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
        Doctor => ("results", &["name", "status", "message", "fix_hint"]),
    };
    let invalid = || "This version of Gas City returned an unfamiliar report.".to_string();
    let mut rows = vec![];
    let mut push = |name: Option<&String>, row: &Value| {
        let mut cells = vec![];
        if let Some(name) = name {
            cells.push(("provider".into(), name.clone()));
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
    } else if report == Providers {
        let map = value[key].as_object().ok_or_else(invalid)?;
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
            Harnesses => city.api(&["providers", "public"], &[]).await,
            Health => city.api(&["health"], &[]).await,
            Readiness => city.api(&["readiness"], &[]).await,
            Providers => city.api(&["provider-readiness"], &[]).await,
            Services => city.api(&["services"], &[]).await,
            Maintenance => city.api(&["maintenance", "status"], &[]).await,
            Waits => city.api(&["waits"], &[]).await,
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
                    Stranded => city.quiet(&["convoy", "stranded", "--json"]).await,
                    Loops => {
                        city.quiet(&["converge", "list", "--all-rigs", "--json"])
                            .await
                    }
                    Skills if subject.is_empty() => city.quiet(&["skill", "list", "--json"]).await,
                    Skills => {
                        city.quiet(&["skill", "list", "--agent", target(subject)?, "--json"])
                            .await
                    }
                    Mcp => {
                        city.quiet(&["mcp", "list", "--agent", target(subject)?, "--json"])
                            .await
                    }
                    Trace => {
                        city.quiet(&["trace", "show", "--since", "1h", "--json"])
                            .await
                    }
                    Reliability => city.quiet(&["analyze", "reliability", "--json"]).await,
                    Doctor => {
                        // A failed check also returns a useful report with ok=false.
                        let out = city
                            .gc_text(&["doctor", "--json"])
                            .await
                            .map_err(|e| e.message)?;
                        Answer::Cli(
                            serde_json::from_slice(&out.stdout)
                                .map_err(|_| "No doctor report was returned.")?,
                        )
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
        let (rows, truncated) = project(report, &value)?;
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
        let mut args = vec![
            "converge",
            "create",
            "--target",
            agent,
            "--formula",
            target(&formula.name)?,
            "--gate",
            "manual",
            "--max-iterations",
            "5",
            "--json",
        ];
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
            AddRig if Path::new(id).is_absolute() && Path::new(id).is_dir() => id,
            AddRig => return Err("Choose an existing local project folder.".into()),
            _ => target(id)?,
        };
        let mut method = Method::POST;
        let (route, body) = match action {
            Maintain => (vec!["maintenance", "dolt-gc"], None),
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
            CreateAgent => (
                vec!["agents"],
                Some(json!({"name":id,"provider":target(value)?})),
            ),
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
            AddRig => (vec!["rigs"], Some(json!({"name":target(value)?,"path":id}))),
            ChangeBranch => {
                method = Method::PATCH;
                (
                    vec!["rig", id],
                    Some(json!({"default_branch":target(value)?})),
                )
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
            NewSession => (vec!["sessions"], Some(json!({"name":id}))),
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
            Pin | Unpin | Land | ApproveLoop | IterateLoop | StopLoop => {
                if !city.still_runs().await {
                    return Err("The city is no longer running.".into());
                }
                let args = match action {
                    Pin => ["session", "pin"],
                    Unpin => ["session", "unpin"],
                    ApproveLoop => ["converge", "approve"],
                    IterateLoop => ["converge", "iterate"],
                    StopLoop => ["converge", "stop"],
                    _ => ["convoy", "land"],
                };
                let mut command = vec![args[0], args[1], id, "--json"];
                if args[0] == "converge" && !value.is_empty() {
                    let rig = target(value)?;
                    if !city.files.rigs.iter().any(|r| r.name == rig) {
                        return Err("This rig is no longer configured in the selected city.".into());
                    }
                    command.extend(["--rig", rig]);
                }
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
            CityReport::Waits,
            &json!({"capped":true,"waits":[{"dep_ids":["a","b"],"session_id":"x"}]}),
        )
        .unwrap();
        assert_eq!(rows[0].cells[1].1, "a, b");
        assert!(cut);
    }
    #[test]
    fn names_stay_in_scope() {
        for bad in ["", "--city", "../other", "a/../b", "x\ny"] {
            assert!(target(bad).is_err());
        }
        assert_eq!(target("rig/agent").unwrap(), "rig/agent");
    }
}
