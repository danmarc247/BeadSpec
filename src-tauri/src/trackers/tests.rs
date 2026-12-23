//! Answers come from a small server in this process. `tests/trackers.rs` reads the full mock
//! trackers in `scripts/trackers`.
use super::*;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const SECRET: &str = "s3cret-token";

fn at(kind: TrackerKind, address: &str, project: &str) -> TrackerConnection {
    TrackerConnection {
        kind,
        address: address.into(),
        project: project.into(),
        account: String::new(),
    }
}

fn token() -> Token {
    Token::new(SECRET).unwrap()
}

fn quick() -> Limits {
    Limits {
        request_time: Duration::from_secs(5),
        total_time: Duration::from_secs(20),
        ..Limits::default()
    }
}

struct Reply {
    status: u16,
    headers: String,
    body: String,
}

fn ok(body: impl ToString) -> Reply {
    with_headers(200, "", body)
}

fn with_headers(status: u16, headers: &str, body: impl ToString) -> Reply {
    Reply {
        status,
        headers: headers.into(),
        body: body.to_string(),
    }
}

struct Server {
    address: String,
    /// The head and body of each request.
    requests: Arc<Mutex<Vec<String>>>,
}

impl Server {
    /// `answer` gets the request and its number, counted from 0. None: no answer at all.
    async fn start(answer: impl Fn(&str, usize) -> Option<Reply> + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let (log, answer) = (requests.clone(), Arc::new(answer));
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let (log, answer) = (log.clone(), answer.clone());
                tokio::spawn(async move {
                    let mut request = Vec::new();
                    let mut buffer = [0; 4096];
                    while !is_complete(&request) {
                        match stream.read(&mut buffer).await {
                            Ok(0) | Err(_) => return,
                            Ok(count) => request.extend_from_slice(&buffer[..count]),
                        }
                    }
                    let request = String::from_utf8(request).unwrap();
                    let number = {
                        let mut log = log.lock().unwrap();
                        log.push(request.clone());
                        log.len() - 1
                    };
                    let Some(reply) = answer(&request, number) else {
                        return std::future::pending().await;
                    };
                    let head = format!(
                        "HTTP/1.1 {} X\r\ncontent-length: {}\r\nconnection: close\r\n{}\r\n",
                        reply.status,
                        reply.body.len(),
                        reply.headers
                    );
                    stream.write_all(head.as_bytes()).await.ok();
                    stream.write_all(reply.body.as_bytes()).await.ok();
                    stream.shutdown().await.ok();
                });
            }
        });
        Self { address, requests }
    }

    fn requests(&self) -> Vec<String> {
        self.requests.lock().unwrap().clone()
    }
}

fn is_complete(request: &[u8]) -> bool {
    let text = String::from_utf8_lossy(request);
    let Some((head, body)) = text.split_once("\r\n\r\n") else {
        return false;
    };
    let length = head
        .lines()
        .find_map(|line| {
            line.to_lowercase()
                .strip_prefix("content-length: ")?
                .parse()
                .ok()
        })
        .unwrap_or(0);
    body.len() >= length
}

fn github_issue(number: usize) -> serde_json::Value {
    serde_json::json!({
        "number": number, "title": format!("Issue {number}"), "state": "open", "labels": [],
        "updated_at": "2026-01-01T00:00:00Z", "html_url": "https://github.com/a/b/issues/1",
    })
}

async fn read_github(server: &Server, limits: &Limits) -> Result<TrackerReading, TrackerError> {
    read_issues(
        &at(TrackerKind::Github, &server.address, "a/b"),
        &token(),
        limits,
    )
    .await
}

fn keys(reading: &TrackerReading) -> Vec<&str> {
    let issues = reading.issues.iter();
    issues.map(|issue| issue.key.as_str()).collect()
}

