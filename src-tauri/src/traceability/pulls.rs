//! Pull requests of the project's own GitHub repository, read through the `gh` CLI.
use super::commits::{own_remote, Names};
use super::diff::{parse_patch, MAX_FILES};
use super::matching::ExternalRef;
use super::matching::{external_ref, is_branch_name, is_commit_hash};
use super::matching::{is_repository_name, is_repository_part};
use super::workspace::{Output, ToolError};
use super::{LinkReason, LinkedPullRequests, MentionPlace, PullRequest, PullRequestDiff};
use super::{PullRequestState, Target, TraceError, TraceErrorKind, Workspace};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;

/// Of each kind per request. GitHub limits searches to 30 a minute.
const MAX_SEARCHES: usize = 5;
const MAX_BRANCHES: usize = 5;
const MAX_LINKED_COMMITS: usize = 30;
const MAX_DIFF_LINES: u32 = 20_000;
const ANSWER_LIMIT: usize = 16 * 1024 * 1024;
const DIFF_LIMIT: usize = 8 * 1024 * 1024;

const FIELDS: &str = "fragment P on PullRequest { number title body state isDraft url \
    author { login } createdAt mergedAt headRefName baseRefName isCrossRepository \
    additions deletions changedFiles repository { nameWithOwner } }";

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Repository {
    host: String,
    owner: String,
    name: String,
    over_ssh: bool,
    /// What SSH calls the host, when that is something else.
    ssh_host: Option<String>,
}

impl Repository {
    /// From a remote address. Credentials in it are dropped here and never shown.
    fn parse(address: &str) -> Result<Self, String> {
        let address = address.trim();
        let (over_ssh, (authority, path)) = if let Some((scheme, rest)) = address.split_once("://")
        {
            if !matches!(scheme, "https" | "http" | "ssh" | "git" | "git+ssh") {
                return Err(scheme.to_owned());
            }
            let parts = rest.split_once('/').unwrap_or((rest, ""));
            (scheme.ends_with("ssh"), parts)
        } else {
            match address.split_once(':') {
                // One letter is a Windows drive.
                Some((host, path)) if host.len() > 1 && !host.contains(['/', '\\']) => {
                    (true, (host, path))
                }
                _ => return Err("a folder".to_owned()),
            }
        };
        let host = authority.rsplit('@').next().unwrap_or_default();
        let host = host.split(':').next().unwrap_or_default();
        let host = usual_host(host);
        let path = path.trim_matches('/');
        let path = path.strip_suffix(".git").unwrap_or(path);
        match path.split_once('/') {
            Some((owner, name))
                if is_repository_part(&host)
                    && is_repository_part(owner)
                    && is_repository_name(name) =>
            {
                Ok(Self {
                    owner: owner.to_owned(),
                    name: name.to_owned(),
                    host,
                    over_ssh,
                    ssh_host: None,
                })
            }
            _ => Err(host),
        }
    }

    pub fn is(&self, host: &str, owner: &str, name: &str) -> bool {
        std::iter::once(&self.host)
            .chain(&self.ssh_host)
            .any(|own| own.eq_ignore_ascii_case(host))
            && self.owner.eq_ignore_ascii_case(owner)
            && self.name.eq_ignore_ascii_case(name)
    }

    fn full_name(&self) -> String {
        format!("{}/{}", self.owner, self.name)
    }
}

fn usual_host(host: &str) -> String {
    match host.to_ascii_lowercase().as_str() {
        // GitHub's address for SSH through a firewall.
        "ssh.github.com" | "www.github.com" => "github.com".to_owned(),
        host => host.to_owned(),
    }
}

