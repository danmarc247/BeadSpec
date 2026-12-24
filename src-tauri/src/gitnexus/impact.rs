//! What a change to a symbol can reach, in both directions.
use super::error::GitnexusError;
use super::session::{checked_argument, Gitnexus};
use super::symbols::SymbolRef;
use serde_json::Value;
use std::collections::BTreeMap;

/// Symbols per depth. The totals are complete whatever the limit.
const DEPTH_LIMIT: &str = "100";

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitnexusRisk {
    Low,
    Medium,
    High,
    Critical,
    Unknown,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ImpactDepth {
    pub depth: u32,
    pub total: u32,
    /// Up to 100 of them.
    pub symbols: Vec<SymbolRef>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ImpactFlowGroup {
    /// The symbol the flows start from.
    pub entry: String,
    pub file: String,
    pub flow_count: u32,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ImpactArea {
    pub name: String,
    pub symbol_count: u32,
    pub direct: bool,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ImpactDirection {
    pub total: u32,
    pub risk: GitnexusRisk,
    /// Why GitNexus withheld a verdict.
    pub risk_note: Option<String>,
    /// Part of the analysis failed, so the numbers are a lower bound.
    pub partial: bool,
    pub depths: Vec<ImpactDepth>,
    pub flows: Vec<ImpactFlowGroup>,
    pub areas: Vec<ImpactArea>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct SymbolCandidate {
    pub symbol: SymbolRef,
    pub line: Option<u32>,
    pub impacted: Option<u32>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum GitnexusImpact {
    Found {
        symbol: SymbolRef,
        upstream: Box<ImpactDirection>,
        downstream: Box<ImpactDirection>,
    },
    /// Several symbols share the name; ask again with one id.
    Ambiguous {
        total: u32,
        candidates: Vec<SymbolCandidate>,
    },
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawImpact {
    target: RawTarget,
    #[serde(default)]
    impacted_count: Option<u32>,
    #[serde(default)]
    risk: String,
    risk_note: Option<String>,
    #[serde(default)]
    partial: bool,
    #[serde(default)]
    by_depth_counts: BTreeMap<u32, u32>,
    #[serde(default)]
    by_depth: BTreeMap<u32, Vec<RawSymbol>>,
    #[serde(default, rename = "affected_processes")]
    affected_processes: Vec<RawFlowGroup>,
    #[serde(default, rename = "affected_modules")]
    affected_modules: Vec<RawArea>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTarget {
    id: String,
    name: String,
    file_path: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSymbol {
    id: String,
    name: String,
    file_path: Option<String>,
}

#[derive(serde::Deserialize)]
struct RawFlowGroup {
    name: String,
    #[serde(rename = "filePath")]
    file_path: Option<String>,
    #[serde(default)]
    affected_process_count: u32,
}

#[derive(serde::Deserialize)]
struct RawArea {
    name: String,
    #[serde(default)]
    hits: u32,
    impact: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAmbiguous {
    total_candidates: Option<u32>,
    candidates: Vec<RawCandidate>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCandidate {
    uid: String,
    name: String,
    file_path: Option<String>,
    line: Option<u32>,
    impacted_count: Option<u32>,
}

impl From<RawImpact> for ImpactDirection {
    fn from(raw: RawImpact) -> Self {
        let mut counts = raw.by_depth_counts;
        for (depth, symbols) in &raw.by_depth {
            counts.entry(*depth).or_insert(symbols.len() as u32);
        }
        let mut by_depth = raw.by_depth;
        Self {
            total: raw.impacted_count.unwrap_or_else(|| counts.values().sum()),
            risk: match raw.risk.as_str() {
                "LOW" => GitnexusRisk::Low,
                "MEDIUM" => GitnexusRisk::Medium,
                "HIGH" => GitnexusRisk::High,
                "CRITICAL" => GitnexusRisk::Critical,
                _ => GitnexusRisk::Unknown,
            },
            risk_note: raw.risk_note,
            partial: raw.partial,
            depths: counts
                .into_iter()
                .map(|(depth, total)| ImpactDepth {
                    depth,
                    total,
                    symbols: by_depth
                        .remove(&depth)
                        .unwrap_or_default()
                        .into_iter()
                        .map(|s| SymbolRef::new(s.id, s.name, s.file_path.unwrap_or_default()))
                        .collect(),
                })
                .collect(),
            flows: raw
                .affected_processes
                .into_iter()
                .map(|flow| ImpactFlowGroup {
                    entry: flow.name,
                    file: flow.file_path.unwrap_or_default(),
                    flow_count: flow.affected_process_count,
                })
                .collect(),
            areas: raw
                .affected_modules
                .into_iter()
                .map(|area| ImpactArea {
                    name: area.name,
                    symbol_count: area.hits,
                    direct: area.impact.as_deref() == Some("direct"),
                })
                .collect(),
        }
    }
}

fn unexpected<E>(_: E) -> GitnexusError {
    GitnexusError::other("GitNexus returned an impact report BeadSpec+ cannot read.")
}

fn parse_candidates(value: Value) -> Result<GitnexusImpact, GitnexusError> {
    let raw: RawAmbiguous = serde_json::from_value(value).map_err(unexpected)?;
    let candidates: Vec<SymbolCandidate> = raw
        .candidates
        .into_iter()
        .map(|c| SymbolCandidate {
            symbol: SymbolRef::new(c.uid, c.name, c.file_path.unwrap_or_default()),
            line: c.line,
            impacted: c.impacted_count,
        })
        .collect();
    Ok(GitnexusImpact::Ambiguous {
        total: raw.total_candidates.unwrap_or(candidates.len() as u32),
        candidates,
    })
}

impl Gitnexus {
    /// Analyze a symbol by name, or by `symbol_id` when the name is ambiguous.
    pub async fn impact(
        &self,
        symbol: &str,
        symbol_id: Option<&str>,
    ) -> Result<GitnexusImpact, GitnexusError> {
        let root = self.repo.root_arg();
        let base = |direction| ["impact", "-r", &root, "-d", direction, "-l", DEPTH_LIMIT];
        let target = match symbol_id {
            Some(id) => ["-u", checked_argument(id)?],
            None => ["--", checked_argument(symbol)?],
        };
        let upstream = self
            .json(&[&base("upstream")[..], &target].concat())
            .await?;
        if upstream["status"] == "ambiguous" {
            return parse_candidates(upstream);
        }
        let upstream: RawImpact = serde_json::from_value(upstream).map_err(unexpected)?;
        // By id, so both directions are about the same symbol.
        let id = upstream.target.id.clone();
        let downstream = self
            .json(&[&base("downstream")[..], &["-u", &id]].concat())
            .await?;
        let downstream: RawImpact = serde_json::from_value(downstream).map_err(unexpected)?;
        Ok(GitnexusImpact::Found {
            symbol: SymbolRef::new(
                id,
                upstream.target.name.clone(),
                upstream.target.file_path.clone().unwrap_or_default(),
            ),
            upstream: Box::new(upstream.into()),
            downstream: Box::new(downstream.into()),
        })
    }
}