/// What a person sees of an error, which must never contain the credential.
async fn github_error(
    limits: Limits,
    answer: impl Fn(&str, usize) -> Option<Reply> + Send + Sync + 'static,
) -> TrackerError {
    let server = Server::start(answer).await;
    let error = read_github(&server, &limits).await.unwrap_err();
    assert!(!format!("{error:?}").contains(SECRET), "{error:?}");
    error
}

#[test]
fn refuses_addresses_that_could_leak_a_token() {
    let host = |kind, address| at(kind, address, "a/b").host().map_err(|error| error.kind);
    assert_eq!(host(TrackerKind::Github, "").unwrap(), "api.github.com");
    assert_eq!(
        host(TrackerKind::Github, "https://github.com/").unwrap(),
        "api.github.com"
    );
    assert_eq!(
        host(TrackerKind::Gitlab, "http://127.0.0.1:81").unwrap(),
        "127.0.0.1:81"
    );
    for address in [
        "http://gitlab.example",
        "http://127.0.0.1.gitlab.example",
        "ftp://gitlab.example",
        "file:///etc/passwd",
        "https://user:pass@gitlab.example",
        "https://gitlab.example?token=1",
        "https://gitlab.example/#x",
        "gitlab.example",
        "javascript:alert(1)",
    ] {
        assert_eq!(
            host(TrackerKind::Gitlab, address),
            Err(TrackerErrorKind::Invalid),
            "{address}"
        );
    }
    let linear = |address| at(TrackerKind::Linear, address, "HAR").host().is_ok();
    assert!(linear("") && linear("http://localhost:9"));
    assert!(!linear("https://linear.example"));
    assert!(at(TrackerKind::Jira, "", "HRB").host().is_err());
}

#[test]
fn an_own_github_server_gets_its_api_folder() {
    let address = |address| {
        at(TrackerKind::Github, address, "a/b")
            .normalized()
            .unwrap()
            .address
    };
    assert_eq!(
        address("https://github.example"),
        "https://github.example/api/v3"
    );
    assert_eq!(
        address("https://github.example/api/v3/"),
        "https://github.example/api/v3"
    );
    assert_eq!(
        address("https://api.harbor.ghe.example"),
        "https://api.harbor.ghe.example"
    );
}

/// People copy the address from the browser, often with the page that is open.
#[test]
fn understands_the_address_of_each_kind_of_server() {
    let address = |kind, address| {
        let project = if kind == TrackerKind::Jira {
            "HRB"
        } else {
            "a/b"
        };
        at(kind, address, project)
            .normalized()
            .map(|connection| connection.address)
            .map_err(|error| error.kind)
    };
    for (kind, text, expected) in [
        (
            TrackerKind::Github,
            "https://harbor.ghe.com",
            "https://api.harbor.ghe.com",
        ),
        (
            TrackerKind::Github,
            "https://harbor.ghe.com/harbor/web",
            "https://api.harbor.ghe.com",
        ),
        (
            TrackerKind::Github,
            "https://api.harbor.ghe.com/",
            "https://api.harbor.ghe.com",
        ),
        (
            TrackerKind::Github,
            "https://github.company.example:8443/",
            "https://github.company.example:8443/api/v3",
        ),
        (
            TrackerKind::Gitlab,
            "https://gitlab.com/harbor/web",
            "https://gitlab.com",
        ),
        (
            TrackerKind::Gitlab,
            "https://company.example/gitlab/",
            "https://company.example/gitlab",
        ),
        (
            TrackerKind::Gitlab,
            "https://company.example/gitlab/api/v4",
            "https://company.example/gitlab",
        ),
        (
            TrackerKind::Gitlab,
            "https://harbor.gitlab-dedicated.com",
            "https://harbor.gitlab-dedicated.com",
        ),
        (
            TrackerKind::Jira,
            "https://harbor.atlassian.net/jira/software/projects/HRB/boards/1",
            "https://harbor.atlassian.net",
        ),
        (
            TrackerKind::Jira,
            "https://company.example:8443/jira/",
            "https://company.example:8443/jira",
        ),
    ] {
        assert_eq!(address(kind, text).unwrap(), expected, "{text}");
    }
    // GitHub Enterprise Server has no folder, so this is a page and not the server.
    assert_eq!(
        address(
            TrackerKind::Github,
            "https://github.company.example/harbor/web"
        ),
        Err(TrackerErrorKind::Invalid)
    );
    // Tokens with scopes use this address. Its answers do not lead to the pages of the issues.
    assert_eq!(
        address(TrackerKind::Jira, "https://api.atlassian.com/ex/jira/1234"),
        Err(TrackerErrorKind::Invalid)
    );
}