/// The repository of one remote, with an SSH alias of github.com such as `github-work` replaced.
/// For any other host, both names stay: the one in the remote can be an alias of a GitHub
/// Enterprise server, or the server itself, which SSH reaches at another address.
async fn repository_of(workspace: &Workspace, remote: &str) -> Result<Repository, TraceError> {
    let output = workspace
        .git(&["remote", "get-url", remote], 64 * 1024)
        .await?;
    let text = output.text();
    let mut repository = Repository::parse(text.lines().next().unwrap_or_default())
        .map_err(|place| not_github(&place))?;
    if repository.over_ssh && repository.host != "github.com" {
        let host = workspace.ssh_host(&repository.host).await;
        match host.map(|host| usual_host(&host)) {
            Some(host) if host == "github.com" => repository.host = host,
            Some(host) if host != repository.host && is_repository_part(&host) => {
                repository.ssh_host = Some(host);
            }
            _ => {}
        }
    }
    Ok(repository)
}

/// Who owns this repository, and the one it is a fork of when it has the usual remote for that.
pub(super) async fn own_owners(workspace: &Workspace, remote: Option<&str>) -> Vec<String> {
    let mut owners = Vec::new();
    for remote in remote.into_iter().chain(["upstream"]) {
        if let Ok(repository) = repository_of(workspace, remote).await {
            owners.push(repository.owner);
        }
    }
    owners
}

pub(super) async fn own_repository(workspace: &Workspace) -> Result<Repository, TraceError> {
    let Some(remote) = own_remote(workspace).await? else {
        return Err(TraceError::new(
            TraceErrorKind::NoRemote,
            "This repository has no remote named origin, so there is no place to look for pull requests.",
        ));
    };
    repository_of(workspace, &remote).await
}

/// `owner/name` on github.com. Asks only git.
pub(crate) async fn github_repository(workspace: &Workspace) -> Option<String> {
    let repository = own_repository(workspace).await.ok()?;
    (repository.host == "github.com").then(|| repository.full_name())
}

fn not_github(place: &str) -> TraceError {
    TraceError::new(
        TraceErrorKind::NotGithub,
        format!("Pull requests are read from GitHub only. This project’s remote is {place}."),
    )
}

/// Any other host can be a GitHub Enterprise server, if the user signed in to it with gh.
/// The host is then the name that gh has for it.
async fn check_host(
    workspace: &Workspace,
    mut repository: Repository,
) -> Result<Repository, TraceError> {
    if repository.host == "github.com" {
        return Ok(repository);
    }
    for host in std::iter::once(&repository.host).chain(&repository.ssh_host) {
        let args = ["auth", "status", "--hostname", host];
        match workspace.gh(&args, 64 * 1024).await {
            Ok(output) if output.code == Some(0) => {
                repository.host = host.clone();
                return Ok(repository);
            }
            Err(ToolError::TimedOut) => return Err(offline()),
            _ => {}
        }
    }
    Err(not_github(&repository.host))
}

fn offline() -> TraceError {
    TraceError::new(
        TraceErrorKind::Offline,
        "GitHub cannot be reached right now.",
    )
}

fn tool_error(error: ToolError) -> TraceError {
    match error {
        ToolError::Missing => TraceError::new(
            TraceErrorKind::GhMissing,
            "Install the GitHub CLI (gh) to see pull requests here.",
        ),
        ToolError::TimedOut => offline(),
        ToolError::Failed(detail) => {
            TraceError::new(TraceErrorKind::Failed, "gh could not be started.").with_detail(&detail)
        }
    }
}

