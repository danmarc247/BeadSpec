//! Keeps the table in the guide equal to what `plan.rs` does.

use super::plan::{build_plan, install_plans, TargetOs, TargetPlatform};
use super::{InstallMethod, ToolActionKind, ToolId};

const PAGE: &str = "docs-site/guide/features/tools-and-updates.md";

fn method_name(id: ToolId, method: InstallMethod) -> &'static str {
    match method {
        InstallMethod::Homebrew => "Homebrew",
        InstallMethod::Npm => "npm",
        InstallMethod::Pnpm => "pnpm",
        InstallMethod::Bun => "Bun",
        InstallMethod::Yarn => "Yarn",
        InstallMethod::Winget => "winget",
        InstallMethod::Scoop => "Scoop",
        InstallMethod::Own => "its own installer",
        InstallMethod::Binary if id == ToolId::Node => "download from nodejs.org",
        InstallMethod::Binary => "script of the maker",
        _ => panic!("{id:?} has no name for {method:?}"),
    }
}

/// The ways in the order in which BeadSpec+ takes them, then what is left without them.
fn cell(id: ToolId, os: TargetOs) -> String {
    let platform = TargetPlatform::new(os, "x86_64");
    let managers: Vec<String> = match os {
        TargetOs::Windows => ["winget", "scoop", "npm", "pnpm", "bun", "yarn"],
        _ => ["brew", "curl", "npm", "pnpm", "bun", "yarn"],
    }
    .into_iter()
    .map(str::to_owned)
    .collect();
    let ways: Vec<&str> = install_plans(id, &platform, &managers)
        .into_iter()
        .filter(|built| built.plan.supported)
        .map(|built| method_name(id, built.plan.method))
        .collect();
    let system: Vec<String> = if os == TargetOs::Linux {
        vec!["apt-get".to_owned()]
    } else {
        vec![]
    };
    let rest = build_plan(id, ToolActionKind::Install, &platform, &system, None, None).plan;
    let by_hand = !rest.supported
        && rest.manual_command.is_some()
        && !matches!(id, ToolId::Bd | ToolId::Node | ToolId::Openspec);
    match (ways.is_empty(), by_hand) {
        (false, true) => format!("{}, else a command to copy", ways.join(", ")),
        (false, false) => ways.join(", "),
        (true, true) => "Command to copy".into(),
        (true, false) if os == TargetOs::Windows && matches!(id, ToolId::Brew | ToolId::Gc) => {
            "No Windows version".into()
        }
        (true, false) => "Instructions of the maker".into(),
    }
}

fn needed_first(id: ToolId) -> String {
    let tool = id.tool();
    if matches!(id, ToolId::Bd | ToolId::Node) {
        return "curl, without Homebrew".into();
    }
    if id == ToolId::Openspec {
        return "curl, Homebrew, or Node.js 22.20 or newer (nothing on Windows)".into();
    }
    let has_brew = |os| cell(id, os).contains("Homebrew");
    let node = match &tool.node {
        Some(node) => format!("Node.js {}", node.text),
        None => "Node.js".into(),
    };
    match (
        tool.npm.is_empty(),
        has_brew(TargetOs::Linux),
        has_brew(TargetOs::MacOs),
    ) {
        (false, true, true) => format!("{node}, or Homebrew"),
        (false, false, true) => format!("{node}, on macOS or Homebrew"),
        (false, ..) => node,
        (true, true, _) if !cell(id, TargetOs::Linux).contains("copy") => "Homebrew".into(),
        (true, false, true) => "Homebrew on macOS".into(),
        _ => "Nothing".into(),
    }
}

#[test]
fn the_guide_lists_every_tool_as_the_code_installs_it() {
    let mut lines = vec![
        "| Tool | Linux, WSL | macOS | Windows | Needed first |".to_owned(),
        "|---|---|---|---|---|".to_owned(),
    ];
    for id in ToolId::ALL {
        let [linux, mac, windows] =
            [TargetOs::Linux, TargetOs::MacOs, TargetOs::Windows].map(|os| cell(id, os));
        lines.push(format!(
            "| {} | {linux} | {mac} | {windows} | {} |",
            id.tool().name,
            needed_first(id)
        ));
    }
    let table = lines.join("\n");
    let page = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(PAGE);
    let text = std::fs::read_to_string(page).unwrap().replace("\r\n", "\n");
    assert!(text.contains(&table), "{PAGE} needs this table:\n{table}\n");
}
