//! Jira's REST API: version 3 for Jira Cloud, version 2 for Jira Data Center.
use super::client::Client;
use super::connection::Place;
use super::{
    short_text, short_texts, some_text, time, OutsideIssue, OutsideState, Page, TrackerError,
};
use serde_json::{json, Value};

const FIELDS: &str = "summary,status,resolution,priority,assignee,labels,updated";
const PAGE_SIZE: &str = "100";
const PRIORITIES: [&str; 5] = ["Highest", "High", "Medium", "Low", "Lowest"];

pub async fn page(
    client: &mut Client,
    place: &Place,
    at: Option<&str>,
) -> Result<Page, TrackerError> {
    // The key has only capitals, digits and underscores, so it cannot add conditions.
    let jql = format!("project = \"{}\" ORDER BY updated DESC", place.project);
    let is_cloud = place.account.is_some();
    let mut query = vec![
        ("jql", jql.as_str()),
        ("fields", FIELDS),
        ("maxResults", PAGE_SIZE),
    ];
    let path: &[&str] = if is_cloud {
        query.extend(at.map(|token| ("nextPageToken", token)));
        &["rest", "api", "3", "search", "jql"]
    } else {
        query.push(("startAt", at.unwrap_or("0")));
        &["rest", "api", "2", "search"]
    };
    let body = client.get(path, &query).await?.body;
    let Some(nodes) = body["issues"].as_array() else {
        return Err(client.unexpected("the list of issues is missing"));
    };
    let next = if is_cloud {
        body["nextPageToken"].as_str().map(str::to_owned)
    } else {
        // Jira may send fewer issues than asked for.
        let end = body["startAt"].as_u64().unwrap_or(0) + nodes.len() as u64;
        (!nodes.is_empty() && end < body["total"].as_u64().unwrap_or(0)).then(|| end.to_string())
    };
    Ok(Page {
        issues: nodes.iter().filter_map(|node| issue(node, place)).collect(),
        pull_requests: Vec::new(),
        next,
    })
}

fn issue(node: &Value, place: &Place) -> Option<OutsideIssue> {
    let key = place.issue_key(&node["key"])?;
    let fields = &node["fields"];
    let status = &fields["status"];
    Some(OutsideIssue {
        title: short_text(&fields["summary"]),
        state: match status["statusCategory"]["key"].as_str() {
            Some("done") => OutsideState::Closed,
            Some("indeterminate") => OutsideState::InProgress,
            Some(_) => OutsideState::Open,
            None if !fields["resolution"].is_null() => OutsideState::Closed,
            None => OutsideState::Open,
        },
        state_name: short_text(&status["name"]),
        priority: fields["priority"]["name"]
            .as_str()
            .and_then(|name| PRIORITIES.iter().position(|priority| *priority == name))
            .map(|priority| priority as i32),
        assignee: some_text(&fields["assignee"]["displayName"]),
        labels: short_texts(fields["labels"].as_array().into_iter().flatten()),
        updated_at: time(&fields["updated"]),
        // The address of the page is not in the answer.
        url: place
            .base
            .join("browse/")
            .and_then(|url| url.join(&key))
            .ok()
            .and_then(|url| place.web_url(&json!(url.as_str()))),
        key,
    })
}
