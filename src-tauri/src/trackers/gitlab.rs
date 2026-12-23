//! GitLab's REST API, on gitlab.com or an own server.
use super::client::Client;
use super::connection::Place;
use super::{
    short_text, short_texts, some_text, state_from_labels, time, OutsideIssue, Page, TrackerError,
};
use serde_json::Value;

pub async fn page(
    client: &mut Client,
    place: &Place,
    at: Option<&str>,
) -> Result<Page, TrackerError> {
    let path = ["api", "v4", "projects", &place.project, "issues"];
    let query = [
        ("scope", "all"),
        ("order_by", "updated_at"),
        ("sort", "desc"),
        ("per_page", "100"),
        ("page", at.unwrap_or("1")),
    ];
    let answer = client.get(&path, &query).await?;
    let Some(nodes) = answer.body.as_array() else {
        return Err(client.unexpected("the list of issues is missing"));
    };
    Ok(Page {
        issues: nodes.iter().filter_map(|node| issue(node, place)).collect(),
        pull_requests: Vec::new(),
        next: answer
            .headers
            .get("x-next-page")
            .and_then(|page| page.to_str().ok())
            .filter(|page| page.parse::<u32>().is_ok())
            .map(str::to_owned),
    })
}

fn issue(node: &Value, place: &Place) -> Option<OutsideIssue> {
    let labels = short_texts(node["labels"].as_array().into_iter().flatten());
    Some(OutsideIssue {
        key: format!("#{}", node["iid"].as_u64()?),
        title: short_text(&node["title"]),
        state: state_from_labels(node["state"] == "closed", &labels),
        // GitLab says "opened" for every open issue.
        state_name: if node["state"] == "opened" {
            "open".into()
        } else {
            short_text(&node["state"])
        },
        priority: None,
        assignee: some_text(&node["assignee"]["username"]),
        labels,
        updated_at: time(&node["updated_at"]),
        url: place.web_url(&node["web_url"]),
    })
}
