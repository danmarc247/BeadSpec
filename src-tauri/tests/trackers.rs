//! Reads the mock trackers of `scripts/trackers`. `bun run test:trackers` starts them and
//! runs these tests one after the other. They contact 127.0.0.1 only.
use beadspec_lib::trackers::{
    read_issues, Limits, OutsideLink, OutsideState, Token, TrackerConnection, TrackerError,
    TrackerErrorKind, TrackerKind, TrackerReading,
};
use serde_json::{json, Value};
use std::time::Duration;

struct Mock {
    connection: TrackerConnection,
    token: String,
}

impl Mock {
    fn all() -> Vec<Self> {
        let settings =
            std::env::var("BEADSPEC_TEST_TRACKERS").expect("run `bun run test:trackers`");
        let settings: Value = serde_json::from_str(&settings).unwrap();
        let token = settings["token"].as_str().unwrap();
        let own: Vec<TrackerConnection> = serde_json::from_value(settings["own"].clone()).unwrap();
        assert!(!own.is_empty());
        let mocks = [
            (TrackerKind::Linear, "linear", "HAR", ""),
            (TrackerKind::Jira, "jira", "HRB", "maya@harbor.example"),
            // Data Center has no account, and another version of the API.
            (TrackerKind::Jira, "jira", "HRB", ""),
            (TrackerKind::Github, "github", "harbor-example/harbor", ""),
            (TrackerKind::Gitlab, "gitlab", "harbor-example/harbor", ""),
        ];
        mocks
            .map(|(kind, name, project, account)| {
                let address = settings[name].as_str().unwrap();
                TrackerConnection {
                    kind,
                    address: address.into(),
                    project: project.into(),
                    account: account.into(),
                }
            })
            .into_iter()
            .chain(own)
            .map(|connection| {
                let address = &connection.address;
                assert!(address.starts_with("http://127.0.0.1:"), "{address}");
                Self {
                    connection,
                    token: token.into(),
                }
            })
            .collect()
    }

    async fn read(&self) -> Result<TrackerReading, TrackerError> {
        let limits = Limits {
            request_time: Duration::from_secs(2),
            ..Limits::default()
        };
        read_issues(&self.connection, &Token::new(&self.token).unwrap(), &limits).await
    }

    async fn control(&self, method: &str, path: &str, body: Value) -> Value {
        let url = format!("{}/_mock/{path}", self.connection.address);
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let request = client.request(method.parse().unwrap(), url).json(&body);
        let text = request.send().await.unwrap().text().await.unwrap();
        serde_json::from_str(&text).unwrap_or_default()
    }

    async fn reset(&self) {
        self.control("POST", "reset", json!({})).await;
    }
}

#[tokio::test]
#[ignore = "needs the mock trackers: bun run test:trackers"]
async fn reads_every_issue_of_each_tracker_and_changes_nothing() {
    for mock in Mock::all() {
        mock.reset().await;
        let kind = mock.connection.kind;
        let expected = mock.control("GET", "issues", Value::Null).await;
        let expected = expected.as_array().unwrap();
        let reading = mock.read().await.unwrap();
        assert_eq!(reading.issues.len(), expected.len(), "{kind:?}");
        assert!(!reading.capped && reading.requests > 1, "{kind:?}");

        let references = mock.connection.references().unwrap();
        for issue in expected {
            let number = &issue["number"];
            let found = reading
                .issues
                .iter()
                .find(|found| {
                    found.key.ends_with(&format!(
                        "{}{number}",
                        if found.key.starts_with('#') { '#' } else { '-' }
                    ))
                })
                .unwrap_or_else(|| panic!("{kind:?} {number}"));
            assert_eq!(found.title, issue["title"].as_str().unwrap());
            assert!(found.updated_at.ends_with('Z'), "{}", found.updated_at);
            let is_closed = matches!(
                issue["state"].as_str().unwrap(),
                "Done" | "Canceled" | "closed"
            );
            assert_eq!(
                found.state == OutsideState::Closed,
                is_closed,
                "{kind:?} {number}"
            );
            // bd stores this address in the bead.
            let url = found.url.as_deref().unwrap();
            assert_eq!(
                references.link(Some(url)),
                OutsideLink::Issue {
                    key: found.key.clone()
                }
            );
        }

        let requests = mock.control("GET", "requests", Value::Null).await;
        for request in requests.as_array().unwrap() {
            assert_eq!(
                (&request["write"], &request["authorized"]),
                (&json!(false), &json!(true))
            );
            assert_eq!(request["status"], 200);
        }
    }
}

#[tokio::test]
#[ignore = "needs the mock trackers: bun run test:trackers"]
async fn knows_what_is_in_progress_and_how_urgent_it_is() {
    for mock in Mock::all() {
        mock.reset().await;
        let (key, priority) = match mock.connection.kind {
            TrackerKind::Linear => ("HAR-42", Some(0)),
            TrackerKind::Jira => ("HRB-101", Some(2)),
            TrackerKind::Github => ("#112", None),
            TrackerKind::Gitlab => continue,
        };
        let reading = mock.read().await.unwrap();
        let issue = reading
            .issues
            .iter()
            .find(|issue| issue.key == key)
            .unwrap();
        assert_eq!(
            (issue.state, issue.priority),
            (OutsideState::InProgress, priority),
            "{key}"
        );
        assert!(
            issue.assignee.is_some() && !issue.labels.is_empty(),
            "{key}"
        );
    }
}

#[tokio::test]
#[ignore = "needs the mock trackers: bun run test:trackers"]
async fn names_each_failure() {
    for mock in Mock::all() {
        for (fault, expected) in [
            ("wrong-token", TrackerErrorKind::WrongToken),
            ("rate-limit", TrackerErrorKind::RateLimited),
            ("server-error", TrackerErrorKind::Unavailable),
            ("timeout", TrackerErrorKind::TimedOut),
            ("malformed", TrackerErrorKind::Unexpected),
        ] {
            mock.reset().await;
            mock.control("POST", "fail", json!({ "fault": fault }))
                .await;
            let error = mock.read().await.unwrap_err();
            assert_eq!(error.kind, expected, "{:?} {fault}", mock.connection.kind);
            assert!(!format!("{error:?}").contains(&mock.token));
        }
        // A short limit is waited for.
        mock.reset().await;
        mock.control("POST", "fail", json!({ "fault": "rate-limit", "times": 1 }))
            .await;
        mock.read().await.unwrap();
        mock.reset().await;
    }
}

#[tokio::test]
#[ignore = "needs the mock trackers: bun run test:trackers"]
async fn refuses_a_wrong_token_and_an_unknown_project() {
    for mut mock in Mock::all() {
        mock.reset().await;
        let token = std::mem::replace(&mut mock.token, "another-token".into());
        assert_eq!(
            mock.read().await.unwrap_err().kind,
            TrackerErrorKind::WrongToken
        );
        mock.token = token;
        mock.connection.project = match mock.connection.kind {
            TrackerKind::Linear | TrackerKind::Jira => "NOPE".into(),
            _ => "harbor-example/nope".into(),
        };
        // The Jira mock finds nothing in an unknown project, where the real one refuses.
        match mock.read().await {
            Ok(reading) => {
                assert!(mock.connection.kind == TrackerKind::Jira && reading.issues.is_empty())
            }
            Err(error) => assert_eq!(error.kind, TrackerErrorKind::NotFound),
        }
    }
}