#[tokio::test]
async fn asks_own_servers_at_the_right_address() {
    for (kind, folder, project, expected) in [
        (
            TrackerKind::Gitlab,
            "/gitlab/",
            "harbor/apps/web",
            "GET /gitlab/api/v4/projects/harbor%2Fapps%2Fweb/issues?",
        ),
        (
            TrackerKind::Gitlab,
            "",
            "harbor/web",
            "GET /api/v4/projects/harbor%2Fweb/issues?",
        ),
        (
            TrackerKind::Github,
            "/api/v3",
            "harbor/web",
            "GET /api/v3/repos/harbor/web/issues?",
        ),
        (
            TrackerKind::Jira,
            "/jira",
            "HRB",
            "GET /jira/rest/api/2/search?",
        ),
    ] {
        let server = Server::start(move |_, _| {
            Some(ok(if kind == TrackerKind::Jira {
                r#"{"issues": [], "total": 0}"#
            } else {
                "[]"
            }))
        })
        .await;
        let connection = at(kind, &format!("{}{folder}", server.address), project);
        read_issues(&connection, &token(), &quick()).await.unwrap();
        let request = &server.requests()[0];
        assert!(request.starts_with(expected), "{request}");
        let header = match kind {
            TrackerKind::Gitlab => format!("private-token: {SECRET}"),
            _ => format!("authorization: Bearer {SECRET}"),
        };
        assert!(request.contains(&header), "{request}");
    }
}

/// Asks the settings only. With `read_issues`, a mistake here would contact Atlassian.
#[test]
fn jira_cloud_needs_the_email_address_before_anything_is_sent() {
    let mut connection = at(TrackerKind::Jira, "https://harbor.atlassian.net", "HRB");
    let error = connection.check().unwrap().check_account().unwrap_err();
    assert_eq!(error.kind, TrackerErrorKind::Invalid);
    assert!(error.message.contains("email address"), "{}", error.message);
    connection.account = "maya@harbor.example".into();
    assert!(connection.check().unwrap().check_account().is_ok());
    let own = at(TrackerKind::Jira, "https://jira.company.example", "HRB");
    assert!(own.check().unwrap().check_account().is_ok());
}

#[tokio::test]
async fn names_a_token_that_the_organisation_did_not_approve() {
    let error = github_error(quick(), |_, _| {
        Some(with_headers(
            403,
            "x-github-sso: required; url=https://github.com/orgs/harbor/sso\r\n",
            "{}",
        ))
    })
    .await;
    assert_eq!(error.kind, TrackerErrorKind::NoAccess);
    assert!(
        error.message.contains("single sign-on"),
        "{}",
        error.message
    );
}

#[test]
fn refuses_project_names_that_could_change_the_request() {
    let is_valid = |kind, project| at(kind, "https://x.example", project).normalized().is_ok();
    assert!(is_valid(TrackerKind::Jira, "hrb"));
    assert!(is_valid(TrackerKind::Gitlab, "group/sub/name"));
    for project in ["", "HRB\" OR project = \"X", "1AB", "A B", "Ä"] {
        assert!(!is_valid(TrackerKind::Jira, project), "{project}");
    }
    for project in [
        "", "a", "a/b/c", "a/..", "../b", "a/b?x=1", "a/b#1", "a b/c", "a//",
    ] {
        assert!(!is_valid(TrackerKind::Github, project), "{project}");
    }
}

