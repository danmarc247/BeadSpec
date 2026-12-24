use super::*;

fn plan_of(rows: &Value, ids: &[&str]) -> DispatchPlan {
    let snapshot = IssueSnapshot::from_values(rows.as_array().unwrap());
    let ids: Vec<_> = ids.iter().map(|id| (*id).to_owned()).collect();
    plan(&snapshot, &ids, 0.0)
}

fn row(id: &str, more: &Value) -> Value {
    let mut row = json!({"id": id, "title": format!("Issue {id}"), "status": "open",
        "issue_type": "task", "priority": 2});
    for (key, value) in more.as_object().unwrap() {
        row[key] = value.clone();
    }
    row
}

fn child(parent: &str) -> Value {
    json!([{"depends_on_id": parent, "type": "parent-child"}])
}

#[test]
fn an_epic_is_replaced_by_the_issues_inside_it() {
    let rows = json!([
        row("e", &json!({"issue_type": "epic"})),
        row("e.1", &json!({"dependencies": child("e")})),
        row(
            "e.2",
            &json!({"dependencies": [
            {"depends_on_id": "e", "type": "parent-child"},
            {"depends_on_id": "e.1", "type": "blocks"}]})
        ),
        row(
            "e.3",
            &json!({"dependencies": child("e"), "status": "closed"})
        ),
        row("other", &json!({})),
    ]);
    // Named twice: by itself and by its epic.
    let plan = plan_of(&rows, &["e", "e.2"]);
    let states: Vec<_> = plan
        .issues
        .iter()
        .map(|issue| (issue.id.as_str(), issue.state, issue.reason))
        .collect();
    assert_eq!(
        states,
        [
            ("e.1", DispatchState::Ready, None),
            ("e.2", DispatchState::Waits, None),
            ("e", DispatchState::LeftOut, Some(LeftOutReason::Group)),
            ("e.3", DispatchState::LeftOut, Some(LeftOutReason::Closed)),
        ]
    );
    assert_eq!(plan.issues[1].waits_for[0].id, "e.1");
}

/// gc answers "slung" for all of these, and then no agent ever starts on them.
#[test]
fn issues_that_no_agent_would_take_are_left_out_with_the_reason() {
    for (more, reason) in [
        (json!({"assignee": "ana"}), LeftOutReason::Taken),
        (json!({"status": "in_progress"}), LeftOutReason::Taken),
        (json!({"labels": ["human"]}), LeftOutReason::Question),
        (json!({"labels": ["hold:mayor"]}), LeftOutReason::Held),
        (json!({"labels": ["hold:external"]}), LeftOutReason::Held),
        (json!({"status": "deferred"}), LeftOutReason::PutOff),
        (json!({"status": "blocked"}), LeftOutReason::Blocked),
        (json!({"issue_type": "epic"}), LeftOutReason::Group),
        (json!({"issue_type": "message"}), LeftOutReason::System),
        (json!({"status": "closed"}), LeftOutReason::Closed),
    ] {
        let plan = plan_of(&json!([row("a", &more)]), &["a"]);
        assert_eq!(plan.issues[0].state, DispatchState::LeftOut, "{more}");
        assert_eq!(plan.issues[0].reason, Some(reason), "{more}");
    }
    let plan = plan_of(&json!([]), &["gone"]);
    assert_eq!(plan.issues[0].reason, Some(LeftOutReason::Missing));
}

#[test]
fn an_issue_waits_for_what_holds_its_epic() {
    let rows = json!([
        row("first", &json!({"status": "in_progress"})),
        row(
            "e",
            &json!({"issue_type": "epic",
            "dependencies": [{"depends_on_id": "first", "type": "blocks"}]})
        ),
        row("e.1", &json!({"dependencies": child("e")})),
    ]);
    let plan = plan_of(&rows, &["e.1"]);
    assert_eq!(plan.issues[0].state, DispatchState::Waits);
    assert_eq!(plan.issues[0].waits_for[0].id, "first");
}

#[test]
fn an_earlier_hand_over_is_shown() {
    let rows = json!([row(
        "a",
        &json!({"metadata": {"gc.routed_to": "alpha/worker"}})
    )]);
    let plan = plan_of(&rows, &["a"]);
    assert_eq!(plan.issues[0].sent_to.as_deref(), Some("alpha/worker"));
    assert_eq!(plan.issues[0].state, DispatchState::Ready);
}

#[test]
fn a_long_list_says_how_much_is_missing() {
    let rows: Vec<_> = (0..MAX_ISSUES + 3)
        .map(|n| row(&format!("i{n}"), &json!({})))
        .collect();
    let ids: Vec<_> = (0..rows.len()).map(|n| format!("i{n}")).collect();
    let ids: Vec<_> = ids.iter().map(String::as_str).collect();
    let plan = plan_of(&Value::Array(rows), &ids);
    assert_eq!((plan.issues.len(), plan.more), (MAX_ISSUES, 3));
}

fn recorded(name: &str) -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/gascity/api/");
    serde_json::from_str(&std::fs::read_to_string(format!("{path}{name}.json")).unwrap()).unwrap()
}

#[test]
fn targets_are_the_agents_of_the_project() {
    let (status, config) = (recorded("status"), recorded("config"));
    let of = |rig| -> Vec<_> {
        targets(rig, &status, &config, &Value::Null, &[])
            .into_iter()
            .map(|target| (target.name, target.max, target.suspended))
            .collect()
    };
    // Neither the housekeeping of Gas City nor the entry it derives for each provider.
    assert_eq!(of(Some("alpha")), [("alpha/worker".into(), Some(2), false)]);
    assert_eq!(of(Some("beta")), [("beta/reviewer".into(), None, true)]);
    let city: Vec<_> = of(None).into_iter().map(|target| target.0).collect();
    assert_eq!(city, ["helper", "mayor"]);
}

#[test]
fn an_agent_with_the_name_of_its_provider_is_still_offered() {
    let config = json!({"agents": [
        {"name": "claude", "dir": "web", "provider": "claude", "is_pool": true},
        {"name": "codex", "dir": "web", "provider": "codex", "is_pool": true}]});
    let status = json!({"agent_details": [
        {"qualified_name": "web/claude-1", "group_name": "web/claude",
         "scale_label": "scaled (min=0, max=3)"},
        // A single conversation with the provider, not a pool.
        {"qualified_name": "web/s-gc-17x", "group_name": "web/codex"}]});
    let providers = json!({"items": [{"name": "claude", "display_name": "Claude Code",
        "options_schema": [{"key": "permission_mode", "choices": [
            {"value": "unrestricted", "label": "Bypass permissions"}]}],
        "effective_defaults": {"effort": "max", "permission_mode": "unrestricted"}}]});
    let found = targets(Some("web"), &status, &config, &providers, &[]);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].name, "web/claude");
    assert_eq!(found[0].max, Some(3));
    assert_eq!(found[0].provider.as_deref(), Some("Claude Code"));
    assert_eq!(
        found[0].permission_mode.as_deref(),
        Some("Bypass permissions")
    );
    assert_eq!(found[0].effort.as_deref(), Some("max"));
    assert!(found[0].unrestricted);
}

#[test]
fn attaches_a_formula_to_the_existing_issue_instead_of_launching_a_new_one() {
    let selected = CityFormulaSelection {
        name: "review".into(),
        vars: [("scope".into(), "changed".into())].into(),
    };
    assert_eq!(
        sling_body("web/builder", "w-1", Some(&selected)),
        json!({
            "target":"web/builder","attached_bead_id":"w-1","no_convoy":true,
            "formula":"review","vars":{"scope":"changed"}
        })
    );
}