/// What a failed gh call means. Its exit code only tells that it is signed out.
fn failure(output: &Output, repository: &Repository) -> TraceError {
    let text = output.stderr.to_ascii_lowercase();
    let has = |parts: &[&str]| parts.iter().any(|part| text.contains(part));
    let error = if output.code == Some(4) || has(&["gh auth login", "http 401", "bad credentials"])
    {
        TraceError::new(
            TraceErrorKind::SignedOut,
            "Sign in with “gh auth login” to see pull requests here.",
        )
    } else if has(&["rate limit"]) {
        TraceError::new(
            TraceErrorKind::RateLimited,
            "GitHub does not take more requests right now. Try again in a few minutes.",
        )
    } else if has(&["http 406", "too_large", "exceeded the maximum"]) {
        TraceError::new(
            TraceErrorKind::TooLarge,
            "GitHub does not give out a diff this large. Open the pull request on GitHub.",
        )
    } else if has(&[
        "error connecting to",
        "dial tcp",
        "no such host",
        "could not resolve host",
        "network is unreachable",
        "timeout",
        "timed out",
    ]) {
        offline()
    } else if has(&["http 404", "http 403", "could not resolve to a repository"]) {
        TraceError::new(
            TraceErrorKind::NoAccess,
            format!(
                "Your GitHub account cannot see this in {}.",
                repository.full_name()
            ),
        )
    } else {
        TraceError::new(TraceErrorKind::Failed, "gh could not read pull requests.")
    };
    error.with_detail(&output.stderr)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Node {
    number: u32,
    title: String,
    #[serde(default)]
    body: String,
    state: String,
    is_draft: bool,
    url: String,
    author: Option<Login>,
    created_at: String,
    merged_at: Option<String>,
    head_ref_name: String,
    base_ref_name: String,
    is_cross_repository: bool,
    additions: u32,
    deletions: u32,
    changed_files: u32,
    repository: NameWithOwner,
}

#[derive(Deserialize)]
struct Login {
    login: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NameWithOwner {
    name_with_owner: String,
}

/// One GraphQL query. All values are variables, so none can change the query itself.
#[derive(Default)]
struct Query {
    parameters: Vec<String>,
    variables: Vec<String>,
    in_repository: String,
    searches: String,
}

impl Query {
    fn variable(&mut self, kind: &str, value: &str) -> String {
        let name = format!("v{}", self.variables.len());
        self.parameters.push(format!("${name}: {kind}"));
        self.variables.push(format!("{name}={value}"));
        name
    }

    fn text(&self) -> String {
        format!(
            "query({}) {{ repository(owner: $v0, name: $v1) {{ nameWithOwner \
             parent {{ nameWithOwner }} {} }} {} }} {FIELDS}",
            self.parameters.join(", "),
            self.in_repository,
            self.searches
        )
    }
}

pub(crate) async fn linked_pull_requests(
    workspace: &Workspace,
    target: &Target,
    commits: &[String],
) -> Result<LinkedPullRequests, TraceError> {
    if !commits.iter().all(|hash| is_commit_hash(hash)) {
        return Err(TraceError::invalid("commit"));
    }
    let repository = check_host(workspace, own_repository(workspace).await?).await?;

    let names = Names::of(target);
    let mut query = Query::default();
    query.variable("String!", &repository.owner);
    query.variable("String!", &repository.name);

    let branches: Vec<&String> = target
        .branches
        .iter()
        .filter(|branch| is_branch_name(branch))
        .take(MAX_BRANCHES)
        .collect();
    for (index, branch) in branches.iter().enumerate() {
        let name = query.variable("String!", branch);
        query.in_repository += &format!(
            "branch{index}: pullRequests(headRefName: ${name}, first: 20, \
             orderBy: {{field: CREATED_AT, direction: DESC}}) {{ totalCount nodes {{ ...P }} }} "
        );
    }
    let linked: Vec<&String> = commits.iter().take(MAX_LINKED_COMMITS).collect();
    for (index, hash) in linked.iter().enumerate() {
        let name = query.variable("GitObjectID!", hash);
        query.in_repository += &format!(
            "commit{index}: object(oid: ${name}) {{ ... on Commit {{ \
             associatedPullRequests(first: 5) {{ nodes {{ ...P }} }} }} }} "
        );
    }
    let reference = target.external_ref.as_deref().unwrap_or_default();
    let own_number = match external_ref(reference) {
        Some(ExternalRef::Number(number)) => Some(number),
        Some(ExternalRef::PullRequest {
            host,
            owner,
            name,
            number,
        }) if repository.is(host, owner, name) => Some(number),
        _ => None,
    };
    if let Some(number) = own_number {
        query.in_repository +=
            &format!("external: issueOrPullRequest(number: {number}) {{ ...P }} ");
    }
    let patterns = names.patterns();
    for (index, text) in patterns.iter().take(MAX_SEARCHES).enumerate() {
        let search = format!(
            "repo:{} is:pr \"{text}\" in:title,body",
            repository.full_name()
        );
        let name = query.variable("String!", &search);
        query.searches += &format!(
            "search{index}: search(query: ${name}, type: ISSUE, first: 50) \
             {{ issueCount nodes {{ ...P }} }} "
        );
    }

    let query_text = format!("query={}", query.text());
    let mut args = vec!["api", "graphql", "--hostname", &repository.host];
    // `--raw-field`, because `--field` would read a file for a value that starts with "@".
    args.extend(["--raw-field", &query_text]);
    for variable in &query.variables {
        args.extend(["--raw-field", variable]);
    }
    let output = workspace
        .gh(&args, ANSWER_LIMIT)
        .await
        .map_err(tool_error)?;
    // gh also reports an error when only one part was not found, such as `gh-9` that does
    // not exist. The rest of the answer is good then.
    let answer: Value = serde_json::from_slice(&output.stdout).unwrap_or_default();
    let data = &answer["data"];
    let Some(full_name) = data["repository"]["nameWithOwner"].as_str() else {
        return Err(failure(&output, &repository));
    };
    if is_partial(&answer) {
        return Err(failure(&output, &repository));
    }

    let mut found = Collected {
        names: &names,
        repository: full_name,
        pull_requests: BTreeMap::new(),
    };
    let mut capped = patterns.len() > MAX_SEARCHES || commits.len() > MAX_LINKED_COMMITS;
    for (index, branch) in branches.iter().enumerate() {
        let list = &data["repository"][format!("branch{index}")];
        capped |= list["totalCount"].as_u64().unwrap_or(0) > 20;
        for node in nodes(list) {
            // Someone else's fork can have a branch with the same name.
            if !node.is_cross_repository && node.head_ref_name == **branch {
                found.add(
                    node,
                    Some(LinkReason::Branch {
                        branch: (*branch).clone(),
                    }),
                );
            }
        }
    }
    for (index, hash) in linked.iter().enumerate() {
        let commit = &data["repository"][format!("commit{index}")];
        for node in nodes(&commit["associatedPullRequests"]) {
            found.add(
                node,
                Some(LinkReason::Commit {
                    hash: (*hash).clone(),
                }),
            );
        }
    }
    if let Ok(node) = Node::deserialize(&data["repository"]["external"]) {
        found.add(
            node,
            Some(LinkReason::ExternalRef {
                reference: reference.to_owned(),
            }),
        );
    }
    for index in 0..patterns.len().min(MAX_SEARCHES) {
        let list = &data[format!("search{index}")];
        capped |= list["issueCount"].as_u64().unwrap_or(0) > 50;
        for node in nodes(list) {
            found.add(node, None);
        }
    }

    Ok(LinkedPullRequests {
        repository: full_name.to_owned(),
        fork_of: data["repository"]["parent"]["nameWithOwner"]
            .as_str()
            .map(str::to_owned),
        // Newest first.
        pull_requests: found.pull_requests.into_values().rev().collect(),
        capped,
    })
}

/// Whether a part of the search failed, so that links would be missing without a word. Not
/// finding the external reference is a result, and the parent may be out of reach.
fn is_partial(answer: &Value) -> bool {
    let errors = answer["errors"].as_array();
    errors.into_iter().flatten().any(|error| {
        let is_parent = error["path"][1].as_str() == Some("parent");
        error["type"].as_str() != Some("NOT_FOUND") && !is_parent
    })
}

fn nodes(list: &Value) -> impl Iterator<Item = Node> + '_ {
    list["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|node| Node::deserialize(node).ok())
}

struct Collected<'a> {
    names: &'a Names<'a>,
    repository: &'a str,
    pull_requests: BTreeMap<u32, PullRequest>,
}

impl Collected<'_> {
    /// Add a pull request with `reason` and every other fact in its own text. GitHub's search
    /// is loose, so without any such fact it is left out.
    fn add(&mut self, node: Node, reason: Option<LinkReason>) {
        if !node
            .repository
            .name_with_owner
            .eq_ignore_ascii_case(self.repository)
        {
            return;
        }
        if !self.pull_requests.contains_key(&node.number) {
            let mut reasons = self.names.reasons(&node.title, MentionPlace::Title);
            reasons.extend(self.names.reasons(&node.body, MentionPlace::Description));
            let branch = self
                .names
                .reasons(&node.head_ref_name, MentionPlace::BranchName);
            reasons.extend(branch);
            if reasons.is_empty() && reason.is_none() {
                return;
            }
            let state = match node.state.as_str() {
                "MERGED" => PullRequestState::Merged,
                "CLOSED" => PullRequestState::Closed,
                _ if node.is_draft => PullRequestState::Draft,
                _ => PullRequestState::Open,
            };
            self.pull_requests.insert(
                node.number,
                PullRequest {
                    number: node.number,
                    title: node.title,
                    state,
                    url: node.url,
                    author: node.author.map(|author| author.login),
                    branch: node.head_ref_name,
                    base: node.base_ref_name,
                    created_at: node.created_at,
                    merged_at: node.merged_at,
                    additions: node.additions,
                    deletions: node.deletions,
                    changed_files: node.changed_files,
                    reasons,
                },
            );
        }
        if let (Some(reason), Some(known)) = (reason, self.pull_requests.get_mut(&node.number)) {
            if !known.reasons.contains(&reason) {
                known.reasons.push(reason);
            }
        }
    }
}