#[test]
fn finds_the_issue_that_a_reference_means() {
    let link = |connection: &TrackerConnection, text: &str| match connection
        .references()
        .unwrap()
        .link(Some(text))
    {
        OutsideLink::Issue { key } => key,
        OutsideLink::Elsewhere => "elsewhere".into(),
        OutsideLink::None => "none".into(),
    };
    let linear = at(TrackerKind::Linear, "", "HAR");
    let jira = at(TrackerKind::Jira, "https://example.com/jira", "HRB");
    let github = at(TrackerKind::Github, "", "Harbor-Example/harbor");
    let enterprise = at(TrackerKind::Github, "https://github.example/api/v3", "o/r");
    let gitlab = at(TrackerKind::Gitlab, "https://gitlab.example/git", "g/s/p");
    let tunnel = at(TrackerKind::Gitlab, "https://localhost:8443", "g/p");
    for (connection, text, expected) in [
        (
            &linear,
            "https://linear.app/harbor/issue/HAR-42/some-title",
            "HAR-42",
        ),
        (&linear, "HAR-42", "HAR-42"),
        (&linear, "linear:har-42", "HAR-42"),
        (
            &linear,
            "https://linear.app/harbor/issue/OPS-42",
            "elsewhere",
        ),
        (
            &linear,
            "https://linear.app.evil.example/harbor/issue/HAR-42",
            "elsewhere",
        ),
        (
            &linear,
            "http://linear.app/harbor/issue/HAR-42",
            "elsewhere",
        ),
        (&linear, "HAR-", "elsewhere"),
        (&linear, " ", "none"),
        (&jira, "https://example.com/jira/browse/HRB-101", "HRB-101"),
        (&jira, "jira-HRB-101", "HRB-101"),
        (&jira, "gh-9", "elsewhere"),
        (
            &github,
            "https://github.com/harbor-example/Harbor/issues/112",
            "#112",
        ),
        (
            &github,
            "https://github.com/harbor-example/harbor/pull/112",
            "elsewhere",
        ),
        (
            &github,
            "https://github.com/other/harbor/issues/112",
            "elsewhere",
        ),
        (&github, "gh-112", "#112"),
        (&github, "#112", "#112"),
        (&github, "harbor-example/harbor#112", "#112"),
        (&github, "other/harbor#112", "elsewhere"),
        (&github, "112", "elsewhere"),
        (&enterprise, "https://github.example/o/r/issues/7", "#7"),
        (&enterprise, "https://github.com/o/r/issues/7", "elsewhere"),
        (
            &gitlab,
            "https://gitlab.example/git/g/s/p/-/issues/21",
            "#21",
        ),
        (
            &gitlab,
            "https://gitlab.example/git/g/s/p/-/work_items/21",
            "#21",
        ),
        (
            &gitlab,
            "https://gitlab.example/git/x/g/s/p/-/issues/21",
            "elsewhere",
        ),
        (&gitlab, "gl-21", "#21"),
        (&gitlab, "gh-21", "elsewhere"),
        (
            &gitlab,
            "https://gitlab.example/gitg/s/p/-/issues/21",
            "elsewhere",
        ),
        (&tunnel, "https://localhost:8443/g/p/-/issues/21", "#21"),
        (
            &tunnel,
            "https://localhost:8443/x/g/p/-/issues/21",
            "elsewhere",
        ),
    ] {
        assert_eq!(link(connection, text), expected, "{text}");
    }
    assert_eq!(linear.references().unwrap().link(None), OutsideLink::None);
}

