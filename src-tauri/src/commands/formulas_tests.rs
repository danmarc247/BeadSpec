use super::*;
use crate::bd::fake::FakeBd;
use serde_json::json;

fn value(name: &str, value: &str) -> FormulaValue {
    FormulaValue {
        name: name.into(),
        value: value.into(),
    }
}

/// What `bd cook berth-inspection --json` prints, shortened.
fn berth_inspection() -> Value {
    json!({
        "formula": "berth-inspection", "type": "workflow", "version": 1,
        "description": "Inspect a berth",
        "vars": {
            "berth": {"description": "Number of the berth", "required": true, "pattern": "^[A-Z][0-9]+$"},
            "season": {"default": "spring", "enum": ["spring", "summer"]},
            "days": {"default": "14", "type": "int"},
            "diver": {"default": "false", "type": "bool"},
            "remarks": {"default": ""},
            "notes": {"description": "Remarks for the inspector"},
            "spare": {"description": "Used nowhere"},
        },
        "steps": [
            {"id": "inspect", "title": "Inspect {{berth}} in {{season}}", "description": "{{notes}}"},
            {"id": "dive", "title": "Send a diver", "condition": "{{diver}}", "children": [
                {"id": "sign", "title": "Signed by {{signer}}"},
            ]},
        ],
    })
}

fn variable<'a>(form: &'a FormulaForm, name: &str) -> &'a FormulaVariable {
    form.variables
        .iter()
        .find(|variable| variable.name == name)
        .unwrap()
}

#[tokio::test]
async fn reads_the_variables_of_the_resolved_formula() {
    let fake = FakeBd::new();
    fake.answer("cook", &berth_inspection());
    let source = fake.connect().await;
    let form = read(&source, "berth-inspection").await.unwrap();
    assert_eq!(fake.calls(), ["cook berth-inspection --json"]);
    assert_eq!(form.description, "Inspect a berth");
    assert!(!form.temporary);

    let berth = variable(&form, "berth");
    assert_eq!(berth.description, "Number of the berth");
    assert_eq!(berth.pattern.as_deref(), Some("^[A-Z][0-9]+$"));
    assert_eq!(berth.default, None);
    assert!(berth.required && berth.declared);
    assert_eq!(berth.kind, FormulaVariableKind::Text);

    let season = variable(&form, "season");
    assert_eq!(season.choices, ["spring", "summer"]);
    assert_eq!(season.default.as_deref(), Some("spring"));
    assert!(!season.required);

    assert_eq!(variable(&form, "days").kind, FormulaVariableKind::Number);
    assert_eq!(variable(&form, "diver").kind, FormulaVariableKind::YesNo);
}

#[tokio::test]
async fn a_variable_is_required_when_bd_would_refuse_to_start_without_it() {
    let fake = FakeBd::new();
    let mut formula = berth_inspection();
    formula["vars"]["desc"] = json!({"description": "Goal"});
    fake.answer("cook", &formula);
    let source = fake.connect().await;
    let form = read(&source, "berth-inspection").await.unwrap();
    // No default, and a step uses it: bd asks for it even without `required = true`.
    assert!(variable(&form, "notes").required);
    // bd puts `title` and `desc` into the first issue of the run.
    assert!(variable(&form, "desc").required);
    assert!(!variable(&form, "remarks").required);
    assert!(!variable(&form, "spare").required);
    // Used in a step and not declared: bd leaves the text as it is.
    let signer = variable(&form, "signer");
    assert!(!signer.required && !signer.declared);

    let names: Vec<_> = form.variables.iter().map(|v| v.name.as_str()).collect();
    assert_eq!(
        names,
        ["berth", "desc", "notes", "days", "diver", "remarks", "season", "spare", "signer"]
    );
}

#[tokio::test]
async fn a_formula_without_variables_has_an_empty_form() {
    let fake = FakeBd::new();
    fake.answer(
        "cook",
        &json!({"formula": "x", "phase": "vapor", "steps": [{"id": "a", "title": "A"}]}),
    );
    let source = fake.connect().await;
    let form = read(&source, "x").await.unwrap();
    assert!(form.variables.is_empty());
    assert!(form.temporary);
}

const DRY_RUN: &str = "
Dry run: would pour 5 issues from proto release

Storage: permanent (.beads/)

  - release (from release)
  - Publish 1.2 (from the shelf) (from release.publish)
  - Tell \"everyone\"
  - with a second line (from release.publish.tell)
  - Approve (from release.approve)
  - Gate: human (from release.gate-approve)
";

#[tokio::test]
async fn the_preview_lists_the_issues_with_their_depth() {
    let fake = FakeBd::new();
    fake.write("mol", DRY_RUN);
    let source = fake.connect().await;
    let values = [
        value("version", "1.2"),
        value("note", " "),
        value("who", "-a=b"),
    ];
    let preview = preview(&source, "release", &values).await.unwrap();
    // An empty field is left out, so that the default of the formula applies.
    assert_eq!(
        fake.calls(),
        ["mol pour release --dry-run --var version=1.2 --var who=-a=b"]
    );
    let issues: Vec<_> = preview
        .issues
        .iter()
        .map(|issue| (issue.depth, issue.title.as_str()))
        .collect();
    assert_eq!(
        issues,
        [
            (0, "release"),
            (1, "Publish 1.2 (from the shelf)"),
            (2, "Tell \"everyone\"\n  - with a second line"),
            (1, "Approve"),
            (1, "Gate: human"),
        ]
    );
    assert_eq!(preview.output, None);
}

