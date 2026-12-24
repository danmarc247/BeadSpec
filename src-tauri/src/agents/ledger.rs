//! What BeadSpec+ wrote for coding agents, on which computer. Only this makes something ours:
//! a file or entry that is not in here, or differs from what is, belongs to the person.
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write as _;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::names::LEDGER_FILE;
use super::AgentId;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SkillRecord {
    /// The name of the skill when it was written.
    pub name: String,
    pub hash: String,
    /// The agents it was installed for. The file goes when the last one does.
    pub agents: BTreeSet<AgentId>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ServerRecord {
    pub agent: AgentId,
    /// The name of the entry when it was written.
    pub name: String,
    pub path: String,
    /// Our settings, in the form in which they are compared.
    pub ours: Value,
    /// The entry as it was shown.
    pub lines: Vec<String>,
    pub new_file: bool,
    pub new_groups: usize,
}

/// What BeadSpec+ wrote on one computer.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Records {
    /// By file, with the folder behind any links.
    pub skills: BTreeMap<String, SkillRecord>,
    /// By settings file, because an agent can have more than one settings folder.
    pub servers: BTreeMap<String, ServerRecord>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Ledger {
    computers: BTreeMap<String, Records>,
}

/// The records of one computer in BeadSpec+'s data folder.
pub struct Store {
    file: PathBuf,
    computer: String,
}

impl Store {
    pub fn new(data_dir: &Path, computer: String) -> Self {
        Self {
            file: data_dir.join(LEDGER_FILE),
            computer,
        }
    }

    fn load_all(&self) -> Result<Ledger, String> {
        let unreadable = |_| {
            format!("BeadSpec+'s own list of what it installed cannot be read: {}. Without it BeadSpec+ cannot tell its files from yours, so it changes nothing.", self.file.display())
        };
        match std::fs::read(&self.file) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|error| unreadable(error.into())),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Ledger::default()),
            Err(error) => Err(unreadable(error)),
        }
    }

    pub fn load(&self) -> Result<Records, String> {
        let mut ledger = self.load_all()?;
        Ok(ledger.computers.remove(&self.computer).unwrap_or_default())
    }

    /// Reads first, so that another BeadSpec+ window's records of other computers stay.
    pub fn save(&self, records: &Records) -> Result<(), String> {
        let mut ledger = self.load_all()?;
        ledger
            .computers
            .insert(self.computer.clone(), records.clone());
        let write = || -> std::io::Result<()> {
            let folder = self.file.parent().unwrap_or(Path::new("."));
            std::fs::create_dir_all(folder)?;
            let mut file = tempfile::NamedTempFile::new_in(folder)?;
            file.write_all(&serde_json::to_vec_pretty(&ledger)?)?;
            file.as_file().sync_all()?;
            file.persist(&self.file).map_err(|error| error.error)?;
            Ok(())
        };
        write().map_err(|_| {
            format!(
                "BeadSpec+ could not record what it changed in {}.",
                self.file.display()
            )
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computers_are_kept_apart_and_a_damaged_list_is_not_replaced() {
        let folder = tempfile::tempdir().unwrap();
        let here = Store::new(folder.path(), "local".into());
        let there = Store::new(folder.path(), "ssh:box".into());
        assert_eq!(here.load().unwrap(), Records::default());
        let mut records = Records::default();
        let skill = SkillRecord {
            name: "skill".into(),
            hash: "1".into(),
            agents: [AgentId::Pi].into(),
        };
        records.skills.insert("/a".into(), skill);
        here.save(&records).unwrap();
        there.save(&Records::default()).unwrap();
        assert_eq!(here.load().unwrap(), records);
        assert_eq!(there.load().unwrap(), Records::default());

        let file = folder.path().join("agent-setup.json");
        std::fs::write(&file, "{ damaged").unwrap();
        assert!(here.load().is_err() && here.save(&records).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{ damaged");
    }
}
