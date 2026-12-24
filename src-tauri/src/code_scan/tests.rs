use super::comments::parse;
use super::import::{new_issue, with_issues};
use super::sarif::{read, ProjectPlace};
use super::*;
use crate::bd::snapshot::IssueSnapshot;
use serde_json::{json, Value};

fn place() -> ProjectPlace {
    ProjectPlace {
        root: "/work/harbor".into(),
        in_repository: String::new(),
    }
}

fn sarif(run: Value) -> Findings {
    let log = json!({"version": "2.1.0", "runs": [run]});
    read(log.to_string().as_bytes(), &place()).unwrap()
}

fn result(rule: &str, message: &str, uri: &str, line: u32) -> Value {
    json!({"ruleId": rule, "message": {"text": message}, "locations": [{"physicalLocation":
        {"artifactLocation": {"uri": uri}, "region": {"startLine": line}}}]})
}

fn scan(results: Value) -> Vec<CodeFinding> {
    sarif(json!({"tool": {"driver": {"name": "Scanner"}}, "results": results}))
        .with_keys()
        .0
}

fn file_of(uri: &str, run: Value, place: &ProjectPlace) -> Option<String> {
    let mut run = run;
    run["tool"] = json!({"driver": {"name": "Scanner"}});
    if run["results"].is_null() {
        run["results"] = json!([result("r", "m", uri, 1)]);
    }
    let log = json!({"runs": [run]}).to_string();
    let findings = read(log.as_bytes(), place).unwrap();
    findings.found.into_iter().next().unwrap().finding.file
}

/// Shaped like the output of CodeQL: rules in an extension, a score, links in the message.
#[test]
fn reads_rules_severity_and_messages() {
    let findings = sarif(json!({
        "tool": {
            "driver": {"name": "CodeQL", "rules": []},
            "extensions": [{"name": "codeql/javascript-queries", "rules": [{
                "id": "js/sql-injection",
                "shortDescription": {"text": "Database query built from user-controlled sources"},
                "helpUri": "https://codeql.github.com/js-sql-injection",
                "defaultConfiguration": {"level": "error"},
                "properties": {"security-severity": "8.8"}
            }]}]
        },
        "results": [{
            "ruleId": "js/sql-injection",
            "rule": {"id": "js/sql-injection", "index": 0, "toolComponent": {"index": 0}},
            "message": {"text": "This query depends on a [user-provided value](1)."},
            "locations": [{"physicalLocation": {
                "artifactLocation": {"uri": "src/db%20tools/query.ts", "uriBaseId": "%SRCROOT%"},
                "region": {"startLine": 12, "snippet": {"text": "  db.run(text)\n"}}
            }}],
            "partialFingerprints": {"primaryLocationLineHash": "39fa2ee980eb94b0:1"}
        }]
    }));
    assert_eq!(findings.tools, ["CodeQL"]);
    let found = &findings.found[0].finding;
    assert_eq!(
        found.message,
        "This query depends on a user-provided value."
    );
    assert_eq!(found.file.as_deref(), Some("src/db tools/query.ts"));
    assert_eq!(
        (found.line, found.level, found.priority),
        (Some(12), FindingLevel::Error, 1)
    );
    assert_eq!(found.code.as_deref(), Some("db.run(text)"));
    assert_eq!(
        found.rule_text.as_deref(),
        Some("Database query built from user-controlled sources")
    );
}

#[test]
fn reads_shared_messages_and_levels_of_the_rule() {
    let findings = sarif(json!({
        "tool": {"driver": {"name": "Lint", "rules": [
            {"id": "CA1", "messageStrings": {"unused": {"text": "'{0}' is never used in {1}"}},
             "defaultConfiguration": {"level": "note"}}
        ]}},
        "results": [
            {"ruleId": "CA1/2", "message": {"id": "unused", "arguments": ["pier", "main"]}},
            {"ruleIndex": 0, "ruleId": null, "level": "error", "message": {"text": "Own text"}},
            {"message": {}}
        ]
    }));
    let found: Vec<_> = findings.found.iter().map(|f| &f.finding).collect();
    assert_eq!(found[0].message, "'pier' is never used in main");
    assert_eq!(found[0].level, FindingLevel::Note);
    assert_eq!((found[1].rule.as_str(), found[1].priority), ("CA1", 1));
    assert_eq!(found[1].file, None);
    assert_eq!(found[2].level, FindingLevel::Warning);
}

#[test]
fn leaves_out_what_needs_no_work() {
    let mut results = vec![result("r", "open", "a.ts", 1); 6];
    results[0]["kind"] = json!("pass");
    results[1]["baselineState"] = json!("absent");
    results[2]["suppressions"] = json!([{"kind": "inSource"}]);
    results[3]["suppressions"] = json!([{"kind": "external", "status": "rejected"}]);
    results[4]["baselineState"] = json!("unchanged");
    let findings = sarif(json!({"tool": {"driver": {"name": "S"}}, "results": results}));
    assert_eq!((findings.found.len(), findings.settled), (3, 3));
}

