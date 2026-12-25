//! Puts everything that is needed to get some tools into one list, in the order in which it
//! has to be installed. Each command is the one that will be right once the steps before it are
//! done, so `run_action` accepts it then without another question.

use serde::Serialize;

use super::plan::{build_plan, ToolSet};
use super::probe::{probe_environment, EnvironmentProbe, TargetEnvironment, ThisComputer};
use super::version::classify_status;
use super::{
    update_warnings, InstallMethod, ToolActionKind, ToolActionPlan, ToolId, ToolStatusKind,
    UpdateWarning,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct SetupStep {
    pub tool_id: String,
    pub name: String,
    pub action: ToolActionKind,
    /// The names of the tools that cannot be installed without this one.
    pub needed_for: Vec<String>,
    /// The ids of the steps that have to be done first.
    pub after: Vec<String>,
    pub plan: ToolActionPlan,
    pub install_help: String,
    pub warnings: Vec<UpdateWarning>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ToolSetup {
    pub environment_label: String,
    pub read_only: bool,
    /// Empty when nothing is missing.
    pub steps: Vec<SetupStep>,
}

fn is_ready(env: &EnvironmentProbe, id: ToolId) -> bool {
    let found = env.tool(id);
    let status = classify_status(
        found.installed,
        found.installed_version.as_deref(),
        None,
        id.tool().min_supported_version,
    );
    !matches!(
        status,
        ToolStatusKind::Missing | ToolStatusKind::OutdatedUnsupported
    )
}

/// What will be there after the steps so far.
struct Outlook<'a> {
    env: &'a EnvironmentProbe,
    set: ToolSet,
    /// The programs that only a step makes available.
    added: Vec<ToolId>,
}

impl Outlook<'_> {
    fn plan(&self, id: ToolId) -> (ToolActionKind, ToolActionPlan) {
        let found = self.env.tool(id);
        let action = if found.installed {
            ToolActionKind::Update
        } else {
            ToolActionKind::Install
        };
        let ToolSet { platform, managers } = &self.set;
        let built = build_plan(id, action, platform, managers, found.copy(), None);
        (action, built.plan)
    }

    fn step(&self, id: ToolId, needed_for: &[ToolId]) -> SetupStep {
        let (action, plan) = self.plan(id);
        let comes_from = match plan.method {
            InstallMethod::Homebrew => Some(ToolId::Brew),
            InstallMethod::Npm | InstallMethod::Pnpm | InstallMethod::Yarn => Some(ToolId::Node),
            InstallMethod::Bun if id.tool().node.is_some() => Some(ToolId::Node),
            _ => None,
        };
        let after = comes_from.filter(|id| plan.supported && self.added.contains(id));
        let found = self.env.tool(id);
        let version = found.installed_version.as_deref();
        SetupStep {
            tool_id: id.as_str().into(),
            name: id.tool().name.into(),
            action,
            needed_for: needed_for
                .iter()
                .map(|id| id.tool().name.to_owned())
                .collect(),
            after: after.iter().map(|id| id.as_str().into()).collect(),
            plan,
            install_help: id.tool().install_help.into(),
            warnings: if found.installed {
                update_warnings(id, self.env, version, None)
            } else {
                vec![]
            },
        }
    }

    /// Node.js that is there, but is too old or has no npm.
    fn repair_node(&self, step: &mut SetupStep, for_tools: &[ToolId]) {
        let node = self.env.tool(ToolId::Node);
        if !node.installed {
            return;
        }
        let platform = &self.set.platform;
        let problem = for_tools
            .iter()
            .find_map(|id| platform.node_problem(id.tool()));
        let owner = node.owner.as_deref().unwrap_or_default();
        let package = owner.split_whitespace().next().unwrap_or_default();
        let plan = &mut step.plan;
        let by_hand = |plan: &mut ToolActionPlan, reason: String, command: Option<String>| {
            plan.supported = false;
            plan.command_preview.clear();
            plan.manual_command = command;
            plan.notes = vec![reason];
        };
        let sudo = if platform.root { "" } else { "sudo " };
        let manager = package.split(':').next().and_then(|name| match name {
            "apt" => Some("apt-get"),
            "dnf" => Some("dnf"),
            _ => None,
        });
        let Some(problem) = problem else {
            by_hand(
                plan,
                "Node.js is installed there, but its program npm was not found. Install npm, then check again.".into(),
                manager.map(|manager| format!("{sudo}{manager} install npm")),
            );
            return;
        };
        match manager {
            // The distribution has no newer version, and its copy would stay the first one.
            Some(manager) => by_hand(
                plan,
                format!("{problem} It belongs to your Linux distribution, which seldom has a newer version. Remove it in a terminal there, then check again: BeadSpec+ can then install the current version."),
                Some(format!("{sudo}{manager} remove nodejs")),
            ),
            None => plan.notes.insert(0, problem),
        }
    }

    fn assume(&mut self, id: ToolId) {
        let program = match id {
            ToolId::Brew => "brew",
            ToolId::Node => {
                // Its folder belongs to the user, and every tool runs with it.
                self.set.platform.node = None;
                self.set.platform.npm = None;
                "npm"
            }
            _ => return,
        };
        self.added.push(id);
        if !self.set.managers.iter().any(|name| name == program) {
            self.set.managers.push(program.into());
        }
    }
}

