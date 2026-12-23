//! GitHub's REST API, also on GitHub Enterprise.
use super::client::Client;
use super::connection::Place;
use super::{
    short_text, short_texts, some_text, state_from_labels, time, OutsideIssue, Page, TrackerError,
};
use reqwest::header::HeaderMap;
use reqwest::Url;
use serde_json::Value;

/// `at` is a parameter of the next page, such as `page=2` or `after=...`.
pub async fn page(
    client: &mut Client,
    place: &Place,
    at: Option<&str>,
) -> Result<Page, TrackerError> {
    let (owner, name) = place.project.split_once('/').unwrap_or_default();
    let mut query = vec![
        ("state", "all"),
        ("sort", "updated"),
        ("direction", "desc"),
        ("per_page", "100"),
    ];
    query.extend(at.and_then(|at| at.split_once('=')));
    let answer = client
        .get(&["repos", owner, name, "issues"], &query)
        .await?;
    let Some(nodes) = answer.body.as_array() else {
        return Err(client.unexpected("the list of issues is missing"));
    };
    // GitHub lists pull requests as issues too.
    let (pull_requests, issues): (Vec<_>, Vec<_>) = nodes
        .iter()
        .partition(|node| node.get("pull_request").is_some());
    Ok(Page {
        issues: issues
            .into_iter()
            .filter_map(|node| issue(node, place))
            .collect(),
        pull_requests: pull_requests.into_iter().filter_map(key).collect(),
        next: next_page(&answer.headers),
    })
}

/// Takes only the position from the address of the next page. The address itself comes from
/// outside and is never requested.
fn next_page(headers: &HeaderMap) -> Option<String> {
    let link = headers.get("link")?.to_str().ok()?;
    let next = link.split(',').find(|part| part.contains("rel=\"next\""))?;
    let (_, rest) = next.split_once('<')?;
    let url = Url::parse(rest.split_once('>')?.0).ok()?;
    let value = |name: &str| {
        let (_, value) = url.query_pairs().find(|(key, _)| key == name)?;
        Some(format!("{name}={value}"))
    };
    // Very long lists have a cursor instead of page numbers.
    value("after").or_else(|| value("page"))
}

fn key(node: &Value) -> Option<String> {
    Some(format!("#{}", node["number"].as_u64()?))
}

fn issue(node: &Value, place: &Place) -> Option<OutsideIssue> {
    let labels = short_texts(
        node["labels"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|label| &label["name"]),
    );
    Some(OutsideIssue {
        key: key(node)?,
        title: short_text(&node["title"]),
        state: state_from_labels(node["state"] == "closed", &labels),
        state_name: short_text(&node["state"]),
        priority: None,
        assignee: some_text(&node["assignee"]["login"]),
        labels,
        updated_at: time(&node["updated_at"]),
        url: place.web_url(&node["html_url"]),
    })
}
