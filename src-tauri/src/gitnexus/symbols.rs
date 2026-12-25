//! Symbols: one page with callers and callees, and lookup of many names.
use super::error::{GitnexusError, GitnexusErrorKind};
use super::session::{checked_argument, cypher_string, Gitnexus};
use std::collections::HashMap;

/// The CLI returns at most this many references in each direction and does not
/// say when it left some out.
const CONTEXT_LIMIT: usize = 30;
/// Characters of names in one lookup. `gitnexus.cmd` runs in cmd.exe, which
/// rejects command lines longer than 8191 characters.
const LOOKUP_NAME_CHARS: usize = 6000;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct SymbolRef {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub file: String,
}

impl SymbolRef {
    /// Lists from the CLI leave the kind out, but every id starts with it:
    /// `Function:src/a.rs:main`.
    pub(super) fn new(id: String, name: String, file: String) -> Self {
        let kind = id.split(':').next().unwrap_or_default().to_string();
        Self {
            id,
            name,
            kind,
            file,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct SymbolFlow {
    pub id: String,
    pub name: String,
    pub step: u32,
    pub step_count: u32,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct SymbolDetail {
    pub symbol: SymbolRef,
    pub start_line: Option<u32>,
    pub end_line: Option<u32>,
    pub callers: Vec<SymbolRef>,
    pub callers_incomplete: bool,
    pub callees: Vec<SymbolRef>,
    pub callees_incomplete: bool,
    pub flows: Vec<SymbolFlow>,
}

/// A name found in issue text.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct SymbolHit {
    /// The symbol with the most callers when several share the name.
    pub symbol: SymbolRef,
    pub callers: u32,
    pub same_name_count: u32,
}

#[derive(serde::Deserialize)]
struct Context {
    symbol: ContextSymbol,
    #[serde(default)]
    incoming: HashMap<String, Vec<ContextRef>>,
    #[serde(default)]
    outgoing: HashMap<String, Vec<ContextRef>>,
    #[serde(default)]
    processes: Vec<ContextFlow>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContextSymbol {
    uid: String,
    name: String,
    kind: Option<String>,
    file_path: Option<String>,
    start_line: Option<u32>,
    end_line: Option<u32>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContextRef {
    uid: String,
    name: String,
    file_path: Option<String>,
}

#[derive(serde::Deserialize)]
struct ContextFlow {
    id: String,
    name: String,
    step_index: u32,
    step_count: u32,
}

impl From<Context> for SymbolDetail {
    fn from(context: Context) -> Self {
        let incomplete = |refs: &HashMap<String, Vec<ContextRef>>| {
            refs.values().map(Vec::len).sum::<usize>() >= CONTEXT_LIMIT
        };
        let calls = |refs: &mut HashMap<String, Vec<ContextRef>>| {
            refs.remove("calls")
                .unwrap_or_default()
                .into_iter()
                .map(|r| SymbolRef::new(r.uid, r.name, r.file_path.unwrap_or_default()))
                .collect()
        };
        let Context {
            symbol,
            mut incoming,
            mut outgoing,
            processes,
        } = context;
        let mut reference = SymbolRef::new(
            symbol.uid,
            symbol.name,
            symbol.file_path.unwrap_or_default(),
        );
        if let Some(kind) = symbol.kind {
            reference.kind = kind;
        }
        Self {
            symbol: reference,
            start_line: symbol.start_line,
            end_line: symbol.end_line,
            callers_incomplete: incomplete(&incoming),
            callers: calls(&mut incoming),
            callees_incomplete: incomplete(&outgoing),
            callees: calls(&mut outgoing),
            flows: processes
                .into_iter()
                .map(|flow| SymbolFlow {
                    id: flow.id,
                    name: flow.name,
                    step: flow.step_index,
                    step_count: flow.step_count,
                })
                .collect(),
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LookupRow {
    name: String,
    kind: String,
    id: String,
    file_path: Option<String>,
    callers: u32,
}

fn lookup_query(names: &[&str]) -> String {
    let names: Vec<String> = names.iter().map(|name| cypher_string(name)).collect();
    format!(
        "MATCH (n) WHERE n.name IN [{}] AND NOT label(n) IN ['File','Folder','Section'] \
         OPTIONAL MATCH (n)<-[r:CodeRelation {{type:'CALLS'}}]-(c) \
         WITH n, count(DISTINCT c) AS callers \
         RETURN {{name: n.name, kind: label(n), id: n.id, filePath: n.filePath, \
         callers: callers}} AS row",
        names.join(",")
    )
}

/// Split names so that each group fits on one command line.
fn lookup_batches<'a>(names: &[&'a str]) -> Vec<Vec<&'a str>> {
    let mut batches: Vec<Vec<&str>> = Vec::new();
    let mut current: Vec<&str> = Vec::new();
    let mut room = LOOKUP_NAME_CHARS;
    for &name in names {
        // The name, its quotes and a comma. `is_identifier` allows nothing that
        // needs an escape.
        let needed = name.len() + 3;
        if needed > room && !current.is_empty() {
            batches.push(std::mem::take(&mut current));
            room = LOOKUP_NAME_CHARS;
        }
        room = room.saturating_sub(needed);
        current.push(name);
    }
    if !current.is_empty() {
        batches.push(current);
    }
    batches
}

fn is_identifier(name: &str) -> bool {
    name.len() >= 3
        && name.len() <= 200
        && !name.starts_with(|c: char| c.is_ascii_digit())
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'$'))
}

impl Gitnexus {
    pub async fn symbol(&self, symbol_id: &str) -> Result<SymbolDetail, GitnexusError> {
        let id = checked_argument(symbol_id)?;
        let root = self.repo.root_arg();
        let value = self.json(&["context", "-r", &root, "-u", id]).await?;
        let context: Context = serde_json::from_value(value).map_err(|_| {
            GitnexusError::new(
                GitnexusErrorKind::Other,
                "GitNexus returned a symbol BeadSpec+ cannot read.",
            )
        })?;
        Ok(context.into())
    }

    /// Look up many names with one process. The result matches `names` by
    /// position, with None for names the index does not know.
    pub async fn lookup(&self, names: &[String]) -> Result<Vec<Option<SymbolHit>>, GitnexusError> {
        let mut wanted: Vec<&str> = names
            .iter()
            .map(String::as_str)
            .filter(|name| is_identifier(name))
            .collect();
        // A stable order lets the same set of names reuse the cached answer.
        wanted.sort_unstable();
        wanted.dedup();

        let mut hits: HashMap<String, SymbolHit> = HashMap::new();
        for batch in lookup_batches(&wanted) {
            for row in self.rows::<LookupRow>(&lookup_query(&batch)).await? {
                let found = SymbolHit {
                    symbol: SymbolRef {
                        id: row.id,
                        name: row.name.clone(),
                        kind: row.kind,
                        file: row.file_path.unwrap_or_default(),
                    },
                    callers: row.callers,
                    same_name_count: 1,
                };
                hits.entry(row.name)
                    .and_modify(|hit| {
                        let same_name_count = hit.same_name_count + 1;
                        if (found.callers, &hit.symbol.id) > (hit.callers, &found.symbol.id) {
                            *hit = found.clone();
                        }
                        hit.same_name_count = same_name_count;
                    })
                    .or_insert(found);
            }
        }
        Ok(names.iter().map(|name| hits.get(name).cloned()).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_identifiers_are_looked_up() {
        for good in ["useAppState", "parse_json", "$store"] {
            assert!(is_identifier(good), "{good}");
        }
        for bad in ["ab", "it's", "a b c", "9lives", "x'] RETURN 1 //", ""] {
            assert!(!is_identifier(bad), "{bad}");
        }
        assert!(!lookup_query(&["one", "two"]).contains('\n'));
    }

    #[test]
    fn many_long_names_stay_below_the_windows_command_line_limit() {
        let names: Vec<String> = (0..200)
            .map(|i| format!("{:0>80}", format!("n{i}")))
            .collect();
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        let batches = lookup_batches(&names);
        assert!(batches.iter().all(|batch| lookup_query(batch).len() < 7000));
        assert_eq!(batches.concat(), names);
        assert!(lookup_batches(&[]).is_empty());
    }
}