/// Homebrew comes first when a tool cannot do without it: the other tools then come from it as
/// well, and no second copy of Beads arrives with Gas City.
fn steps(wanted: &[ToolId], env: &EnvironmentProbe) -> Vec<SetupStep> {
    let open: Vec<ToolId> = [ToolId::Brew, ToolId::Git, ToolId::Node]
        .into_iter()
        .chain(ToolId::ALL)
        .filter(|id| wanted.contains(id) && !is_ready(env, *id))
        .collect();
    let mut outlook = Outlook {
        env,
        set: ToolSet {
            platform: env.platform.clone(),
            managers: env.package_managers.clone(),
        },
        added: vec![],
    };
    let mut steps: Vec<SetupStep> = vec![];
    for need in [ToolId::Brew, ToolId::Node] {
        let for_tools: Vec<ToolId> = open
            .iter()
            .copied()
            .filter(|id| outlook.plan(*id).1.needs_first.as_deref() == Some(need.as_str()))
            .collect();
        if for_tools.is_empty() {
            continue;
        }
        let mut step = outlook.step(need, &for_tools);
        if need == ToolId::Node {
            outlook.repair_node(&mut step, &for_tools);
        }
        steps.push(step);
        outlook.assume(need);
    }
    for id in open {
        if !steps.iter().any(|step| step.tool_id == id.as_str()) {
            steps.push(outlook.step(id, &[]));
        }
    }
    steps
}

/// Every command that is needed to get these tools. Runs nothing but the look at the computer.
pub async fn plan_setup(
    target_path: Option<String>,
    tool_ids: &[String],
    here: &ThisComputer,
) -> Result<ToolSetup, String> {
    let wanted = tool_ids
        .iter()
        .map(|id| ToolId::parse(id))
        .collect::<Result<Vec<_>, _>>()?;
    let target = TargetEnvironment::resolve(target_path.as_deref())?;
    let mut looked_at = vec![ToolId::Brew, ToolId::Node];
    looked_at.extend(
        wanted
            .iter()
            .filter(|id| !looked_at.contains(id))
            .copied()
            .collect::<Vec<_>>(),
    );
    let env = probe_environment(&target, here, &looked_at).await?;
    Ok(ToolSetup {
        steps: steps(&wanted, &env),
        environment_label: env.environment_label,
        read_only: false,
    })
}

#[cfg(test)]
mod tests {
    use super::super::plan::{BEADS_INSTALL_SCRIPT, NODE_INSTALL_SCRIPT, OPENSPEC_INSTALL_SCRIPT};
    use super::super::probe::parse_remote_probe_output;
    use super::super::EnvironmentKind;
    use super::*;

    const PROJECT: [ToolId; 5] = [
        ToolId::Bd,
        ToolId::Openspec,
        ToolId::Gc,
        ToolId::Gitnexus,
        ToolId::Git,
    ];

