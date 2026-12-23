//! Linear's GraphQL API.
use super::client::Client;
use super::connection::Place;
use super::{
    short_text, short_texts, some_text, time, OutsideIssue, OutsideState, Page, TrackerError,
};
use serde_json::{json, Value};

const TEAM: &str =
    "query Team($key: String!) { teams(filter: { key: { eq: $key } }, first: 1) { nodes { id key } } }";

/// Linear archives finished issues by itself. They still exist, but issues in the trash do not.
const ISSUES: &str = "query Issues($filter: IssueFilter!, $first: Int!, $after: String) {
  issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt, includeArchived: true) {
    nodes {
      identifier title url priority updatedAt trashed
      state { name type }
      assignee { displayName }
      labels(first: 20) { nodes { name } }
    }
    pageInfo { hasNextPage endCursor }
  }
}";

/// The id behind a team key such as `HAR`.
pub async fn find_team(client: &mut Client, place: &Place) -> Result<String, TrackerError> {
    let answer = client.query(TEAM, json!({ "key": place.project })).await?;
    let Some(teams) = answer.body["data"]["teams"]["nodes"].as_array() else {
        return Err(client.unexpected("the list of teams is missing"));
    };
    teams
        .iter()
        .find(|team| team["key"] == place.project.as_str())
        .and_then(|team| team["id"].as_str())
        .map(str::to_owned)
        .ok_or_else(|| client.not_found())
}

pub async fn page(
    client: &mut Client,
    place: &Place,
    team: &str,
    after: Option<&str>,
) -> Result<Page, TrackerError> {
    let variables =
        json!({ "filter": { "team": { "id": { "eq": team } } }, "first": 100, "after": after });
    let answer = client.query(ISSUES, variables).await?;
    let issues = &answer.body["data"]["issues"];
    let Some(nodes) = issues["nodes"].as_array() else {
        return Err(client.unexpected("the list of issues is missing"));
    };
    let info = &issues["pageInfo"];
    Ok(Page {
        issues: nodes
            .iter()
            .filter(|node| node["trashed"] != true)
            .filter_map(|node| issue(node, place))
            .collect(),
        pull_requests: Vec::new(),
        next: (info["hasNextPage"] == true)
            .then(|| info["endCursor"].as_str().map(str::to_owned))
            .flatten(),
    })
}

fn issue(node: &Value, place: &Place) -> Option<OutsideIssue> {
    Some(OutsideIssue {
        key: place.issue_key(&node["identifier"])?,
        title: short_text(&node["title"]),
        state: match node["state"]["type"].as_str() {
            Some("completed" | "canceled" | "duplicate") => OutsideState::Closed,
            Some("started") => OutsideState::InProgress,
            _ => OutsideState::Open,
        },
        state_name: short_text(&node["state"]["name"]),
        // Linear counts from 1 (urgent) to 4 (low). 0 is "no priority".
        priority: node["priority"]
            .as_i64()
            .filter(|priority| (1..=4).contains(priority))
            .map(|priority| priority as i32 - 1),
        assignee: some_text(&node["assignee"]["displayName"]),
        labels: short_texts(
            node["labels"]["nodes"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|label| &label["name"]),
        ),
        updated_at: time(&node["updatedAt"]),
        url: place.web_url(&node["url"]),
    })
}
