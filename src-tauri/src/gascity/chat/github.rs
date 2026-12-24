//! Work from GitHub through the pack `github` of Gas City: whether it can receive events, and the
//! repositories in its rules. The pack itself is added and removed under Packs.
use super::facts::{parts, text};
use super::model::*;
use super::plan::{gc, Commands, Plan};
use super::script;
use crate::gascity::{api, detect};
use crate::wsl::quote_posix;
use serde_json::Value;
use toml_edit::{value, Array, ArrayOfTables, DocumentMut, Item, Table};

pub(super) const RULES: &str = "config/github-intake/rules.toml";
const WEBHOOK: &str = "github-webhook";
const ADMIN: &str = "github-admin";
/// The formula of the pack that hands a comment to an agent.
const FORMULA: &str = "github-addressed-message";
/// The agent of Gas City that starts others. It takes no work.
const CONTROL: &str = "control-dispatcher";
const ODD: &str = "The rules of the GitHub pack have a form that BeadSpec+ cannot change.";

#[derive(Debug, Default)]
pub(super) struct GitHubFacts {
    pub shown: GitHubSetup,
    pub rules: String,
}

fn service(services: &Value, name: &str) -> Option<GitHubService> {
    let list = services.get("services")?.as_array()?;
    let service = list
        .iter()
        .find(|service| text(service, "service_name") == name)?;
    let filled = |key: &str| Some(text(service, key).to_owned()).filter(|text| !text.is_empty());
    Some(GitHubService {
        name: name.to_owned(),
        ready: text(service, "local_state") == "ready",
        reason: filled("reason"),
        address: filled("url"),
    })
}

fn repositories(rules: &str) -> Result<Vec<GitHubRepository>, String> {
    let rules: DocumentMut = rules
        .parse()
        .map_err(|_| format!("{RULES} is not valid TOML."))?;
    let entries = |table: &Table, key: &str| -> Result<Vec<Table>, String> {
        match table.get(key) {
            None => Ok(vec![]),
            Some(entries) => Ok(entries
                .as_array_of_tables()
                .ok_or(ODD)?
                .iter()
                .cloned()
                .collect()),
        }
    };
    let word = |table: &Table, key: &str| {
        let word = table.get(key).and_then(Item::as_str);
        word.unwrap_or_default().to_owned()
    };
    entries(rules.as_table(), "repo")?
        .iter()
        .map(|repository| {
            let users = repository.get("authorized_users").and_then(Item::as_array);
            Ok(GitHubRepository {
                name: word(repository, "full_name"),
                rig: word(repository, "rig"),
                users: users
                    .into_iter()
                    .flatten()
                    .filter_map(|user| user.as_str().map(str::to_owned))
                    .collect(),
                installation: word(repository, "installation_id"),
                agents: entries(repository, "address")?
                    .iter()
                    .map(|address| GitHubAddress {
                        address: word(address, "address"),
                        agent: word(address, "pool"),
                    })
                    .collect(),
            })
        })
        .collect()
}

pub(super) fn read(output: &[u8]) -> Result<GitHubFacts, String> {
    let mut parts = parts(output)?;
    let mut take = |name: &str| parts.remove(name).unwrap_or_default();
    let city = take("city");
    let name = detect::city_name(&city, &take("cities"), &take("site"), &take("city_file"));
    let services: Value = serde_json::from_str(&take("services")).unwrap_or_default();
    let rules = take("rules");
    let (repositories, problem) = match repositories(&rules) {
        Ok(list) => (list, None),
        Err(problem) => (vec![], Some(problem)),
    };
    let agents: Value = serde_json::from_str(&take("agents")).unwrap_or_default();
    let agents = agents.get("agents").and_then(Value::as_array);
    let tools = take("tools");
    let base = api::parse_base_url(&take("supervisor"));
    Ok(GitHubFacts {
        shown: GitHubSetup {
            running: services.get("live").and_then(Value::as_bool) == Some(true),
            webhook: service(&services, WEBHOOK),
            admin: service(&services, ADMIN),
            page: base.and_then(|mut base| {
                let page = ["v0", "city", name.as_str(), "svc", ADMIN, ""];
                base.path_segments_mut().ok()?.pop_if_empty().extend(page);
                Some(base.into())
            }),
            missing: ["python3", "openssl"]
                .iter()
                .filter(|tool| !tools.split_whitespace().any(|found| found == **tool))
                .map(|tool| (*tool).to_owned())
                .collect(),
            agents: agents
                .into_iter()
                .flatten()
                .map(|agent| text(agent, "qualified_name").to_owned())
                .filter(|name| name.contains('/') && !name.ends_with(CONTROL))
                .collect(),
            repositories,
            problem,
            status: Some(take("status")).filter(|status| !status.trim().is_empty()),
        },
        rules,
    })
}

