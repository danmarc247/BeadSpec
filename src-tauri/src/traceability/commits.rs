//! Finds the commits of an issue or change in the local history.
use super::matching::{
    branch_mentions, external_ref, is_branch_name, is_short_hash, mentions, ExternalRef,
};
use super::pulls::{own_owners, own_repository};
use super::{ChangeTarget, LinkReason, LinkedCommit, LinkedCommits, MentionPlace};
use super::{Target, TraceError, Workspace};
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

/// Commits read per search. Newer ones come first.
const MAX_COMMITS: usize = 2_000;
const MAX_PAGE: u32 = 100;
/// Texts to look for in one search. The ids of an epic's children share one text.
const MAX_PATTERNS: usize = 100;
const MAX_BRANCHES: usize = 5;
const MAX_BODY_CHARS: usize = 4_000;
const LOG_LIMIT: usize = 16 * 1024 * 1024;
const REFS_LIMIT: usize = 1024 * 1024;

const FORMAT: &str = "--format=%H%x00%P%x00%an%x00%ct%x00%cI%x00%B";
const FIELDS: usize = 6;

/// Stashes, notes and Dolt data are refs too, but not part of the project's history.
const ALL_HISTORY: &[&str] = &[
    "--exclude=refs/stash",
    "--exclude=refs/notes/*",
    "--exclude=refs/dolt/*",
    "--all",
];

struct Commit {
    hash: String,
    is_merge: bool,
    author: String,
    time: i64,
    date: String,
    message: String,
}

impl Commit {
    fn linked(self, reasons: Vec<LinkReason>) -> LinkedCommit {
        let (subject, body) = self.message.split_once('\n').unwrap_or((&self.message, ""));
        LinkedCommit {
            subject: subject.trim().to_owned(),
            body: body.trim().chars().take(MAX_BODY_CHARS).collect(),
            hash: self.hash,
            author: self.author,
            date: self.date,
            is_merge: self.is_merge,
            reasons,
        }
    }
}

struct Scan {
    commits: Vec<Commit>,
    capped: bool,
}

/// `git log` with a bounded number of commits, in the order git lists them.
async fn log(workspace: &Workspace, args: &[&str]) -> Result<Scan, TraceError> {
    let count = format!("--max-count={}", MAX_COMMITS + 1);
    let mut full = vec!["log", "-z", FORMAT, "--encoding=UTF-8", &count];
    full.extend_from_slice(args);
    let output = workspace.git(&full, LOG_LIMIT).await?;
    let text = output.text();
    let fields: Vec<&str> = text.split('\0').collect();
    let mut commits: Vec<Commit> = fields
        .as_chunks::<FIELDS>()
        .0
        .iter()
        .map(|fields| Commit {
            hash: fields[0].to_owned(),
            is_merge: fields[1].contains(' '),
            author: fields[2].to_owned(),
            time: fields[3].parse().unwrap_or(0),
            date: fields[4].to_owned(),
            message: fields[5].trim().to_owned(),
        })
        .collect();
    if output.truncated {
        // The last message was cut, so a name in it could be cut as well.
        commits.pop();
    }
    let capped = output.truncated || commits.len() > MAX_COMMITS;
    commits.truncate(MAX_COMMITS);
    Ok(Scan { commits, capped })
}

/// The shortest texts that find every name: `x` also finds `x.1`. Whether a commit really
/// names one of them is decided afterwards.
fn patterns<'a>(names: impl Iterator<Item = &'a str>) -> Vec<&'a str> {
    let mut names: Vec<&str> = names.filter(|name| !name.is_empty()).collect();
    names.sort_by_key(|name| (name.len(), *name));
    let mut shortest: Vec<&str> = Vec::new();
    for name in names {
        if !shortest.iter().any(|short| name.contains(short)) {
            shortest.push(name);
        }
        if shortest.len() > MAX_PATTERNS {
            break;
        }
    }
    shortest
}

/// The texts that name a change without doubt. Its bare name can be ordinary words.
fn change_names(change: &ChangeTarget) -> [String; 3] {
    [
        format!("openspec:{}", change.slug),
        format!("openspec/changes/{}", change.slug),
        format!("openspec/changes/archive/{}", change.name),
    ]
}