    fn there(lines: &str) -> EnvironmentProbe {
        let text = format!("UNAME_S=Linux\nHOME=/home/dev\nUSER_ID=1000\n{lines}\nDONE=1\n");
        parse_remote_probe_output(&text, EnvironmentKind::Ssh, "box".into())
    }

    /// Each step as its tool, its command or `by hand: ` and the command to copy, and what it waits for.
    fn list(wanted: &[ToolId], lines: &str) -> Vec<(String, String, String)> {
        steps(wanted, &there(lines))
            .into_iter()
            .map(|step| {
                let command = if step.plan.supported {
                    step.plan.command_preview
                } else {
                    assert!(!step.plan.notes.is_empty(), "{}", step.tool_id);
                    format!("by hand: {}", step.plan.manual_command.unwrap_or_default())
                };
                (step.tool_id, command, step.after.join(","))
            })
            .collect()
    }

    fn row(id: &str, command: &str, after: &str) -> (String, String, String) {
        (id.into(), command.into(), after.into())
    }

    #[test]
    fn nothing_is_left_to_do_when_all_tools_are_there() {
        let lines = "PATH_bd=/home/dev/.local/bin/bd\nVER_bd=bd version 1.4.2";
        assert_eq!(list(&[ToolId::Bd], lines), []);
        // Below the oldest version that BeadSpec+ works with.
        let old = lines.replace("1.4.2", "1.0.0");
        let found = list(&[ToolId::Bd], &format!("PMS=curl\n{old}"));
        assert_eq!(found, [row("bd", BEADS_INSTALL_SCRIPT, "")]);
    }

    #[test]
    fn openspec_installs_without_nodejs_on_a_new_ubuntu() {
        assert_eq!(
            list(&[ToolId::Openspec, ToolId::Bd], "PMS=curl apt-get"),
            [
                row("bd", BEADS_INSTALL_SCRIPT, ""),
                row("openspec", OPENSPEC_INSTALL_SCRIPT, ""),
            ]
        );
    }

    #[test]
    fn a_new_ubuntu_gets_nodejs_before_npm_tools_and_needs_no_password() {
        assert_eq!(
            list(&[ToolId::Gitnexus, ToolId::Bd], "PMS=curl apt-get"),
            [
                row("node", NODE_INSTALL_SCRIPT, ""),
                row("bd", BEADS_INSTALL_SCRIPT, ""),
                row("gitnexus", "npm install -g gitnexus@latest", "node"),
            ]
        );
    }

    #[test]
    fn everything_waits_for_homebrew_when_gas_city_needs_it() {
        let found = list(&PROJECT, "PMS=curl apt-get");
        let ids: Vec<_> = found.iter().map(|(id, ..)| id.as_str()).collect();
        assert_eq!(
            ids,
            ["brew", "node", "git", "bd", "openspec", "gc", "gitnexus"]
        );
        assert!(found[0].1.starts_with("by hand: sudo apt-get update"));
        assert!(found[0].1.contains("Homebrew/install/HEAD/install.sh"));
        assert_eq!(found[1], row("node", "brew install node", "brew"));
        assert_eq!(found[3], row("bd", "brew install beads", "brew"));
        assert_eq!(found[5], row("gc", "brew install gascity", "brew"));
        assert_eq!(
            found[6],
            row("gitnexus", "npm install -g gitnexus@latest", "node")
        );
        let brew = &steps(&PROJECT, &there("PMS=curl apt-get"))[0];
        assert_eq!(brew.needed_for, ["Gas City"]);
    }

    #[test]
    fn a_nodejs_that_is_too_old_is_dealt_with_first() {
        let node = "PATH_node=/usr/bin/node\nREAL_node=/usr/bin/node\nVER_node=v18.19.1";
        let owner = "OWNER_node=apt:nodejs http://archive.ubuntu.com/ubuntu";
        let found = list(
            &[ToolId::Gitnexus],
            &format!("PMS=curl npm apt-get\n{node}\n{owner}"),
        );
        assert_eq!(
            found,
            [
                row("node", "by hand: sudo apt-get remove nodejs", ""),
                row("gitnexus", "npm install -g gitnexus@latest", "node"),
            ]
        );
        // The copy that BeadSpec+ installed is replaced.
        let own = node.replace("/usr/bin", "/home/dev/.local/bin");
        let found = list(&[ToolId::Gitnexus], &format!("PMS=curl npm\n{own}"));
        assert_eq!(found[0], row("node", NODE_INSTALL_SCRIPT, ""));
        let nvm = node.replace("/usr/bin", "/home/dev/.nvm/versions/node/v18.19.1/bin");
        let found = list(&[ToolId::Gitnexus], &format!("PMS=curl npm\n{nvm}"));
        assert_eq!(found[0], row("node", "by hand: nvm install --lts", ""));
    }

