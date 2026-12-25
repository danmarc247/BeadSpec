//! Which commits and pull requests belong to an issue or an OpenSpec change, and why.
//!
//! Commits come from git in the project's own environment and work offline. Pull requests
//! come from the optional `gh` CLI. Everything here only reads, and every link carries the
//! fact it rests on: nothing is linked because it looks similar.
mod commits;
mod diff;
mod matching;
mod pulls;
#[cfg(all(test, unix))]
mod tests;
mod workspace;

pub(crate) use commits::{find_commits, linked_commits, pushed_commit, refs_for_issue};
pub(crate) use diff::{commit_file_patch, commit_files};
pub(crate) use pulls::{github_repository, linked_pull_requests, pull_request_diff};
pub(crate) use workspace::{folder_in_repository, Workspace};

use serde::Serialize;
use specta::Type;

/// What to find links for. Everything beyond the id comes from Beads.
#[derive(Debug, Default, Clone)]
pub(crate) struct Target {
    /// The issue itself, or the issues of a change.
    pub issue_ids: Vec<String>,
    pub change: Option<ChangeTarget>,
    /// From `branch:<name>` labels.
    pub branches: Vec<String>,
    pub external_ref: Option<String>,
}

#[derive(Debug, Clone)]
pub(crate) struct ChangeTarget {
    /// The folder name, which starts with a date once the change is archived.
    pub name: String,
    pub slug: String,
}

/// Where a name was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum MentionPlace {
    Message,
    Title,
    Description,
    BranchName,
}

/// The fact that links a commit or pull request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LinkReason {
    /// The whole issue id is in the text.
    IssueId { id: String, place: MentionPlace },
    /// `openspec:<slug>` or the path of the change is in the text.
    ChangeName { slug: String, place: MentionPlace },
    /// On a branch that the issue has a `branch:` label for, and not on the default branch.
    Branch { branch: String },
    /// The merge commit of such a branch.
    BranchMerge { branch: String },
    /// It is, or names, what `external_ref` of the issue says.
    ExternalRef { reference: String },
    /// Changes files of the OpenSpec change.
    ChangeFiles { folder: String },
    /// The pull request contains this linked commit.
    Commit { hash: String },
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct LinkedCommit {
    pub hash: String,
    pub subject: String,
    /// The message below the subject, shortened when very long.
    pub body: String,
    pub author: String,
    pub date: String,
    pub is_merge: bool,
    pub reasons: Vec<LinkReason>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct LinkedCommits {
    pub commits: Vec<LinkedCommit>,
    /// All linked commits, of which `commits` is one page.
    pub total: u32,
    /// The search stopped at its limit, so older commits can be missing.
    pub capped: bool,
    /// Why labels and `external_ref` could not be read. Links that need them are missing then.
    pub beads_error: Option<String>,
    /// The `external_ref`, when it is a pull request of another repository.
    pub other_pull_request: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum FileStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ChangedFile {
    pub path: String,
    /// The path before a rename or copy.
    pub old_path: Option<String>,
    pub status: FileStatus,
    pub is_binary: bool,
    pub additions: u32,
    pub deletions: u32,
    /// "100644 → 100755" when the file mode changed.
    pub mode_change: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct CommitFiles {
    pub files: Vec<ChangedFile>,
    /// All changed files. More than `files` for very large commits.
    pub total: u32,
    /// Even `total` was cut off, so it is a lower bound.
    pub incomplete: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum LineKind {
    Context,
    Added,
    Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiffLine {
    pub kind: LineKind,
    pub old_line: Option<u32>,
    pub new_line: Option<u32>,
    pub text: String,
    /// Characters left out at the end of a very long line.
    pub cut_chars: u32,
    /// The file ends here without a line break.
    pub no_newline: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiffHunk {
    pub old_start: u32,
    pub new_start: u32,
    /// The function or section git names after the line numbers.
    pub heading: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct FilePatch {
    pub hunks: Vec<DiffHunk>,
    pub shown_lines: u32,
    pub total_lines: u32,
    /// The diff was too large to read to the end, so `total_lines` is a lower bound.
    pub incomplete: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PullRequestState {
    Open,
    Draft,
    Merged,
    Closed,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct PullRequest {
    pub number: u32,
    pub title: String,
    pub state: PullRequestState,
    pub url: String,
    pub author: Option<String>,
    pub branch: String,
    pub base: String,
    pub created_at: String,
    pub merged_at: Option<String>,
    pub additions: u32,
    pub deletions: u32,
    pub changed_files: u32,
    pub reasons: Vec<LinkReason>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct LinkedPullRequests {
    /// `owner/name`, from the project's own remote.
    pub repository: String,
    /// The repository this one is a fork of. Its pull requests are not included.
    pub fork_of: Option<String>,
    pub pull_requests: Vec<PullRequest>,
    /// GitHub had more results than were read.
    pub capped: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct PullRequestDiff {
    pub files: Vec<ChangedFile>,
    /// One patch per file, in the same order.
    pub patches: Vec<FilePatch>,
    /// The diff was cut, so files at the end are missing.
    pub incomplete: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum TraceErrorKind {
    NotARepository,
    GitMissing,
    /// git refuses to read a repository that another user owns.
    UntrustedRepository,
    NoRemote,
    NotGithub,
    GhMissing,
    SignedOut,
    Offline,
    NoAccess,
    RateLimited,
    TooLarge,
    NotFound,
    Invalid,
    Failed,
}

/// `message` is a sentence for the user, `detail` what the tool said.
#[derive(Debug, Clone, Serialize, Type)]
pub struct TraceError {
    pub kind: TraceErrorKind,
    pub message: String,
    pub detail: Option<String>,
}

impl TraceError {
    fn new(kind: TraceErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            detail: None,
        }
    }

    fn with_detail(mut self, detail: &str) -> Self {
        let detail = detail.trim();
        self.detail = (!detail.is_empty()).then(|| detail.chars().take(500).collect());
        self
    }

    pub(crate) fn invalid(what: &str) -> Self {
        Self::new(
            TraceErrorKind::Invalid,
            format!("This is not a valid {what}."),
        )
    }
}