#[test]
fn finds_the_file_in_the_project() {
    let here = place();
    let none = json!({});
    let file = |uri: &str| file_of(uri, none.clone(), &here).unwrap();
    assert_eq!(file("file:///work/harbor/src/a.ts"), "src/a.ts");
    assert_eq!(file("./src/x/../a.ts"), "src/a.ts");
    // Not below the project, although it starts with the same letters.
    assert_eq!(
        file("file:///work/harbor-old/a.ts"),
        "/work/harbor-old/a.ts"
    );
    // Written on another computer, which says where the sources were.
    let ci = json!({"originalUriBaseIds": {"SRC": {"uri": "file:///home/runner/work/harbor/"}}});
    assert_eq!(
        file_of("file:///home/runner/work/harbor/src/a.ts", ci, &here).unwrap(),
        "src/a.ts"
    );
    let listed = json!({
        "artifacts": [{"location": {"uri": "src/b.ts"}}],
        "results": [{"message": {"text": "m"}, "locations":
            [{"physicalLocation": {"artifactLocation": {"index": 0}}}]}]
    });
    assert_eq!(file_of("", listed, &here).unwrap(), "src/b.ts");

    // A path can start at a folder that has a name, which can start at another one.
    let named = |base: &str| {
        let run = json!({
            "originalUriBaseIds": {
                "ROOT": {"uri": "file:///home/runner/work/harbor/"},
                "WEB": {"uri": "apps/web/", "uriBaseId": "ROOT"},
                "HERE": {"uri": "file:///work/harbor/lib/"},
                "DISK": {"uri": "file:///"},
                "LOOP": {"uri": "x/", "uriBaseId": "LOOP"},
            },
            "results": [{"message": {"text": "m"}, "locations":
                [{"physicalLocation": {"artifactLocation": {"uri": "a.ts", "uriBaseId": base}}}]}]
        });
        file_of("", run, &here).unwrap()
    };
    assert_eq!(named("ROOT"), "a.ts");
    assert_eq!(named("WEB"), "apps/web/a.ts");
    assert_eq!(named("HERE"), "lib/a.ts");
    assert_eq!(named("DISK"), "a.ts");
    assert_eq!(named("%SRCROOT%"), "a.ts");
    assert!(named("LOOP").ends_with("a.ts"));

    let windows = ProjectPlace {
        root: r"C:\Work\Harbor".into(),
        in_repository: String::new(),
    };
    let path = "file:///c:/work/harbor/src/A.ts";
    assert_eq!(file_of(path, none.clone(), &windows).unwrap(), "src/A.ts");
    // The scanner started in the repository, the project is one of its folders.
    let part = ProjectPlace {
        root: "/work/all/apps/web".into(),
        in_repository: "apps/web/".into(),
    };
    assert_eq!(file_of("apps/web/a.ts", none, &part).unwrap(), "a.ts");
}

#[test]
fn says_what_is_wrong_with_a_file() {
    let error = |text: &str| read(text.as_bytes(), &place()).unwrap_err();
    assert!(error("{\"runs\": [").contains("not complete"));
    assert!(error("hello").contains("not JSON"));
    assert!(error("{\"issues\": []}").contains("not a SARIF file"));
    assert!(error("[1, 2]").contains("not a SARIF file"));
    let failed = json!({"runs": [{"tool": {"driver": {"name": "S"}}, "results": null}]});
    let text = format!("\u{feff}{failed}");
    assert_eq!(read(text.as_bytes(), &place()).unwrap().found, []);
}

#[test]
fn a_key_stays_when_lines_move() {
    let before = scan(json!([
        result("unused", "'a' declared on line 3 is unused", "a.ts", 3),
        result("unused", "'b' declared on line 9 is unused", "a.ts", 9),
        result("unused", "'b' declared on line 9 is unused", "b.ts", 9),
    ]));
    let after = scan(json!([
        result("unused", "'b' declared on line 30 is unused", "a.ts", 30),
        result("unused", "'b' declared on line 9 is unused", "b.ts", 9),
        result("unused", "'a' declared on line 24 is unused", "a.ts", 24),
    ]));
    let keys = |findings: &[CodeFinding]| {
        let keys = findings.iter().map(|finding| finding.key.clone());
        keys.collect::<Vec<_>>()
    };
    assert_eq!(keys(&before), keys(&after));
    let different: std::collections::HashSet<_> = keys(&before).into_iter().collect();
    assert_eq!(different.len(), 3);
}

