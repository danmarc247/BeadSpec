//! Every name that BeadSpec+ writes into the settings of an agent, or uses to find its own
//! notes. The notes also record the name of each thing written, so that a version with other
//! names can find and replace what an earlier one left.

/// The entry in an agent's list of MCP servers.
pub const SERVER_NAME: &str = "beadspec";
/// The program that the entry starts.
pub const SERVER_PROGRAM: &str = "beadspec-mcp";
/// The folder of the skill. The skill's own text has the same name in its first lines.
pub const SKILL_NAME: &str = "beadspec-issues-and-changes";
pub const SKILL_TEXT: &str = include_str!("../../skills/beadspec-issues-and-changes/SKILL.md");
/// BeadSpec+'s notes about what it wrote, in its data folder.
pub const LEDGER_FILE: &str = "agent-setup.json";
/// Copies of changed files, in the data folder.
pub const COPIES_FOLDER: &str = "agent-backups";
/// The data folder on a computer that is reached through WSL or SSH, below its home folder.
pub const REMOTE_DATA_FOLDER: &str = ".local/share/com.beadsspec.app";
