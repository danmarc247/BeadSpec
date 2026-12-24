use super::*;

fn now() -> DateTime<FixedOffset> {
    DateTime::parse_from_rfc3339("2026-12-23T21:30:00+01:00").unwrap()
}
fn issue(extra: Value) -> IssueState {
    let mut issue = json!({"id": "B-1", "issue_type": "task", "status": "open", "priority": 2,
        "labels": ["dock"], "revision": "-42"});
    for (key, value) in extra.as_object().unwrap() {
        issue[key] = value.clone();
    }
    IssueState::of(&issue)
}
fn args(write: &Write) -> String {
    write.args.join(" ")
}
fn body(write: &Write) -> Value {
    Value::Object(write.request.as_ref().unwrap().3.clone())
}
fn label(label: &str) -> IssueChange {
    IssueChange::AddLabel {
        label: label.into(),
    }
}
fn status(status: &str) -> IssueChange {
    IssueChange::Status {
        status: status.into(),
    }
}

#[test]
fn every_field_change_is_guarded_by_the_revision_it_was_read_at() {
    let open = issue(json!({}));
    for (change, expected, patch) in [
        (
            status("in_progress"),
            "update B-1 --status=in_progress",
            json!({"status": "in_progress"}),
        ),
        (
            IssueChange::Priority { priority: 0 },
            "update B-1 --priority=0",
            json!({"priority": 0}),
        ),
        (
            IssueChange::Assignee { assignee: None },
            "update B-1 --assignee=",
            json!({"assignee": ""}),
        ),
    ] {
        let write = change.write(&open);
        assert_eq!(args(&write), format!("{expected} --if-revision=-42"));
        assert_eq!(
            body(&write),
            json!({"patch": patch, "expected_version": "-42"})
        );
    }
    let close = IssueChange::Close {
        reason: Some("Berth 4 is fixed".into()),
        force: false,
    };
    let write = close.write(&open);
    assert_eq!(
        args(&write),
        "close B-1 --reason=Berth 4 is fixed --if-revision=-42"
    );
    assert_eq!(
        body(&write),
        json!({"reason": "Berth 4 is fixed", "expected_version": "-42"})
    );
}