    #[test]
    fn the_folder_of_npm_that_belongs_to_the_system_is_left_alone() {
        let lines =
            "PMS=curl npm\nNPM_CLOSED=/usr/local\nPATH_node=/usr/bin/node\nVER_node=v24.12.0";
        let command = "npm install -g --prefix /home/dev/.local @fission-ai/openspec@latest";
        assert_eq!(
            list(&[ToolId::Openspec], lines),
            [row("openspec", command, "")]
        );
    }

    #[test]
    fn the_administrator_needs_no_terminal_but_cannot_use_homebrew() {
        let found = list(
            &[ToolId::Git, ToolId::Gc],
            "USER_ID=0\nPMS=curl brew apt-get",
        );
        assert_eq!(
            found,
            [
                row("git", "sh -c 'export DEBIAN_FRONTEND=noninteractive; apt-get update && apt-get install -y git'", ""),
                row("gc", "by hand: ", ""),
            ]
        );
    }

    /// The plan, then each command as the user confirms it. The programs are fakes that write
    /// other fakes into a scratch folder.
    #[cfg(unix)]
    #[tokio::test]
    async fn the_commands_of_the_plan_are_the_ones_that_run() {
        use super::super::exec::tests::TURN;
        use super::super::latest::{Endpoints, VersionBook};
        use super::super::plan::TargetOs;
        use super::super::probe::tests::FakeHome;
        use super::super::{run_action, ConfirmedAction, ToolActionOutcome};

        let _turn = TURN.lock().await;
        let home = FakeHome::new();
        std::fs::create_dir_all(home.at("cellar")).unwrap();
        // What each fake installs lies ready next to it.
        home.program("store/node", "echo v26.15.1");
        home.program("store/ruflo", "echo ruflo v3.88.1");
        let installs = |name: &str, programs: &str| {
            format!(
                "[ \"$1\" = install ] || {{ echo {name} 5.0.6; exit 0; }}\necho \"{name} $*\" >>'{}'\ncd '{}' && cp {programs} ../cellar/",
                home.at("calls"),
                home.at("store")
            )
        };
        home.program("store/npm", &installs("npm", "ruflo"));
        home.program("bin/brew", &installs("Homebrew", "node npm"));
        let dirs = ["bin", "cellar"].map(|dir| home.at(dir).into());
        let here = ThisComputer::fake(
            TargetOs::MacOs,
            [dirs.to_vec(), vec!["/bin".into()]].concat(),
        );
        let wanted = ["ruflo".to_owned()];
        let setup = plan_setup(None, &wanted, &here).await.unwrap();
        let ids: Vec<_> = setup.steps.iter().map(|step| &*step.tool_id).collect();
        assert_eq!(ids, ["node", "ruflo"]);

        let book = VersionBook::new(None, Endpoints::default());
        for step in setup.steps {
            let confirmed = ConfirmedAction {
                tool_id: step.tool_id,
                action: step.action,
                command: step.plan.command_preview,
                accepts_interruption: false,
            };
            let result = run_action(None, &confirmed, &here, &book).await.unwrap();
            assert_eq!(result.outcome, ToolActionOutcome::Succeeded, "{result:?}");
        }
        assert_eq!(plan_setup(None, &wanted, &here).await.unwrap().steps, []);
        let calls = std::fs::read_to_string(home.at("calls")).unwrap();
        assert!(calls.contains("Homebrew install node\n"), "{calls}");
        assert!(calls.contains("ruflo@latest\n"), "{calls}");
    }
}