#[test]
fn equal_findings_in_one_file_are_kept_apart() {
    let mut twice = vec![
        result("r", "Same", "a.ts", 1),
        result("r", "Same", "a.ts", 8),
    ];
    for same in &mut twice {
        // What Semgrep writes without an account.
        same["fingerprints"] = json!({"matchBasedId/v1": "requires login"});
    }
    let found = scan(json!(twice));
    assert_ne!(found[0].key, found[1].key);
}

fn comments(lines: &[(&str, &str)]) -> Vec<(String, String)> {
    let output: String = lines
        .iter()
        .map(|(file, code)| format!("{file}\x007\x00{code}\n"))
        .collect();
    let found = parse(&output, false).found.into_iter();
    found
        .map(|found| (found.finding.rule, found.finding.message))
        .collect()
}

#[test]
fn reads_comments_of_many_languages() {
    for (file, code, tag, text) in [
        (
            "a.ts",
            "  // TODO: check the tide",
            "TODO",
            "check the tide",
        ),
        (
            "a.rs",
            "let x = 1; // FIXME(ann): wrong unit",
            "FIXME",
            "wrong unit",
        ),
        (
            "a.py",
            "x = 1  # TODO check the tide",
            "TODO",
            "check the tide",
        ),
        ("a.css", "/* TODO: darker */", "TODO", "darker"),
        ("a.java", " * @TODO - rename", "TODO", "rename"),
        (
            "a.html",
            "<!-- TODO: add a title -->",
            "TODO",
            "add a title",
        ),
        ("a.sql", "-- FIXME index", "FIXME", "index"),
        ("a.go", "// see above, TODO: faster", "TODO", "faster"),
        (
            "a.c",
            "   TODO: second line of a comment",
            "TODO",
            "second line of a comment",
        ),
        ("Makefile", "# TODO: clean", "TODO", "clean"),
        ("a.ts", "// TODO", "TODO", "TODO without a text"),
        ("a.ts", "// TODO: Größe prüfen", "TODO", "Größe prüfen"),
    ] {
        assert_eq!(
            comments(&[(file, code)]),
            [(tag.to_owned(), text.to_owned())],
            "{file}: {code}"
        );
    }
}

#[test]
fn leaves_out_text_that_is_no_comment() {
    let long = format!("// TODO: {}", "x".repeat(2_000));
    for (file, code) in [
        ("a.ts", "const label = \"TODO: write\""),
        ("a.ts", "const states = { TODO: 1 }"),
        ("a.ts", "open('https://example.com/TODO')"),
        ("a.ts", "// The column TODO holds new work"),
        ("a.md", "# TODO"),
        ("a.json", "{\"text\": \"// TODO: x\"}"),
        ("a.min.js", long.as_str()),
    ] {
        assert_eq!(comments(&[(file, code)]), [], "{file}: {code}");
    }
}

#[test]
fn a_cut_answer_loses_its_last_line_only() {
    let output = "a.ts\x001\x00// TODO: one\na.ts\x002\x00// TODO: tw";
    assert_eq!(parse(output, true).found.len(), 1);
    assert_eq!(parse(output, false).found.len(), 2);
}

#[test]
fn an_issue_has_the_place_the_code_and_the_rule() {
    let mut finding = scan(json!([result(
        "no-eval",
        "Do not use `eval`.",
        "src/a (1).ts",
        4
    )]))
    .remove(0);
    finding.code = Some("eval(`${x}`)".into());
    finding.help_url = Some("https://example.com/no-eval".into());
    let web = WebPlace::new("ann/harbor", "0123abc", "apps/web/");
    let issue = new_issue(&finding, &["repo:harbor".into()], Some(&web));
    assert_eq!(issue.title, "Do not use `eval` (a (1).ts)");
    assert_eq!((issue.issue_type.as_str(), issue.priority), ("bug", 2));
    assert_eq!(
        issue.description.unwrap(),
        "Do not use `eval`.\n\n\
         [`src/a (1).ts:4`](https://github.com/ann/harbor/blob/0123abc/apps/web/src/a%20%281%29.ts#L4)\n\n\
         ```\neval(`${x}`)\n```\n\n\
         Scanner: `no-eval`. [About this rule](<https://example.com/no-eval>)"
    );
    let without = new_issue(&finding, &[], None).description.unwrap();
    assert!(without.contains("\n\n`src/a (1).ts:4`\n\n"), "{without}");
}

#[test]
fn a_finding_keeps_its_issue_until_that_is_deleted() {
    let found = scan(json!([
        result("r", "one", "a.ts", 1),
        result("r", "two", "a.ts", 2),
        result("r", "three", "a.ts", 3),
    ]));
    let issue = |id: &str, status: &str, key: &str| json!({"id": id, "title": id, "status": status, "metadata": {"code_finding": key}});
    let snapshot = IssueSnapshot::from_values(&[
        issue("B-1", "closed", &found[0].key),
        issue("B-2", "deleted", &found[1].key),
    ]);
    let issues: Vec<_> = with_issues(found, &snapshot)
        .into_iter()
        .map(|found| found.issue.map(|issue| (issue.id, issue.status)))
        .collect();
    assert_eq!(issues, [Some(("B-1".into(), "closed".into())), None, None]);
}