/// Whole issue ids in a text. Looking words up in a set keeps this fast for large changes.
fn named_issues<'a>(text: &str, ids: &HashSet<&'a str>) -> Vec<&'a str> {
    let is_part = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_' | '.');
    let mut found: Vec<&str> = Vec::new();
    for word in text.split(|c| !is_part(c)) {
        let word = word.trim_matches(['-', '_', '.']);
        if let Some(id) = ids.get(word) {
            if !found.contains(id) {
                found.push(id);
            }
        }
    }
    found
}

/// What a text says about the target, apart from branches.
pub(super) struct Names<'a> {
    ids: HashSet<&'a str>,
    change: Option<(&'a str, [String; 3])>,
    external: Option<&'a str>,
}

impl<'a> Names<'a> {
    pub fn of(target: &'a Target) -> Self {
        let external = match target.external_ref.as_deref().and_then(external_ref) {
            Some(ExternalRef::Name(name)) => Some(name),
            _ => None,
        };
        Self {
            ids: target.issue_ids.iter().map(String::as_str).collect(),
            change: target
                .change
                .as_ref()
                .map(|change| (change.slug.as_str(), change_names(change))),
            external,
        }
    }

    pub fn patterns(&self) -> Vec<&str> {
        let change = self.change.iter().flat_map(|(_, names)| names);
        patterns(
            self.ids
                .iter()
                .copied()
                .chain(change.map(String::as_str))
                .chain(self.external),
        )
    }

    pub fn reasons(&self, text: &str, place: MentionPlace) -> Vec<LinkReason> {
        let mut reasons: Vec<LinkReason> = named_issues(text, &self.ids)
            .into_iter()
            .map(|id| LinkReason::IssueId {
                id: id.to_owned(),
                place,
            })
            .collect();
        if let Some((slug, names)) = &self.change {
            if names.iter().any(|name| mentions(text, name)) {
                reasons.push(LinkReason::ChangeName {
                    slug: (*slug).to_owned(),
                    place,
                });
            }
        }
        if let Some(name) = self.external.filter(|name| mentions(text, name)) {
            reasons.push(LinkReason::ExternalRef {
                reference: name.to_owned(),
            });
        }
        reasons
    }
}

/// The branches a target is labelled with, and what they are compared to.
struct Branches {
    /// Name and existing refs, without the default branch: everything ends up there.
    labelled: Vec<(String, Vec<String>)>,
    default_refs: Vec<String>,
    remote: Option<String>,
}

/// The project's own remote: `origin`, or the only one there is.
pub(super) async fn own_remote(workspace: &Workspace) -> Result<Option<String>, TraceError> {
    let output = workspace.git(&["remote"], REFS_LIMIT).await?;
    let text = output.text();
    let names: Vec<&str> = text.lines().filter(|name| is_branch_name(name)).collect();
    Ok(match names[..] {
        [only] => Some(only.to_owned()),
        _ => names.contains(&"origin").then(|| "origin".to_owned()),
    })
}

/// The commit that is checked out, if a branch of the remote contains it.
pub(crate) async fn pushed_commit(workspace: &Workspace) -> Option<String> {
    let head = workspace
        .git(&["rev-parse", "--verify", "HEAD"], 64 * 1024)
        .await
        .ok()?;
    let args = [
        "for-each-ref",
        "--count=1",
        "--contains=HEAD",
        "--format=%(refname)",
        "refs/remotes",
    ];
    let branches = workspace.git(&args, REFS_LIMIT).await.ok()?;
    (!branches.text().trim().is_empty()).then(|| head.text().trim().to_owned())
}

