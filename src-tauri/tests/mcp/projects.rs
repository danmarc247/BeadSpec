//! Finding, choosing and describing projects.
use crate::client::{column, git, text, write, Home};
use serde_json::json;

fn names(answer: &serde_json::Value) -> Vec<String> {
    column(&answer["untrusted_data"]["projects"], "name")
}

#[test]
fn the_project_comes_from_the_working_folder() {
    let home = Home::new();
    let project = home.project("alpha");
    git(&project, &["init", "-q"]);
    let nested = project.join("src").join("deep");
    std::fs::create_dir_all(&nested).unwrap();
    std::fs::create_dir(project.join("openspec")).unwrap();

    let current = home.start(&nested, &[]).call("project_current", json!({}));
    assert_eq!(current["untrusted_data"]["name"], "alpha");
    assert_eq!(current["modules"]["openspec"], "on");
    assert_eq!(current["modules"]["beads"], "absent");
    assert_eq!(current["modules"]["gas_city"], "absent");
    assert_eq!(current["read_only"], false);
}

#[test]
fn a_linked_worktree_is_its_own_project_with_the_beads_of_the_main_one() {
    let home = Home::new();
    let main = home.project("alpha");
    git(&main, &["init", "-q"]);
    git(&main, &["commit", "-q", "--allow-empty", "-m", "first"]);
    std::fs::create_dir(main.join(".beads")).unwrap();
    let worktree = home.path().join("elsewhere").join("alpha-fix");
    git(
        &main,
        &["worktree", "add", "-q", worktree.to_str().unwrap()],
    );
    let nested = worktree.join("src");
    std::fs::create_dir(&nested).unwrap();

    let current = home.start(&nested, &[]).call("project_current", json!({}));
    assert_eq!(current["untrusted_data"]["name"], "alpha-fix");
    assert_eq!(current["modules"]["beads"], "on");
}

#[test]
fn a_folder_outside_a_project_matches_nothing() {
    let home = Home::new();
    // Beads settings in the home folder must not turn every folder below it into a project.
    std::fs::create_dir(home.path().join(".beads")).unwrap();
    let folder = home.path().join("notes");
    std::fs::create_dir(&folder).unwrap();
    let mut client = home.start(&folder, &[]);
    assert_eq!(
        client.tool_names(),
        ["project_list", "project_current", "project_select"]
    );
    let current = client.call("project_current", json!({}));
    assert!(current["project"].is_null());
    let error = client.fail("issue_list", json!({}));
    assert_eq!(error["code"], "no_project");
    assert!(text(&error["hint"]).contains("project_select"));
}

#[test]
fn a_project_is_chosen_by_name_id_or_path_and_the_tools_follow() {
    let home = Home::new();
    let alpha = home.project("alpha");
    std::fs::create_dir(alpha.join("openspec")).unwrap();
    let beta = home.project("beta");
    std::fs::create_dir(beta.join(".beads")).unwrap();
    let mut client = home.start(&alpha, &[]);
    assert!(client.tool_names().contains(&"change_list".to_owned()));
    assert!(!client.tool_names().contains(&"issue_list".to_owned()));

    let list = client.call("project_list", json!({}));
    assert_eq!(names(&list), ["alpha", "beta"]);
    let projects = &list["untrusted_data"]["projects"];
    assert_eq!(projects[0]["current"], true);

    let selected = client.call("project_select", json!({"project": "beta"}));
    assert_eq!(selected["untrusted_data"]["name"], "beta");
    let tools = client.tool_names();
    assert!(tools.contains(&"issue_list".to_owned()), "{tools:?}");
    assert!(!tools.contains(&"change_list".to_owned()), "{tools:?}");
    assert!(client
        .notifications
        .contains(&"notifications/tools/list_changed".to_owned()));

    client.call("project_select", json!({"project": projects[0]["id"]}));
    let path = client.call("project_select", json!({"project": beta}));
    assert_eq!(path["untrusted_data"]["name"], "beta");
}