#[test]
fn a_token_belongs_to_its_address_and_never_shows() {
    let credentials = TrackerCredentials::default();
    let gitlab = at(TrackerKind::Gitlab, "", "a/b");
    credentials.save(&gitlab, token()).unwrap();
    let has =
        |connection: &TrackerConnection| credentials.find(connection, |_| None).unwrap().is_some();
    assert!(has(&gitlab));
    assert!(has(&at(
        TrackerKind::Gitlab,
        "https://gitlab.com/",
        "a/other"
    )));
    assert!(!has(&at(
        TrackerKind::Gitlab,
        "https://gitlab.example",
        "a/b"
    )));
    credentials.forget(&gitlab).unwrap();
    assert!(!has(&gitlab));

    let error = credentials.require(&gitlab, |_| None).unwrap_err();
    assert_eq!(error.kind, TrackerErrorKind::NoToken);
    assert!(!format!("{:?}", token()).contains(SECRET));
    for bad in ["", "  ", "two words", "line\nbreak", "ümlaut"] {
        let error = Token::new(bad).unwrap_err();
        assert!(bad.trim().is_empty() || !error.message.contains(bad));
    }
}

#[tokio::test]
async fn reads_thousands_of_issues_and_says_when_there_are_more() {
    let server = Server::start(|request, _| {
        let page: usize = request.split_once("&page=").map_or(1, |(_, rest)| {
            rest.split([' ', '&']).next().unwrap().parse().unwrap()
        });
        let body: Vec<_> = (0..100)
            .map(|i| github_issue((page - 1) * 100 + i + 1))
            .collect();
        // The address of the next page is on another host, and must not be followed.
        let link = format!(
            "link: <https://evil.example/x?page={}>; rel=\"next\"\r\n",
            page + 1
        );
        Some(with_headers(
            200,
            if page < 60 { &link } else { "" },
            serde_json::json!(body),
        ))
    })
    .await;
    let reading = read_github(&server, &quick()).await.unwrap();
    assert_eq!(
        (reading.issues.len(), reading.capped, reading.requests),
        (6000, false, 61)
    );

    let limits = Limits {
        max_issues: 250,
        ..quick()
    };
    let reading = read_github(&server, &limits).await.unwrap();
    assert_eq!(
        (reading.issues.len(), reading.capped, reading.requests),
        (250, true, 3)
    );
}

#[tokio::test]
async fn leaves_out_pull_requests_and_links_to_other_places() {
    let server = Server::start(|_, _| {
        let mut pull = github_issue(2);
        pull["pull_request"] = serde_json::json!({});
        let mut odd = github_issue(3);
        odd["title"] = "x".repeat(2000).into();
        odd["html_url"] = "javascript:alert(1)".into();
        Some(ok(serde_json::json!([
            github_issue(1),
            pull,
            odd,
            github_issue(1),
            "nonsense"
        ])))
    })
    .await;
    let reading = read_github(&server, &quick()).await.unwrap();
    assert_eq!(keys(&reading), ["#1", "#3"]);
    assert_eq!(reading.pull_requests, ["#2"]);
    assert_eq!(reading.issues[1].title.len(), 500);
    // This server is not github.com, so neither address belongs to it.
    assert!(reading.issues.iter().all(|issue| issue.url.is_none()));
}

#[tokio::test]
async fn sends_the_credential_in_the_header_only() {
    let server = Server::start(|_, _| Some(ok("{\"issues\": [], \"isLast\": true}"))).await;
    let mut connection = at(TrackerKind::Jira, &server.address, "HRB");
    connection.account = "maya@harbor.example".into();
    read_issues(&connection, &token(), &quick()).await.unwrap();
    let request = &server.requests()[0];
    assert!(
        request.starts_with("GET /rest/api/3/search/jql?jql=project"),
        "{request}"
    );
    assert!(request.contains("authorization: Basic bWF5YUBoYXJib3IuZXhhbXBsZTpzM2NyZXQtdG9rZW4="));
    assert!(!request.contains(SECRET) && !request.lines().next().unwrap().contains("maya"));
}