#[test]
fn a_preview_in_an_unknown_format_is_shown_as_bd_printed_it() {
    // The number in the headline does not fit the lines, so the list would be wrong.
    let text = DRY_RUN.replace("pour 5", "pour 9");
    let preview = parse_preview("release", &text);
    assert!(preview.issues.is_empty());
    assert_eq!(preview.output.as_deref(), Some(text.trim()));
}

#[tokio::test]
async fn starting_creates_the_issues_and_labels_all_of_them() {
    let fake = FakeBd::new();
    fake.answer(
        "mol",
        &json!({"new_epic_id": "B-1", "created": 2, "id_mapping": {"release": "B-1", "release.a": "B-2"}}),
    );
    fake.answer("label", &json!([]));
    let source = fake.connect().await;
    let labels = ["branch:main".to_string(), "repo:harbor".to_string()];
    let started = start(&source, "release", &[value("version", "1.2")], &labels)
        .await
        .unwrap();
    assert_eq!(started.id, "B-1");
    assert_eq!(started.issues, 2);
    assert_eq!(started.label_problem, None);
    let writes: Vec<_> = fake
        .calls()
        .into_iter()
        .filter(|call| call.starts_with("mol") || call.starts_with("label"))
        .collect();
    assert_eq!(
        writes,
        [
            "mol pour release --json --var version=1.2",
            "label add B-1 B-2 branch:main,repo:harbor --json",
        ]
    );
}

#[tokio::test]
async fn a_failed_label_does_not_hide_that_the_run_exists() {
    let fake = FakeBd::new();
    fake.answer(
        "mol",
        &json!({"new_epic_id": "B-1", "created": 1, "id_mapping": {"release": "B-1"}}),
    );
    fake.fail("label", "Error: database is locked");
    let source = fake.connect().await;
    let started = start(&source, "release", &[], &["branch:main".into()])
        .await
        .unwrap();
    assert_eq!(started.id, "B-1");
    assert_eq!(started.label_problem.as_deref(), Some("database is locked"));
}

#[tokio::test]
async fn an_answer_that_cannot_be_read_counts_as_uncertain() {
    let fake = FakeBd::new();
    fake.write("mol", "poured");
    let source = fake.connect().await;
    let error = start(&source, "release", &[], &[]).await.unwrap_err();
    assert!(error.contains("outcome is uncertain"), "{error}");
}

#[test]
fn errors_say_what_bd_said() {
    assert_eq!(
        bd_message("bd command failed: Error: missing required variables: desc\nHint: Provide them with: --var desc=<value>\n"),
        "missing required variables: desc"
    );
    assert_eq!(
        bd_message(
            "bd command failed: \n{\"error\": \"unknown variables: bogus\", \"hint\": \"x\"}"
        ),
        "unknown variables: bogus"
    );
    assert_eq!(
        bd_message("Remote command failed: Error: formula \"b\": variable validation failed:\n  - variable \"berth\": value \"zz\" does not match pattern \"^A$\"\n"),
        "formula \"b\": variable validation failed:\n  - variable \"berth\": value \"zz\" does not match pattern \"^A$\""
    );
    assert_eq!(
        bd_message("bd command timed out; its outcome may be uncertain"),
        "bd command timed out; its outcome may be uncertain"
    );
}

#[tokio::test]
async fn refuses_names_that_bd_would_read_as_something_else() {
    let fake = FakeBd::new();
    let source = fake.connect().await;
    // An option, a folder, or something for a shell.
    for name in [
        "--dry-run",
        "-h",
        "..",
        "../etc/passwd",
        "a b",
        "",
        "a;b",
        "$(a)",
        "a\nb",
        "a|b",
        "a`b`",
        "a&b",
        "a>b",
    ] {
        assert!(read(&source, name).await.is_err(), "{name:?}");
        assert!(preview(&source, name, &[]).await.is_err(), "{name:?}");
        assert!(start(&source, name, &[], &[]).await.is_err(), "{name:?}");
    }
    for name in ["", "a=b", "--json"] {
        assert!(
            start(&source, "release", &[value(name, "x")], &[])
                .await
                .is_err(),
            "{name:?}"
        );
    }
    for label in ["-x", "a,b", ""] {
        assert!(
            start(&source, "release", &[], &[label.into()])
                .await
                .is_err(),
            "{label:?}"
        );
    }
    assert_eq!(fake.calls(), [] as [String; 0]);
}

#[test]
fn accepts_the_names_formulas_have() {
    for name in [
        "my-formula",
        "formula_v2",
        "v1.0.0",
        "UPPERCASE",
        "abc123",
        "_draft",
        "prüfung",
    ] {
        assert_eq!(check_name(name), Ok(()), "{name}");
    }
}