async fn branches(workspace: &Workspace, labels: &[String]) -> Result<Branches, TraceError> {
    let remote = own_remote(workspace).await?;
    let mut names: Vec<&str> = labels
        .iter()
        .map(String::as_str)
        .filter(|name| is_branch_name(name))
        .collect();
    names.dedup();
    names.truncate(MAX_BRANCHES);
    if names.is_empty() {
        return Ok(Branches {
            labelled: Vec::new(),
            default_refs: Vec::new(),
            remote,
        });
    }

    let refs_of = |name: &str| {
        let mut refs = vec![format!("refs/heads/{name}")];
        refs.extend(
            remote
                .iter()
                .map(|remote| format!("refs/remotes/{remote}/{name}")),
        );
        refs
    };
    const USUAL_DEFAULTS: [&str; 3] = ["main", "master", "trunk"];
    let wanted: Vec<String> = names
        .iter()
        .chain(&USUAL_DEFAULTS)
        .flat_map(|name| refs_of(name))
        .chain(refs_of("HEAD").into_iter().skip(1))
        .collect();
    let mut args = vec!["for-each-ref", "--format=%(refname)%09%(symref)", "--"];
    args.extend(wanted.iter().map(String::as_str));
    let output = workspace.git(&args, REFS_LIMIT).await?;
    let text = output.text();
    // The patterns also list refs below a name, such as `feat/x` for `feat`.
    let existing: HashMap<&str, &str> = text
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .filter(|(name, _)| wanted.iter().any(|wanted| wanted == name))
        .collect();
    let existing_refs = |name: &str| -> Vec<String> {
        refs_of(name)
            .into_iter()
            .filter(|name| existing.contains_key(name.as_str()))
            .collect()
    };

    let remote_default = remote.as_ref().and_then(|remote| {
        let prefix = format!("refs/remotes/{remote}/");
        existing
            .get(format!("{prefix}HEAD").as_str())?
            .strip_prefix(&prefix)
    });
    let default = remote_default.or_else(|| {
        USUAL_DEFAULTS
            .into_iter()
            .find(|name| !existing_refs(name).is_empty())
    });
    let mut default_refs = default.map(existing_refs).unwrap_or_default();
    if let (Some(name), Some(remote), true) = (default, &remote, default_refs.is_empty()) {
        default_refs.extend(remote_default.map(|_| format!("refs/remotes/{remote}/{name}")));
    }
    let labelled = names
        .into_iter()
        .filter(|name| Some(*name) != default)
        .map(|name| (name.to_owned(), existing_refs(name)))
        .collect();
    Ok(Branches {
        labelled,
        default_refs,
        remote,
    })
}

/// The branch that a merge commit names in the message git or GitHub gave it. A pull request
/// from a fork names a branch of the fork, which only happens to have the same name.
fn merged_branch<'a>(message: &'a str, remote: Option<&str>, owners: &[String]) -> Option<&'a str> {
    let subject = message.lines().next()?;
    if let Some(rest) = subject.strip_prefix("Merge pull request #") {
        let (_, source) = rest.split_once(" from ")?;
        let (owner, branch) = source.split_once('/')?;
        let is_own = owners.iter().any(|own| own.eq_ignore_ascii_case(owner));
        return is_own.then(|| branch.trim());
    }
    if let Some(rest) = subject.strip_prefix("Merge branch '") {
        return Some(rest.split_once('\'')?.0);
    }
    let rest = subject.strip_prefix("Merge remote-tracking branch '")?;
    rest.split_once('\'')?
        .0
        .strip_prefix(remote?)?
        .strip_prefix('/')
}

/// Commits found so far, each with every fact that links it.
#[derive(Default)]
struct Found {
    commits: HashMap<String, (Commit, Vec<LinkReason>)>,
    capped: bool,
}

impl Found {
    fn add(&mut self, scan: Scan, reasons: impl Fn(&Commit) -> Vec<LinkReason>) {
        self.capped |= scan.capped;
        for commit in scan.commits {
            let new = reasons(&commit);
            if new.is_empty() {
                continue;
            }
            let (_, known) = self
                .commits
                .entry(commit.hash.clone())
                .or_insert_with(|| (commit, Vec::new()));
            for reason in new {
                if !known.contains(&reason) {
                    known.push(reason);
                }
            }
        }
    }
}

async fn scan_messages(workspace: &Workspace, names: &Names<'_>) -> Result<Scan, TraceError> {
    let patterns = names.patterns();
    if patterns.is_empty() {
        return Ok(Scan {
            commits: Vec::new(),
            capped: false,
        });
    }
    let mut args: Vec<String> = ALL_HISTORY.iter().map(|arg| (*arg).to_owned()).collect();
    args.push("--fixed-strings".into());
    args.extend(
        patterns
            .iter()
            .take(MAX_PATTERNS)
            .map(|text| format!("--grep={text}")),
    );
    args.push("--".into());
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let mut scan = log(workspace, &args).await?;
    scan.capped |= patterns.len() > MAX_PATTERNS;
    Ok(scan)
}