/// `owner/name`, as GitHub allows it.
fn valid_repository(name: &str) -> bool {
    let part = |part: &str| {
        (1..=100).contains(&part.len())
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
            && !part.starts_with('.')
    };
    name.split_once('/')
        .is_some_and(|(owner, name)| part(owner) && part(name))
}

fn valid_login(name: &str) -> bool {
    (1..=39).contains(&name.len()) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// The rules with this repository, or without it. Everything else stays as it is.
fn changed(rules: &str, change: &GitHubChange, agents: &[String]) -> Result<String, String> {
    let mut document: DocumentMut = rules
        .parse()
        .map_err(|_| format!("{RULES} is not valid TOML, so it was not changed."))?;
    if document.get("version").is_none() {
        document.insert("version", value(1));
    }
    if document.get("repo").is_none() {
        document.insert("repo", Item::ArrayOfTables(ArrayOfTables::new()));
    }
    let list = document["repo"].as_array_of_tables_mut().ok_or(ODD)?;
    let named = |table: &Table, name: &str| {
        let known = table.get("full_name").and_then(Item::as_str);
        known.is_some_and(|known| known.eq_ignore_ascii_case(name))
    };
    match change {
        GitHubChange::Forget { repository } => {
            if !list.iter().any(|table| named(table, repository)) {
                return Err(format!("The rules have no repository {repository}."));
            }
            list.retain(|table| !named(table, repository));
        }
        GitHubChange::Save {
            repository,
            users,
            installation,
            address,
            agent,
        } => {
            if !valid_repository(repository) {
                return Err("Enter the repository as owner/name.".into());
            }
            if users.is_empty() || !users.iter().all(|user| valid_login(user)) {
                return Err(
                    "Enter the GitHub names of the people who may write to the agent.".into(),
                );
            }
            if !installation.bytes().all(|b| b.is_ascii_digit()) {
                return Err("The installation ID is a number.".into());
            }
            let name = address.strip_prefix('@').unwrap_or_default();
            if name.is_empty()
                || !name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
            {
                return Err(
                    "The address starts with @ and has only letters, digits, - and _.".into(),
                );
            }
            let Some((rig, pool)) = agent.split_once('/').filter(|_| agents.contains(agent)) else {
                return Err(format!("The city has no agent {agent} in a rig."));
            };
            let moves = |known: &GitHubRepository| {
                known.name.eq_ignore_ascii_case(repository)
                    && known.rig != rig
                    && known.agents.iter().any(|other| other.address != *address)
            };
            if repositories(rules)?.iter().any(moves) {
                return Err("All agents of a repository have to be in the same rig.".into());
            }
            if !list.iter().any(|table| named(table, repository)) {
                let mut table = Table::new();
                table["full_name"] = value(repository.as_str());
                list.push(table);
            }
            let table = list
                .iter_mut()
                .find(|table| named(table, repository))
                .ok_or(ODD)?;
            table["rig"] = value(rig);
            table["authorized_users"] = value(users.iter().map(String::as_str).collect::<Array>());
            if installation.is_empty() {
                table.remove("installation_id");
            } else {
                table["installation_id"] = value(installation.as_str());
            }
            let addresses = table
                .entry("address")
                .or_insert(Item::ArrayOfTables(ArrayOfTables::new()))
                .as_array_of_tables_mut()
                .ok_or(ODD)?;
            let is_same =
                |entry: &Table| entry.get("address").and_then(Item::as_str) == Some(address);
            if !addresses.iter().any(is_same) {
                let mut entry = Table::new();
                entry["address"] = value(address.as_str());
                entry["formula"] = value(FORMULA);
                addresses.push(entry);
            }
            for entry in addresses.iter_mut().filter(|entry| is_same(entry)) {
                entry["pool"] = value(pool);
                entry["profile"] = value(pool);
            }
        }
        GitHubChange::Restart => {}
    }
    Ok(document.to_string())
}

pub(super) fn plan(
    facts: &GitHubFacts,
    folder: &str,
    change: &GitHubChange,
) -> Result<Plan, String> {
    let restart = || {
        [WEBHOOK, ADMIN]
            .map(|name| gc(folder, &["service", "restart", name]))
            .to_vec()
    };
    let mut commands = vec![];
    let mut changes = vec![];
    let mut body =
        "find_gc || exit 1\ngc() { \"$gc\" \"$@\"; }\ncd \"$city\" || exit 1\n".to_owned();
    let done = match change {
        GitHubChange::Restart => {
            if !facts.shown.running {
                return Err("The city is not running.".into());
            }
            commands = restart();
            "The services were restarted.".to_owned()
        }
        GitHubChange::Save { repository, .. } | GitHubChange::Forget { repository } => {
            let new = changed(&facts.rules, change, &facts.shown.agents)?;
            if new == facts.rules {
                return Err("Nothing changes.".into());
            }
            body += &format!(
                "{}old={}\nnew={}\nwrite_rules || exit 1\n",
                script::WRITE_RULES,
                quote_posix(&facts.rules),
                quote_posix(&new)
            );
            let (what, done) = if let GitHubChange::Save { address, agent, .. } = change {
                (
                    format!("{RULES} of the city sends comments with {address} in {repository} to {agent}."),
                    format!("{repository} is connected."),
                )
            } else {
                (
                    format!("{repository} is taken out of {RULES} of the city."),
                    format!("{repository} is no longer connected."),
                )
            };
            changes.push(what);
            if facts.shown.running {
                commands = restart();
                changes.push("The two services restart, so that they read the rules again.".into());
            }
            done
        }
    };
    Ok(Plan {
        script: body + &Commands(commands.clone()).script(),
        shown: ChatPlan {
            command: commands.join("\n"),
            changes,
        },
        done,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn save(repository: &str, address: &str, agent: &str) -> GitHubChange {
        GitHubChange::Save {
            repository: repository.into(),
            users: vec!["rosa".into(), "ben-1".into()],
            installation: "123456".into(),
            address: address.into(),
            agent: agent.into(),
        }
    }

    #[test]
    fn a_repository_is_added_changed_and_removed_and_other_rules_stay() {
        let agents = ["harbor/lead".to_owned(), "dock/fixer".to_owned()];
        let rules =
            "version = 1\n\n# Reviews\n[[rule]]\nid = \"review\"\nevent = \"pull_request\"\n";
        let added = changed(rules, &save("demo/port", "@lead", "harbor/lead"), &agents).unwrap();
        assert!(added.starts_with(rules), "{added}");
        let second = changed(&added, &save("Demo/Port", "@fixer", "harbor/lead"), &agents).unwrap();
        let known = repositories(&second).unwrap();
        assert_eq!(known.len(), 1);
        assert_eq!(known[0].name, "demo/port");
        assert_eq!(known[0].rig, "harbor");
        assert_eq!(known[0].users, ["rosa", "ben-1"]);
        assert_eq!(known[0].installation, "123456");
        let addresses: Vec<_> = known[0].agents.iter().map(|a| a.address.as_str()).collect();
        assert_eq!(addresses, ["@lead", "@fixer"]);
        assert!(
            second.contains("formula = \"github-addressed-message\""),
            "{second}"
        );
        let moved = changed(&second, &save("demo/port", "@fixer", "dock/fixer"), &agents);
        assert!(moved.unwrap_err().contains("same rig"));
        let forget = GitHubChange::Forget {
            repository: "demo/port".into(),
        };
        let without = changed(&second, &forget, &agents).unwrap();
        assert_eq!(without.trim_end(), rules.trim_end());
        assert!(changed(&without, &forget, &agents).is_err());
        let first = changed("", &save("demo/port", "@lead", "harbor/lead"), &agents).unwrap();
        assert!(first.starts_with("version = 1\n"), "{first}");
    }

    #[test]
    fn values_that_the_pack_would_refuse_are_refused_first() {
        let agents = ["harbor/lead".to_owned()];
        for (repository, address, agent) in [
            ("port", "@lead", "harbor/lead"),
            ("demo/../x", "@lead", "harbor/lead"),
            ("demo/port", "lead", "harbor/lead"),
            ("demo/port", "@", "harbor/lead"),
            ("demo/port", "@lead", "lead"),
            ("demo/port", "@lead", "harbor/other"),
        ] {
            assert!(
                changed("", &save(repository, address, agent), &agents).is_err(),
                "{repository} {address} {agent}"
            );
        }
        assert!(changed(
            "[broken",
            &save("demo/port", "@lead", "harbor/lead"),
            &agents
        )
        .is_err());
        assert!(changed(
            "repo = 1\n",
            &save("demo/port", "@lead", "harbor/lead"),
            &agents
        )
        .is_err());
        assert!(repositories("repo = 1\n").is_err());
    }
}