#[cfg(unix)]
mod with_programs {
    use super::super::import::{import, FindingOutcome, MAX_PER_CALL};
    use super::*;
    use crate::bd::fake::FakeBd;
    use crate::traceability::Workspace;

    fn git(folder: &std::path::Path, args: &[&str]) {
        let status = std::process::Command::new("git")
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
            .args(args)
            .current_dir(folder)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success(), "git {args:?}");
    }

    async fn todos(folder: &std::path::Path) -> Vec<(String, Option<u32>)> {
        let workspace = Workspace::open(folder.to_str().unwrap()).unwrap();
        let found = comments::read(&workspace).await.unwrap().with_keys().0;
        found
            .into_iter()
            .map(|finding| (finding.file.unwrap(), finding.line))
            .collect()
    }

    #[tokio::test]
    async fn finds_comments_with_and_without_a_repository() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path();
        std::fs::create_dir(path.join("src")).unwrap();
        assert_eq!(todos(path).await, []);
        std::fs::write(path.join("src/a b.ts"), "let a\n// TODO: one\n").unwrap();
        std::fs::write(path.join("out.ts"), "// FIXME: ignored\n").unwrap();
        std::fs::write(path.join(".gitignore"), "out.ts\n").unwrap();
        let found = [("src/a b.ts".to_owned(), Some(2))];
        git(path, &["init", "-q", "-b", "main"]);
        // Not added yet.
        assert_eq!(todos(path).await, found);
        git(path, &["add", "."]);
        git(path, &["commit", "-q", "-m", "one"]);
        assert_eq!(todos(path).await, found);
        // From a folder inside the repository.
        let inside = [("a b.ts".to_owned(), Some(2))];
        assert_eq!(todos(&path.join("src")).await, inside);
    }

    #[tokio::test]
    async fn links_to_github_only_what_is_there() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path();
        git(path, &["init", "-q", "-b", "main"]);
        git(path, &["commit", "-q", "--allow-empty", "-m", "one"]);
        let address = "https://github.com/ann/harbor.git";
        git(path, &["remote", "add", "origin", address]);
        let workspace = Workspace::open(path.to_str().unwrap()).unwrap();
        assert_eq!(WebPlace::of(&workspace).await, None);
        git(path, &["update-ref", "refs/remotes/origin/main", "HEAD"]);
        let web = WebPlace::of(&workspace).await.unwrap();
        let link = web.link("a.ts", Some(3));
        assert!(
            link.starts_with("https://github.com/ann/harbor/blob/") && link.ends_with("/a.ts#L3"),
            "{link}"
        );
    }

    #[tokio::test]
    async fn importing_twice_creates_nothing_twice() {
        let found = scan(json!([
            result("r", "one", "a.ts", 1),
            result("r", "two", "a.ts", 2)
        ]));
        let bd = FakeBd::new();
        bd.answer(
            "list",
            &json!([{"id": "B-1", "title": "one", "status": "open", "issue_type": "bug",
                "priority": 2, "created_at": "2026-12-24T10:00:00Z",
                "metadata": {"code_finding": found[0].key}}]),
        );
        bd.answer("create", &json!({"id": "B-2"}));
        let source = bd.connect().await;
        // The second finding is in the request twice.
        let wanted = [found[0].clone(), found[1].clone(), found[1].clone()];
        let results = import(&source, &wanted, &["repo:harbor".into()], None)
            .await
            .unwrap();
        let outcomes: Vec<_> = results.into_iter().map(|result| result.outcome).collect();
        assert_eq!(
            outcomes,
            [
                FindingOutcome::Exists { id: "B-1".into() },
                FindingOutcome::Created { id: "B-2".into() },
                FindingOutcome::Exists { id: "B-2".into() },
            ]
        );
        assert_eq!(bd.count("create"), 1);
        let calls = bd.calls().join("\n");
        assert!(calls.contains("--labels=repo:harbor"), "{calls}");
        assert!(
            calls.contains(&format!(
                "--metadata={{\"code_finding\":\"{}\"}}",
                found[1].key
            )),
            "{calls}"
        );

        bd.fail("create", "database is read only");
        let other = scan(json!([result("r", "three", "a.ts", 1)]));
        let results = import(&source, &other, &[], None).await.unwrap();
        assert!(matches!(
            &results[0].outcome,
            FindingOutcome::Failed { error } if error.contains("read only")
        ));
        let many = vec![other[0].clone(); MAX_PER_CALL + 1];
        assert!(import(&source, &many, &[], None).await.is_err());
    }
}