#[tokio::test]
async fn waits_for_a_short_rate_limit_and_reports_a_long_one() {
    let server = Server::start(|_, number| {
        Some(match number {
            0 => with_headers(429, "retry-after: 1\r\n", "{}"),
            _ => ok("[]"),
        })
    })
    .await;
    assert_eq!(read_github(&server, &quick()).await.unwrap().requests, 2);

    let error = github_error(quick(), |_, _| {
        Some(with_headers(403, "retry-after: 900\r\n", "{}"))
    })
    .await;
    assert_eq!(
        (error.kind, error.retry_after_seconds),
        (TrackerErrorKind::RateLimited, Some(900))
    );

    // Without a limit in sight it gives up instead of asking again and again.
    let limits = Limits {
        longest_wait: Duration::from_secs(1),
        ..quick()
    };
    let error = github_error(limits, |_, _| {
        Some(with_headers(429, "retry-after: 0\r\n", "{}"))
    })
    .await;
    assert_eq!(error.kind, TrackerErrorKind::RateLimited);
}

#[tokio::test]
async fn names_what_went_wrong_without_repeating_the_answer() {
    let echo = format!("{{\"message\": \"bad credential {SECRET}\"}}");
    for (status, kind) in [
        (301, TrackerErrorKind::NotFound),
        (401, TrackerErrorKind::WrongToken),
        (403, TrackerErrorKind::NoAccess),
        (404, TrackerErrorKind::NotFound),
        (418, TrackerErrorKind::Unexpected),
        (503, TrackerErrorKind::Unavailable),
    ] {
        let echo = echo.clone();
        let error = github_error(quick(), move |_, _| {
            Some(with_headers(
                status,
                "location: https://evil.example/\r\n",
                &echo,
            ))
        })
        .await;
        assert_eq!(error.kind, kind, "{status}");
    }
    let page = format!("<html>{SECRET}</html>");
    let error = github_error(quick(), move |_, _| Some(ok(&page))).await;
    assert_eq!(error.kind, TrackerErrorKind::Unexpected);
}

#[tokio::test]
async fn stops_at_its_limits() {
    let limits = Limits {
        request_time: Duration::from_millis(200),
        ..quick()
    };
    assert_eq!(
        github_error(limits, |_, _| None).await.kind,
        TrackerErrorKind::TimedOut
    );

    let limits = Limits {
        max_answer_bytes: 1000,
        ..quick()
    };
    let error = github_error(limits, |_, _| Some(ok("x".repeat(1001)))).await;
    assert_eq!(error.kind, TrackerErrorKind::TooLarge);

    // The same next page for ever.
    let error = github_error(quick(), |_, _| {
        Some(with_headers(
            200,
            "link: <http://x/?page=2>; rel=\"next\"\r\n",
            "[]",
        ))
    })
    .await;
    assert_eq!(error.kind, TrackerErrorKind::Unexpected);
}

#[tokio::test]
async fn says_that_a_tracker_cannot_be_reached() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    drop(listener);
    let error = read_issues(
        &at(TrackerKind::Gitlab, &address, "a/b"),
        &token(),
        &quick(),
    )
    .await
    .unwrap_err();
    assert_eq!(error.kind, TrackerErrorKind::Offline);
}

#[tokio::test]
async fn reads_archived_linear_issues_but_not_deleted_ones() {
    let server = Server::start(|request, _| {
        Some(ok(if request.contains("query Team") {
            r#"{"data":{"teams":{"nodes":[{"id":"t","key":"HAR"}]}}}"#
        } else {
            r#"{"data":{"issues":{"nodes":[{"identifier":"HAR-1"},{"identifier":"HAR-2","trashed":true}],"pageInfo":{"hasNextPage":false}}}}"#
        }))
    })
    .await;
    let connection = at(TrackerKind::Linear, &server.address, "HAR");
    let reading = read_issues(&connection, &token(), &quick()).await.unwrap();
    assert_eq!(keys(&reading), ["HAR-1"]);
    let request = &server.requests()[1];
    assert!(request.contains("includeArchived: true") && request.contains("trashed"));
}