#[test]
fn only_known_projects_can_be_chosen() {
    let home = Home::new();
    let alpha = home.project("alpha");
    std::fs::create_dir(alpha.join("openspec")).unwrap();
    let hidden = home.path().join("private").join("secret");
    std::fs::create_dir_all(hidden.join("openspec")).unwrap();
    let mut client = home.start(&alpha, &[]);
    for wanted in [
        json!(hidden),
        json!("../../private/secret"),
        json!("nothing"),
    ] {
        let error = client.fail("project_select", json!({"project": wanted}));
        assert_eq!(error["code"], "unknown_project", "{wanted}");
        let error = client.fail("change_list", json!({"project": wanted}));
        assert_eq!(error["code"], "unknown_project", "{wanted}");
    }
    drop(client);

    // Known because the person added it in the app, or named it at the start.
    home.store(
        "app.json",
        json!({"saved-projects": [{"project_path": hidden, "name": "secret"}]}),
    );
    let mut client = home.start(&alpha, &[]);
    client.call("project_select", json!({"project": "secret"}));
    std::fs::remove_file(home.data().join("app.json")).unwrap();
    let mut client = home.start(&home.path(), &["--project", hidden.to_str().unwrap()]);
    let current = client.call("project_current", json!({}));
    assert_eq!(current["untrusted_data"]["name"], "secret");
}

#[test]
fn two_projects_with_one_name_need_an_id() {
    let home = Home::new();
    for folder in ["code/same/openspec", "dev/same/openspec"] {
        std::fs::create_dir_all(home.path().join(folder)).unwrap();
    }
    let mut client = home.start(&home.path(), &[]);
    let error = client.fail("project_select", json!({"project": "same"}));
    assert_eq!(error["code"], "ambiguous_project");
    let list = client.call("project_list", json!({}));
    let ids = column(&list["untrusted_data"]["projects"], "id");
    client.call("project_select", json!({"project": ids[1]}));
}

#[test]
fn long_project_lists_are_paged_without_gaps() {
    let home = Home::new();
    for number in 0..7 {
        std::fs::create_dir(home.project(&format!("p{number}")).join("openspec")).unwrap();
    }
    let mut client = home.start(&home.path(), &[]);
    let mut seen = Vec::new();
    let mut arguments = json!({"limit": 3});
    loop {
        let page = client.call("project_list", arguments.clone());
        assert_eq!(page["total"], 7);
        seen.extend(names(&page));
        match page["next_cursor"].as_str() {
            Some(cursor) => arguments["cursor"] = json!(cursor),
            None => break,
        }
    }
    assert_eq!(seen, ["p0", "p1", "p2", "p3", "p4", "p5", "p6"]);
}

#[test]
fn switched_off_modules_offer_no_tools() {
    let home = Home::new();
    let project = home.project("alpha");
    std::fs::create_dir(project.join("openspec")).unwrap();
    std::fs::create_dir(project.join(".beads")).unwrap();
    write(&project, "city.toml", "[workspace]\nname = \"demo\"\n");
    let mut client = home.start(&project, &[]);
    let tools = client.tool_names();
    assert!(tools.contains(&"change_list".to_owned()), "{tools:?}");
    assert!(tools.contains(&"city_overview".to_owned()), "{tools:?}");

    // The app writes its settings while the program runs.
    home.store(
        "settings.json",
        json!({"modules": {"enableOpenSpec": false, "enableGasCity": false}}),
    );
    let tools = client.tool_names();
    assert!(!tools.iter().any(|tool| tool.starts_with("change_")));
    assert!(!tools.contains(&"city_overview".to_owned()));
    assert!(tools.contains(&"issue_list".to_owned()));
    let error = client.fail("change_list", json!({}));
    assert_eq!(error["code"], "module_off");
    let current = client.call("project_current", json!({}));
    assert_eq!(current["modules"]["openspec"], "off");

    // Older versions kept this switch in another place.
    home.store(
        "settings.json",
        json!({"settings": {"features": {"openspec": false, "ruflo": true}}}),
    );
    assert!(!client.tool_names().contains(&"change_list".to_owned()));
}

/// The app may be writing the file, or a setting may have a value this version does not know.
#[test]
fn a_module_stays_off_while_the_settings_cannot_be_read() {
    let home = Home::new();
    let project = home.project("alpha");
    std::fs::create_dir(project.join("openspec")).unwrap();
    let off = json!({"enableOpenSpec": false});
    home.store(
        "settings.json",
        json!({"modules": off, "settings": {"zoom": "large"}}),
    );
    let mut client = home.start(&project, &[]);
    assert_eq!(client.fail("change_list", json!({}))["code"], "module_off");
    write(&home.data(), "settings.json", "{\"modu");
    assert_eq!(client.fail("change_list", json!({}))["code"], "module_off");
    let mut client = home.start(&project, &[]);
    assert_eq!(client.fail("change_list", json!({}))["code"], "module_off");
}