async fn scan_change_files(
    workspace: &Workspace,
    change: &ChangeTarget,
) -> Result<Scan, TraceError> {
    let folders = [
        format!(":(literal)openspec/changes/{}", change.slug),
        format!(":(literal)openspec/changes/archive/{}", change.name),
    ];
    let mut args = ALL_HISTORY.to_vec();
    args.extend(["--", &folders[0], &folders[1]]);
    log(workspace, &args).await
}

async fn add_branches(
    workspace: &Workspace,
    labels: &[String],
    found: &mut Found,
) -> Result<(), TraceError> {
    let branches = branches(workspace, labels).await?;
    if branches.labelled.is_empty() {
        return Ok(());
    }
    let owners = own_owners(workspace, branches.remote.as_deref()).await;
    for (branch, refs) in &branches.labelled {
        // Without a default branch to compare to, this would be the whole history.
        if !refs.is_empty() && !branches.default_refs.is_empty() {
            let mut args: Vec<&str> = refs.iter().map(String::as_str).collect();
            args.push("--not");
            args.extend(branches.default_refs.iter().map(String::as_str));
            args.push("--");
            found.add(log(workspace, &args).await?, |_| {
                vec![LinkReason::Branch {
                    branch: branch.clone(),
                }]
            });
        }
        let grep = format!("--grep={branch}");
        let mut args = ALL_HISTORY.to_vec();
        args.extend(["--merges", "--fixed-strings", &grep, "--"]);
        found.add(log(workspace, &args).await?, |commit| {
            let merged = merged_branch(&commit.message, branches.remote.as_deref(), &owners);
            if merged != Some(branch) {
                return Vec::new();
            }
            vec![LinkReason::BranchMerge {
                branch: branch.clone(),
            }]
        });
    }
    Ok(())
}

/// The commit an `external_ref` address points at, if this repository has it.
async fn add_external_commit(workspace: &Workspace, target: &Target, found: &mut Found) {
    let Some(reference) = target.external_ref.as_deref() else {
        return;
    };
    let Some(ExternalRef::Commit(hash)) = external_ref(reference) else {
        return;
    };
    let commit = format!("{hash}^{{commit}}");
    if let Ok(scan) = log(workspace, &["--no-walk", &commit, "--"]).await {
        found.add(scan, |_| {
            vec![LinkReason::ExternalRef {
                reference: reference.to_owned(),
            }]
        });
    }
}

async fn other_pull_request(workspace: &Workspace, target: &Target) -> Option<String> {
    let ExternalRef::PullRequest {
        host,
        owner,
        name,
        number,
    } = external_ref(target.external_ref.as_deref()?)?
    else {
        return None;
    };
    let is_own = own_repository(workspace)
        .await
        .is_ok_and(|own| own.is(host, owner, name));
    (!is_own).then(|| format!("https://{host}/{owner}/{name}/pull/{number}"))
}

pub(crate) async fn linked_commits(
    workspace: &Workspace,
    target: &Target,
    offset: u32,
    limit: u32,
) -> Result<LinkedCommits, TraceError> {
    let names = Names::of(target);
    let (messages, files) = tokio::try_join!(scan_messages(workspace, &names), async {
        match &target.change {
            Some(change) => scan_change_files(workspace, change).await.map(Some),
            None => Ok(None),
        }
    })?;
    let mut found = Found::default();
    found.add(messages, |commit| {
        names.reasons(&commit.message, MentionPlace::Message)
    });
    if let (Some(change), Some(files)) = (&target.change, files) {
        found.add(files, |_| {
            vec![LinkReason::ChangeFiles {
                folder: format!("openspec/changes/{}", change.slug),
            }]
        });
    }
    if !target.branches.is_empty() {
        add_branches(workspace, &target.branches, &mut found).await?;
    }
    add_external_commit(workspace, target, &mut found).await;

    let mut commits: Vec<_> = found.commits.into_values().collect();
    commits.sort_by(|(a, _), (b, _)| (Reverse(a.time), &a.hash).cmp(&(Reverse(b.time), &b.hash)));
    let total = commits.len() as u32;
    let commits = commits
        .into_iter()
        .skip(offset as usize)
        .take(limit.clamp(1, MAX_PAGE) as usize)
        .map(|(commit, reasons)| commit.linked(reasons))
        .collect();
    Ok(LinkedCommits {
        commits,
        total,
        capped: found.capped,
        beads_error: None,
        other_pull_request: other_pull_request(workspace, target).await,
    })
}

