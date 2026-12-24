//! The packs that a city uses. `gc import status` and `gc import check` only read its files:
//! they start nothing, whether the city runs or not.
use super::model::*;
use crate::gascity::host::GcFailure;
use crate::gascity::read::{list, text};
use crate::gascity::{Answer, City, GasCity, Gather};
use serde_json::Value;

/// Packs that Gas City adds to every city.
const BUILT_IN: [&str; 2] = [
    "github.com/gastownhall/gascity/tree/main/examples/bd",
    "github.com/gastownhall/gascity/tree/main/internal/bootstrap/packs/core",
];

impl GasCity {
    pub async fn packs(&self, city_path: &str) -> Result<CityPacks, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let status = city.quiet(&["import", "status", "--json"]).await;
        let known = !matches!(status, Answer::Failed(_));
        let packs = gather.take(status).map(|status| packs(&status));
        // The same reason would be shown twice.
        let check = if known { check(&city).await } else { Err(None) };
        let (issues, checked) = match check {
            Ok(issues) => (issues, true),
            Err(problem) => {
                problem.into_iter().for_each(|problem| gather.fail(problem));
                (Vec::new(), false)
            }
        };
        Ok(CityPacks {
            info: gather.finish(&city),
            packs: packs.unwrap_or_default(),
            issues,
            checked,
            undo: None,
        })
    }
}

pub(super) fn packs(status: &Value) -> Vec<CityPack> {
    let entries = list(status, "imports").iter();
    entries
        .filter_map(|entry| {
            let (scope, name) = scope_and_name(&text(entry, "name")?)?;
            let source = text(entry, "source")?;
            let pin = entry.get("pin");
            let place = source.trim_start_matches("https://");
            Some(CityPack {
                built_in: scope == PackScope::City && BUILT_IN.contains(&place),
                local: text(entry, "kind").as_deref() == Some("path"),
                constraint: text(entry, "constraint").filter(|text| !text.is_empty()),
                version: pin.and_then(|pin| text(pin, "version")),
                commit: pin.and_then(|pin| text(pin, "commit")),
                name,
                scope,
                source,
            })
        })
        .collect()
}

/// `pack:tide`, `default-rig:tide` or `rig:web:tide`.
fn scope_and_name(key: &str) -> Option<(PackScope, String)> {
    let (kind, rest) = key.split_once(':')?;
    match kind {
        "pack" => Some((PackScope::City, rest.to_owned())),
        "default-rig" => Some((PackScope::NewRigs, rest.to_owned())),
        "rig" => {
            let (rig, name) = rest.split_once(':')?;
            Some((PackScope::Rig(rig.to_owned()), name.to_owned()))
        }
        _ => None,
    }
}

async fn check(city: &City) -> Result<Vec<PackIssue>, Option<String>> {
    let output = city.gc_text(&["import", "check"]).await;
    let output = output.map_err(|GcFailure { message }| Some(message))?;
    let text = String::from_utf8_lossy(&output.stdout);
    match output.exit_code {
        Some(0) => Ok(Vec::new()),
        _ => match issues(&text) {
            issues if issues.is_empty() => {
                let problem = String::from_utf8_lossy(&output.stderr).trim().to_owned();
                Err(Some(format!("gc import check: {problem}")))
            }
            issues => Ok(issues),
        },
    }
}

/// `[error] missing-cache pack:tide (<source>)`, followed by `issue: <text>`.
pub(super) fn issues(output: &str) -> Vec<PackIssue> {
    let mut found: Vec<PackIssue> = Vec::new();
    for line in output.lines().map(str::trim) {
        if let Some((_, rest)) = line
            .strip_prefix('[')
            .and_then(|line| line.split_once("] "))
        {
            let mut words = rest.split_whitespace();
            let code = words.next().unwrap_or_default().to_owned();
            let (scope, pack) = words.next().and_then(scope_and_name).unzip();
            found.push(PackIssue {
                code,
                pack,
                scope,
                text: String::new(),
            });
        } else if let (Some(text), Some(issue)) = (line.strip_prefix("issue: "), found.last_mut()) {
            issue.text = text.to_owned();
        }
    }
    found
}