pub(crate) async fn pull_request_diff(
    workspace: &Workspace,
    number: u32,
) -> Result<PullRequestDiff, TraceError> {
    let repository = check_host(workspace, own_repository(workspace).await?).await?;
    let number = number.to_string();
    let place = format!("{}/{}", repository.host, repository.full_name());
    let args = ["pr", "diff", &number, "--repo", &place, "--color", "never"];
    let output = workspace.gh(&args, DIFF_LIMIT).await.map_err(tool_error)?;
    if output.code != Some(0) {
        return Err(failure(&output, &repository));
    }
    let mut parsed = parse_patch(&output.text(), MAX_DIFF_LINES);
    let incomplete = output.truncated || parsed.len() > MAX_FILES;
    if let (true, Some((_, last))) = (output.truncated, parsed.last_mut()) {
        last.incomplete = true;
    }
    parsed.truncate(MAX_FILES);
    let (files, patches) = parsed.into_iter().unzip();
    Ok(PullRequestDiff {
        files,
        patches,
        incomplete,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repositories_come_from_any_form_of_address() {
        for address in [
            "https://github.com/acme/harbor.git",
            "https://user:secret@github.com/acme/harbor",
            "git@github.com:acme/harbor.git",
            "ssh://git@ssh.github.com:443/acme/harbor.git",
            "https://GitHub.com/acme/harbor/",
        ] {
            let repository = Repository::parse(address).unwrap();
            assert!(repository.is("github.com", "Acme", "Harbor"), "{address}");
            assert_eq!(repository.host, "github.com");
        }
        let special = Repository::parse("https://github.com/acme/.github.git").unwrap();
        assert_eq!(special.full_name(), "acme/.github");
        for address in [
            "https://github.com/acme/..",
            "",
            "/srv/git/harbor.git",
            "C:\\git\\harbor",
            "../harbor",
            "file:///srv/harbor",
            "https://github.com/acme",
            "https://github.com/acme/harbor/tree/main",
            "https://github.com/--flag/harbor",
            "https://-oProxyCommand=x/acme/harbor",
        ] {
            assert!(Repository::parse(address).is_err(), "{address}");
        }
        let error = Repository::parse("https://user:secret@example.com/x").unwrap_err();
        assert_eq!(error, "example.com");
    }
}