#[test]
fn labels_have_no_guard_because_they_do_not_move_the_revision() {
    let write = label("a,\"b\"").write(&issue(json!({})));
    // One value for bd's comma separated list, and one argument, whatever is in it.
    assert_eq!(write.args, ["update", "B-1", r#"--add-label="a,""b""""#]);
    assert_eq!(body(&write), json!({"patch": {"add_labels": ["a,\"b\""]}}));
}

#[test]
fn moving_to_another_plan_replaces_the_label_in_one_command() {
    let plan = |name: Option<&str>| IssueChange::Plan {
        plan: name.map(str::to_owned),
    };
    let planned = issue(json!({"labels": ["dock", "openspec:old", "openspec:paused"]}));
    let write = plan(Some("new")).write(&planned);
    assert_eq!(
        args(&write),
        "update B-1 --add-label=openspec:new --remove-label=openspec:old"
    );
    assert_eq!(
        body(&write),
        json!({"patch": {"add_labels": ["openspec:new"], "remove_labels": ["openspec:old"]}})
    );
    assert_eq!(
        args(&plan(None).write(&planned)),
        "update B-1 --remove-label=openspec:old"
    );
    assert!(plan(Some("old")).is_done(&planned));
    assert!(plan(None).is_done(&issue(json!({"labels": ["openspec:paused"]}))));
    assert!(!plan(None).is_done(&planned));
    for name in ["", "two words", "paused"] {
        assert!(plan(Some(name)).check(&["B-1"], now()).is_err(), "{name:?}");
    }
}

#[test]
fn an_old_bd_gets_no_guard_it_does_not_know() {
    let old = issue(json!({"revision": null}));
    assert_eq!(
        args(&status("blocked").write(&old)),
        "update B-1 --status=blocked"
    );
}

#[test]
fn opening_and_putting_off_go_through_the_command_that_can_do_it() {
    let closed = issue(json!({"status": "closed"}));
    assert_eq!(
        args(&status("open").write(&closed)),
        "reopen B-1 --if-revision=-42"
    );
    let deferred = issue(json!({"status": "deferred", "defer_until": "2098-12-31T23:00:00Z"}));
    let write = status("open").write(&deferred);
    assert_eq!(
        args(&write),
        "update B-1 --status=open --defer= --if-revision=-42"
    );
    assert!(write.request.is_none(), "HTTP has no defer field");
    let put_off = IssueChange::PutOff {
        until: Some("2027-01-04".into()),
    };
    assert_eq!(
        args(&put_off.write(&issue(json!({})))),
        "update B-1 --status=deferred --defer=2027-01-04 --if-revision=-42"
    );
}

fn edit(field: IssueField, value: Option<&str>) -> IssueChange {
    IssueChange::Edit {
        field,
        value: value.map(Into::into),
    }
}
fn link(id: &str, kind: &str, outgoing: bool) -> TaskLink {
    TaskLink {
        id: id.into(),
        kind: kind.into(),
        outgoing,
    }
}

#[test]
fn an_issue_comes_back_from_being_put_off_with_the_status_it_has() {
    let back = IssueChange::PutOff { until: None };
    let date = "2098-12-31T23:00:00Z";
    let deferred = issue(json!({"status": "deferred", "defer_until": date}));
    assert_eq!(
        args(&back.write(&deferred)),
        "update B-1 --status=open --defer= --if-revision=-42"
    );
    let started = issue(json!({"status": "in_progress", "defer_until": date}));
    assert_eq!(
        args(&back.write(&started)),
        "update B-1 --defer= --if-revision=-42"
    );
    assert!(back.is_done_before(&issue(json!({}))));
    assert!(!back.is_done(&started) && !back.is_done(&deferred));
}

#[test]
fn an_edit_is_guarded_by_the_revision_except_for_the_parent() {
    let open = issue(json!({}));
    let write = edit(IssueField::Notes, Some("b")).write(&open);
    assert_eq!(
        args(&write),
        "update B-1 --notes=b --force --if-revision=-42"
    );
    assert_eq!(
        body(&write),
        json!({"patch": {"notes": "b"}, "force_notes_overwrite": true, "expected_version": "-42"})
    );
    let write = edit(IssueField::Notes, None).write(&open);
    assert_eq!(args(&write), "update B-1 --clear-notes --if-revision=-42");
    assert_eq!(
        body(&write),
        json!({"patch": {"notes": ""}, "expected_version": "-42"})
    );
    let write = edit(IssueField::Estimate, Some("90")).write(&open);
    assert_eq!(args(&write), "update B-1 --estimate=90 --if-revision=-42");
    assert!(write.request.is_none(), "HTTP has no estimate");
    // bd refuses the guard here: the parent does not move the revision.
    let write = edit(IssueField::Parent, None).write(&open);
    assert_eq!(args(&write), "update B-1 --parent=");
}

#[test]
fn an_edit_is_outdated_only_when_its_own_field_changed() {
    let seen = SeenIssue {
        id: "B-1".into(),
        status: "open".into(),
        priority: 2,
        assignee: None,
        value: Some("old".into()),
        shown: None,
    };
    let now = |value: &str| IssueState {
        value: Some(value.into()),
        ..issue(json!({"status": "closed", "priority": 0}))
    };
    let mine = edit(IssueField::Design, Some("mine"));
    assert!(!mine.is_outdated(&seen, &now("old")));
    assert!(mine.is_outdated(&seen, &now("theirs")));
    assert!(mine.is_done_before(&now("mine")));
}

#[test]
fn a_link_goes_the_way_it_points() {
    let state = issue(json!({}));
    let add = |link| IssueChange::AddLink { link };
    let remove = |link| IssueChange::RemoveLink { link };
    let write = add(link("B-2", "blocks", true)).write(&state);
    assert_eq!(args(&write), "dep add B-1 B-2 --type=blocks");
    assert_eq!(
        body(&write),
        json!({"edges": [{"issue_id": "B-1", "depends_on_id": "B-2", "type": "blocks"}]})
    );
    let write = add(link("B-2", "discovered-from", false)).write(&state);
    assert_eq!(args(&write), "dep add B-2 B-1 --type=discovered-from");
    let write = remove(link("external:x:y", "blocks", true)).write(&state);
    assert_eq!(args(&write), "dep remove B-1 external:x:y");
    assert_eq!(
        body(&write),
        json!({"issue_id": "B-1", "depends_on_id": "external:x:y"})
    );
    let write = remove(link("B-2", "relates-to", false)).write(&state);
    assert_eq!(args(&write), "dep unrelate B-2 B-1");

    let check = |change: IssueChange| change.check(&["B-1"], now());
    assert!(check(remove(link("external:x:y", "blocks", true))).is_ok());
    assert!(check(add(link("external:x:y", "blocks", true))).is_err());
    assert!(check(add(link("B-1", "blocks", true))).is_err());
    assert!(check(add(link("B-2", "--force", true))).is_err());
}

#[test]
fn restoring_writes_only_what_the_change_touched() {
    let before =
        issue(json!({"status": "in_progress", "assignee": "ann", "started_at": "2026-12-01"}));
    let after = issue(json!({"status": "deferred", "assignee": "ann",
        "defer_until": "2098-12-31T23:00:00Z"}));
    assert_eq!(
        args(&restore(&before, &after)),
        "update B-1 --status=in_progress --defer="
    );
    // The person who holds it now is named, not overridden.
    let given = issue(json!({"status": "in_progress", "assignee": "bob"}));
    let write = restore(&before, &given);
    assert_eq!(args(&write), "update B-1 --assignee=ann --if-assignee=bob");
    assert_eq!(body(&write)["expected_assignee"], "bob");
    let closed = issue(json!({"status": "closed", "close_reason": "Done"}));
    assert_eq!(args(&restore(&closed, &before)), "close B-1 --reason=Done");
}

#[test]
fn a_change_is_outdated_only_when_it_matters() {
    let seen = SeenIssue {
        id: "B-1".into(),
        status: "open".into(),
        priority: 2,
        assignee: None,
        value: None,
        shown: None,
    };
    let taken = issue(json!({"assignee": "ann"}));
    let urgent = issue(json!({"priority": 0}));
    let closed = issue(json!({"status": "closed"}));
    let assign = IssueChange::Assignee {
        assignee: Some("bob".into()),
    };
    assert!(assign.is_outdated(&seen, &taken));
    assert!(!assign.is_outdated(&seen, &urgent));
    assert!(IssueChange::Priority { priority: 1 }.is_outdated(&seen, &urgent));
    assert!(status("in_progress").is_outdated(&seen, &closed));
    assert!(!label("dock").is_outdated(&seen, &closed));
}

#[test]
fn a_change_from_an_old_list_is_outdated_when_its_reason_is_gone() {
    let put_off = IssueChange::PutOff {
        until: Some("2027-01-01".into()),
    };
    let seen = |is_question, updated_at: Option<&str>| SeenIssue {
        id: "B-1".into(),
        status: "open".into(),
        priority: 2,
        assignee: None,
        value: None,
        shown: Some(Shown {
            is_question,
            updated_at: updated_at.map(Into::into),
        }),
    };
    let question = issue(json!({"labels": ["human"]}));
    let answered = issue(json!({}));
    assert!(!put_off.is_outdated(&seen(true, None), &question));
    assert!(put_off.is_outdated(&seen(true, None), &answered));
    let changed = issue(json!({"updated_at": "2026-01-05T10:00:00.5Z"}));
    for (at, expected) in [
        ("2026-01-05T10:00:00Z", false),
        ("2026-01-01T00:00:00Z", true),
        ("no date", true),
    ] {
        assert_eq!(
            put_off.is_outdated(&seen(false, Some(at)), &changed),
            expected,
            "{at}"
        );
    }
}

#[test]
fn releasing_takes_the_name_off_in_the_same_command_and_can_be_undone() {
    let held = issue(json!({"status": "in_progress", "assignee": "ann"}));
    let free = issue(json!({}));
    let write = IssueChange::Release.write(&held);
    assert_eq!(
        args(&write),
        "update B-1 --status=open --assignee= --force --if-revision=-42"
    );
    assert!(!IssueChange::Release.is_done(&held));
    assert!(IssueChange::Release.is_done(&free));
    assert_eq!(
        args(&restore(&held, &free)),
        "update B-1 --status=in_progress --assignee=ann"
    );
    let seen = SeenIssue {
        id: "B-1".into(),
        status: "in_progress".into(),
        priority: 2,
        assignee: Some("bob".into()),
        value: None,
        shown: None,
    };
    assert!(IssueChange::Release.is_outdated(&seen, &held));
}

#[test]
fn refuses_values_that_mean_something_else_to_bd() {
    for change in [
        status("--force"),
        status(""),
        IssueChange::Priority { priority: 5 },
        IssueChange::Assignee {
            assignee: Some("  ".into()),
        },
        label(" "),
        label("two\nlines"),
        IssueChange::PutOff {
            until: Some("2026-12-23".into()),
        },
        IssueChange::PutOff {
            until: Some("tomorrow".into()),
        },
        IssueChange::PutOff {
            until: Some("2026-12-23T20:30:00Z".into()),
        },
    ] {
        assert!(change.check(&["B-1"], now()).is_err(), "{change:?}");
    }
    assert!(label("openspec:add-berths").check(&["B-1"], now()).is_ok());
    // bd stores the time, and lists the issue as ready again once it has passed.
    let in_an_hour = IssueChange::PutOff {
        until: Some("2026-12-23T21:30:00Z".into()),
    };
    assert!(in_an_hour.check(&["B-1"], now()).is_ok());
    assert_eq!(
        args(&in_an_hour.write(&issue(json!({})))),
        "update B-1 --status=deferred --defer=2026-12-23T21:30:00Z --if-revision=-42"
    );
}

#[test]
fn creates_with_one_argument_per_value() {
    let new = NewIssue {
        title: "  $(rm -rf /) `id`; \"x\" ".into(),
        description: Some("--force\n- [ ] one".into()),
        issue_type: "bug".into(),
        priority: 1,
        assignee: Some(" ann ".into()),
        labels: vec!["a,b".into(), "openspec:berths".into()],
        parent: Some("B-1.2".into()),
    };
    new.check().unwrap();
    let (args, body) = new.write();
    assert_eq!(
        args,
        [
            "create",
            "--json",
            "--title=$(rm -rf /) `id`; \"x\"",
            "--type=bug",
            "--priority=1",
            "--description=--force\n- [ ] one",
            "--assignee=ann",
            "--labels=\"a,b\",openspec:berths",
            "--parent=B-1.2",
        ]
    );
    assert_eq!(body["labels"], json!(["a,b", "openspec:berths"]));
    assert_eq!(body["parent_id"], "B-1.2");

    let bad = |change: fn(&mut NewIssue)| {
        let mut issue = new.clone();
        change(&mut issue);
        issue.check().unwrap_err()
    };
    assert_eq!(bad(|issue| issue.title = " ".into()), "Enter a title");
    assert!(bad(|issue| issue.title = "ä".repeat(501)).contains("500"));
    assert!(bad(|issue| issue.issue_type = "-t".into()).contains("not an issue type"));
    assert!(bad(|issue| issue.parent = Some("--force".into())).contains("not an issue ID"));
}

#[test]
fn reads_the_new_id_from_both_transports() {
    assert_eq!(
        created_id(r#"{"id":"my-app-86e.1"}"#).as_deref(),
        Some("my-app-86e.1")
    );
    assert_eq!(created_id("Created issue: B-1").as_deref(), Some("B-1"));
    assert_eq!(created_id("Warning: something else"), None);
}

/// The stand-in for bd is a shell script.
#[cfg(unix)]
mod with_a_stand_in {
    use super::*;
    use crate::bd::fake::FakeBd;

    fn seen(id: &str) -> SeenIssue {
        SeenIssue {
            id: id.into(),
            status: "open".into(),
            priority: 2,
            assignee: None,
            value: None,
            shown: None,
        }
    }
    fn row(id: &str, status: &str) -> Value {
        json!({"id": id, "issue_type": "task", "status": status, "priority": 2, "revision": "7"})
    }

    #[tokio::test]
    async fn one_read_before_and_one_after_however_many_issues() {
        let bd = FakeBd::new();
        bd.answer("show", &json!([row("B-1", "open"), row("B-3", "closed")]));
        bd.answer("update", &json!({}));
        let source = bd.connect().await;
        let issues = [seen("B-1"), seen("B-2"), seen("B-3")];
        let results = change_all(&source, &issues, &status("in_progress"), now())
            .await
            .unwrap();
        // The stand-in changes nothing, which must not be reported as done.
        let ChangeOutcome::Failed { error, .. } = &results[0].outcome else {
            panic!("{results:?}")
        };
        assert_eq!(error, "bd accepted the change, but B-1 is still open");
        assert_eq!(results[1].outcome, ChangeOutcome::Conflict { now: None });
        assert!(matches!(
            &results[2].outcome,
            ChangeOutcome::Conflict { now: Some(now) } if now.status == "closed"
        ));
        assert_eq!(
            bd.calls(),
            [
                "show B-1 B-2 B-3 --json",
                "update B-1 --status=in_progress --if-revision=7",
                "show B-1 --json --include-comments --include-dependents",
            ]
        );
    }

    #[tokio::test]
    async fn an_issue_that_is_already_like_that_is_not_written() {
        let bd = FakeBd::new();
        bd.answer("show", &json!([row("B-1", "blocked")]));
        let source = bd.connect().await;
        let results = change_all(&source, &[seen("B-1")], &status("blocked"), now())
            .await
            .unwrap();
        assert_eq!(results[0].outcome, ChangeOutcome::Unchanged);
        assert_eq!(bd.count("update"), 0);
    }

    /// Another agent keeps changing the issue. The edit goes through while its own field is
    /// still the same, and stops as soon as it is not.
    #[tokio::test]
    async fn an_edit_survives_changes_of_other_fields() {
        for (theirs, expected) in [("old", 3), ("theirs", 1)] {
            let bd = FakeBd::new();
            let mut first = row("B-1", "open");
            first["design"] = json!("old");
            let mut then = row("B-1", "closed");
            then["design"] = json!(theirs);
            bd.answer("show", &json!([first]));
            bd.answer("update.failed-show", &json!([then]));
            bd.fail("update", "precondition failed: revision mismatch");
            let source = bd.connect().await;
            let mut issue = seen("B-1");
            issue.value = Some("old".into());
            let change = edit(IssueField::Design, Some("mine"));
            let results = change_all(&source, &[issue], &change, now()).await.unwrap();
            let ChangeOutcome::Conflict { now: Some(now) } = &results[0].outcome else {
                panic!("{results:?}")
            };
            assert_eq!(now.value.as_deref(), Some(theirs));
            assert_eq!(bd.count("update"), expected);
        }
    }

    #[tokio::test]
    async fn undo_writes_nothing_after_another_change() {
        let bd = FakeBd::new();
        bd.answer("show", &json!([row("B-1", "blocked")]));
        let source = bd.connect().await;
        let after = IssueState::of(&row("B-1", "blocked"));
        let mut before = after.clone();
        before.status = "open".into();
        let mut older = after.clone();
        older.revision = Some("6".into());
        let outcome = undo(&source, &status("blocked"), &before, &older)
            .await
            .unwrap();
        assert!(matches!(
            outcome,
            UndoOutcome::ChangedSince { now: Some(_) }
        ));
        // The label is gone already.
        let outcome = undo(&source, &label("dock"), &before, &after)
            .await
            .unwrap();
        assert!(matches!(outcome, UndoOutcome::ChangedSince { .. }));
        assert_eq!(bd.count("update"), 0);
    }

    #[tokio::test]
    async fn a_closed_gate_has_no_undo() {
        let bd = FakeBd::new();
        let source = bd.connect().await;
        let mut before = IssueState::of(&row("B-1", "open"));
        before.issue_type = "gate".into();
        let mut after = before.clone();
        after.status = "closed".into();
        let close = IssueChange::Close {
            reason: None,
            force: false,
        };
        let error = undo(&source, &close, &before, &after).await.unwrap_err();
        assert!(error.contains("cannot be undone"), "{error}");
        assert!(bd.calls().is_empty());
    }
}