/// The commits that `hashes` name, in this order. A text can contain other hexadecimal numbers,
/// so the ones that are no commit here are left out.
pub(crate) async fn find_commits(
    workspace: &Workspace,
    hashes: &[String],
) -> Result<Vec<LinkedCommit>, TraceError> {
    let names: Vec<String> = hashes
        .iter()
        .filter(|hash| is_short_hash(hash))
        .take(MAX_PATTERNS)
        .map(|hash| format!("{hash}^{{commit}}"))
        .collect();
    if names.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = vec!["--ignore-missing", "--no-walk=unsorted"];
    args.extend(names.iter().map(String::as_str));
    args.push("--");
    let scan = log(workspace, &args).await?;
    Ok(scan
        .commits
        .into_iter()
        .map(|commit| commit.linked(Vec::new()))
        .collect())
}

/// Commits, branches and a combined diff for one issue id, as the issue header and the
/// Impact tab use them.
pub(crate) struct IssueRefs {
    /// Hash, subject and date.
    pub commits: Vec<(String, String, String)>,
    pub branches: Vec<String>,
    pub diff: String,
}

pub(crate) async fn refs_for_issue(
    workspace: &Workspace,
    issue_id: &str,
) -> Result<IssueRefs, TraceError> {
    const MAX_DIFFS: usize = 20;
    let target = Target {
        issue_ids: vec![issue_id.to_owned()],
        ..Target::default()
    };
    let list_branches = ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"];
    let (linked, branches) = tokio::try_join!(
        linked_commits(workspace, &target, 0, MAX_PAGE),
        workspace.git(&list_branches, REFS_LIMIT)
    )?;
    let hashes: Vec<&str> = linked
        .commits
        .iter()
        .take(MAX_DIFFS)
        .map(|commit| commit.hash.as_str())
        .collect();
    let diff = if hashes.is_empty() {
        String::new()
    } else {
        super::diff::combined_diff(workspace, &hashes).await?
    };
    Ok(IssueRefs {
        branches: branches
            .text()
            .lines()
            .filter(|branch| branch_mentions(branch, issue_id))
            .map(str::to_owned)
            .collect(),
        commits: linked
            .commits
            .into_iter()
            .map(|commit| (commit.hash, commit.subject, commit.date))
            .collect(),
        diff,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn children_of_an_epic_share_one_pattern() {
        let names = ["x-1.2", "x-1", "x-1.10", "y-2", ""];
        assert_eq!(patterns(names.into_iter()), ["x-1", "y-2"]);
    }

    #[test]
    fn merge_messages_name_their_branch() {
        let owners = ["Acme".to_owned()];
        let merged_branch = |message, remote| merged_branch(message, remote, &owners);
        for (message, branch) in [
            ("Merge pull request #7 from acme/feat/x\n\nTitle", "feat/x"),
            ("Merge branch 'feat/x' into main", "feat/x"),
            ("Merge remote-tracking branch 'origin/feat/x'", "feat/x"),
        ] {
            assert_eq!(
                merged_branch(message, Some("origin")),
                Some(branch),
                "{message}"
            );
        }
        for message in [
            "Merge pull request #8 from someone/feat/x",
            "Merge remote-tracking branch 'upstream/feat/x'",
            "Fix feat/x",
            "",
        ] {
            assert_eq!(merged_branch(message, Some("origin")), None, "{message}");
        }
    }

    #[test]
    fn names_agree_with_exact_matching() {
        let ids = ["x.1", "x.10", "my-x.1"];
        let set: HashSet<&str> = ids.into_iter().collect();
        for text in [
            "x.1.",
            "(x.10)",
            "my-x.1: x.1",
            "x.1.2",
            "feat/x.1",
            "'x.1'",
            "-x.1-",
            "x.1-a",
        ] {
            let mut expected: Vec<&str> = ids.into_iter().filter(|id| mentions(text, id)).collect();
            let mut found = named_issues(text, &set);
            expected.sort_unstable();
            found.sort_unstable();
            assert_eq!(found, expected, "{text}");
        }
    }
}