#[tokio::test]
async fn does_not_take_a_part_of_an_answer_for_the_whole() {
    let server = Server::start(|request, _| {
        Some(ok(if request.contains("query Team") {
            r#"{"data":{"teams":{"nodes":[{"id":"t","key":"HAR"}]}}}"#
        } else {
            r#"{"errors":[{"message":"s3cret-token"}],"data":{"issues":{"nodes":[null],"pageInfo":{"hasNextPage":false}}}}"#
        }))
    })
    .await;
    let connection = at(TrackerKind::Linear, &server.address, "HAR");
    let error = read_issues(&connection, &token(), &quick())
        .await
        .unwrap_err();
    assert_eq!(error.kind, TrackerErrorKind::Unexpected);
    assert!(!format!("{error:?}").contains(SECRET));
}

/// Jira answers a search with a refused token as if nobody had signed in: with no issues.
#[tokio::test]
async fn an_empty_answer_of_jira_can_mean_a_wrong_token() {
    let server = Server::start(|_, _| {
        Some(with_headers(
            200,
            "x-seraph-loginreason: AUTHENTICATED_FAILED\r\n",
            r#"{"issues": []}"#,
        ))
    })
    .await;
    let connection = at(TrackerKind::Jira, &server.address, "HRB");
    let error = read_issues(&connection, &token(), &quick())
        .await
        .unwrap_err();
    assert_eq!(error.kind, TrackerErrorKind::WrongToken);
}

/// Jira still finds a renamed project by its old key, but its issues have the new one.
#[tokio::test]
async fn issues_of_a_renamed_jira_project_keep_the_key_of_the_settings() {
    let server = Server::start(|_, _| {
        Some(ok(
            r#"{"issues": [{"key": "NEW-7", "fields": {}}, {"key": "<b>", "fields": {}}]}"#,
        ))
    })
    .await;
    let connection = at(TrackerKind::Jira, &server.address, "HRB");
    let reading = read_issues(&connection, &token(), &quick()).await.unwrap();
    assert_eq!(keys(&reading), ["HRB-7"]);
}

/// A changed issue moves to the first page, which may have been read already.
#[tokio::test]
async fn finds_an_issue_that_changed_while_the_pages_were_read() {
    let server = Server::start(|_, number| {
        let next = "link: <https://api.github.com/x?page=2>; rel=\"next\"\r\n";
        Some(match number {
            0 => with_headers(200, next, serde_json::json!([github_issue(1)])),
            1 => ok(serde_json::json!([github_issue(2)])),
            _ => {
                let mut changed = github_issue(1);
                changed["title"] = "Changed".into();
                let issues = serde_json::json!([github_issue(3), changed]);
                with_headers(200, next, issues)
            }
        })
    })
    .await;
    let reading = read_github(&server, &quick()).await.unwrap();
    assert_eq!(keys(&reading), ["#1", "#2", "#3"]);
    assert_eq!(reading.issues[0].title, "Changed");
    assert_eq!(reading.requests, 3);
}

#[tokio::test]
async fn a_forgotten_token_is_not_used_any_more() {
    let server = Server::start(|_, _| None).await;
    let credentials = Arc::new(TrackerCredentials::default());
    let github = |project| at(TrackerKind::Github, &server.address, project);
    credentials.save(&github("a/b"), token()).unwrap();
    let start = |project| {
        let (credentials, connection) = (credentials.clone(), github(project));
        tokio::spawn(async move { credentials.read(&connection, |_| None, &quick()).await })
    };
    let (one, other) = (start("a/b"), start("a/c"));
    while server.requests().len() < 2 {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    credentials.stop(&github("a/b")).unwrap();
    assert_eq!(
        one.await.unwrap().unwrap_err().kind,
        TrackerErrorKind::Stopped
    );
    assert!(!other.is_finished());
    // Both projects use the same token.
    credentials.forget(&github("a/b")).unwrap();
    assert_eq!(
        other.await.unwrap().unwrap_err().kind,
        TrackerErrorKind::Stopped
    );
}
