//! Gas City and GitNexus. Both only read, and neither starts anything that keeps running.
use super::projects::Project;
use super::reply::{compact, Problem, Reply};
use super::Server;
use crate::gitnexus::impact::{GitnexusImpact, ImpactDirection};
use crate::gitnexus::index::{self, GitnexusState};
use crate::gitnexus::session::Gitnexus;
use crate::gitnexus::{GitnexusError, GitnexusErrorKind};
use rmcp::schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct CityArgs {
    /// Name of the city, needed only if the project belongs to several.
    city: Option<String>,
}

pub async fn city(server: &Server, project: &Project, args: CityArgs) -> Result<Reply, Problem> {
    let failed =
        |error: String| Problem::new("failed", "The Gas City could not be read.").detail(error);
    let context = server.gas.context(&project.path).await.map_err(failed)?;
    let mut cities = context.matches;
    if let Some(wanted) = &args.city {
        cities.retain(|city| city.city_name == *wanted);
    }
    let path = match cities.as_slice() {
        [] => {
            return Err(Problem::new(
                "not_found",
                "The project belongs to no such city.",
            ))
        }
        [city] => city.city_path.clone(),
        several => {
            let names: Vec<&str> = several.iter().map(|city| city.city_name.as_str()).collect();
            return Err(
                Problem::new("ambiguous_city", "The project belongs to several cities.")
                    .hint("Pass one of the names as `city`.")
                    .detail(json!(names)),
            );
        }
    };
    // `false`: do not start a stopped city's database just to look at it.
    let overview = server.gas.overview(&path, false).await.map_err(failed)?;
    let partial = overview.info.partial || overview.info.needs_details;
    let state = json!(overview.info.state);
    Ok(Reply::data(compact(json!(overview)))
        .fact("state", state)
        .fact("partial", partial))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ImpactArgs {
    /// Name of a function, class, method or other symbol.
    symbol: String,
    /// Id of one symbol, if several have this name.
    symbol_id: Option<String>,
    /// Symbols to list per step of distance, up to 100. Default 20. The totals are complete.
    limit: Option<u32>,
}

fn problem(error: GitnexusError) -> Problem {
    let (code, hint) = match error.kind {
        GitnexusErrorKind::NotFound => ("not_found", "Check the spelling of the symbol."),
        GitnexusErrorKind::NotInstalled => ("tool_missing", "Ask the person to install GitNexus."),
        GitnexusErrorKind::NotIndexed | GitnexusErrorKind::Unreadable => (
            "no_index",
            "Ask the person to index the project in BeadSpec+.",
        ),
        GitnexusErrorKind::Busy | GitnexusErrorKind::Timeout => ("busy", "Try again later."),
        _ => ("failed", "Work without this information."),
    };
    Problem::new(code, "GitNexus has no answer.")
        .hint(hint)
        .detail(error.message)
}

fn direction(found: &ImpactDirection, limit: usize) -> Value {
    let depths: Vec<Value> = found
        .depths
        .iter()
        .map(|depth| {
            json!({
                "distance": depth.depth,
                "total": depth.total,
                "symbols": depth.symbols.iter().take(limit).collect::<Vec<_>>(),
            })
        })
        .collect();
    compact(json!({
        "total": found.total,
        "risk": found.risk,
        "risk_note": found.risk_note,
        "partial": found.partial,
        "by_distance": depths,
        "flows_total": found.flows.len(),
        "flows": found.flows.iter().take(limit).collect::<Vec<_>>(),
        "areas_total": found.areas.len(),
        "areas": found.areas.iter().take(limit).collect::<Vec<_>>(),
    }))
}

pub async fn impact(
    server: &Server,
    project: &Project,
    args: ImpactArgs,
) -> Result<Reply, Problem> {
    let gitnexus = server.settings().settings.binary_paths.gitnexus;
    let limit = args.limit.unwrap_or(20).clamp(1, 100) as usize;
    let status = index::status(&project.path, &gitnexus)
        .await
        .map_err(problem)?;
    let found = Gitnexus::open(&project.path, &gitnexus)
        .await
        .map_err(problem)?
        .impact(&args.symbol, args.symbol_id.as_deref())
        .await
        .map_err(problem)?;
    let reply = match found {
        GitnexusImpact::Found {
            symbol,
            upstream,
            downstream,
        } => Reply::data(json!({
            "symbol": symbol,
            "used_by": direction(&upstream, limit),
            "uses": direction(&downstream, limit),
        }))
        .fact("status", "found"),
        GitnexusImpact::Ambiguous { total, candidates } => {
            let candidates: Vec<_> = candidates.iter().take(limit).collect();
            Reply::data(json!({"candidates": candidates}))
                .fact("status", "ambiguous")
                .fact("total", total)
                .fact(
                    "hint",
                    "Call again with the id of one candidate as `symbol_id`.",
                )
        }
    };
    Ok(reply
        .fact("index_is_current", status.state == GitnexusState::Fresh)
        .fact("commits_behind", status.commits_behind))
}
