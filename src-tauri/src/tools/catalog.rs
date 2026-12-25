//! The tools that BeadSpec+ finds and updates, as data.
//!
//! The facts come from the documentation and the repositories of the makers, the npm registry,
//! formulae.brew.sh, microsoft/winget-pkgs and the Scoop buckets, read on 2026-12-23.
//! `install_help` is the page that has the commands of each tool. Further sources:
//! - Claude Code: https://code.claude.com/docs/en/setup (Homebrew has a stable and a latest cask;
//!   winget, apt and dnf copies do not update themselves)
//! - Codex: https://developers.openai.com/codex/cli and its reference (`codex update`)
//! - OpenCode: README and `opencode upgrade --help` of anomalyco/opencode. Version 2 has a new
//!   npm package; the old one gets version 1
//! - Antigravity: README and changelog of google-antigravity/antigravity-cli (`agy update`)
//! - Pi: `docs/cli.md` of earendil-works/pi (`pi update`, npm without lifecycle scripts)
//! - Herdr: https://herdr.dev/docs/install/ (`herdr update` only for its own installer)
//! - OpenChamber: `docs/updates.mdx`; T3 Code: `docs/user/updating.md`; Paseo:
//!   https://paseo.sh/docs/installation; Rex: https://www.superlogical.com/rex/docs/linux/upgrading
//!   and its section Windows; Paradev: https://docs.paradev.com/cli/getting-started; Orca:
//!   https://orca.dev/docs/install (read on 2026-12-24)
//! - Node.js: https://nodejs.org/en/download and https://nodejs.org/dist/ (index and checksums);
//!   Git: https://git-scm.com/downloads; Homebrew: https://docs.brew.sh/Installation and
//!   https://docs.brew.sh/Homebrew-on-Linux (read on 2026-12-24)
//! - Dolt: README of dolthub/dolt; GitHub CLI: `docs/install_*.md` of cli/cli; Ruflo: README

use super::latest::Source;
use super::plan::TargetOs;
use super::version::SemVer;
use super::ToolId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolGroup {
    /// The tools that BeadSpec+ shows the data of.
    Core,
    /// Programs that these tools or single views use.
    Helper,
    /// Programs that are needed to install or run the others.
    Requirement,
    Agent,
    AgentEnvironment,
}

/// The versions of Node.js that a tool from npm works with.
pub struct NodeNeeds {
    pub text: &'static str,
    /// The first version of each main version that works. Main versions after the last work too.
    from: &'static [(u64, u64)],
}

impl NodeNeeds {
    pub fn fits(&self, node: &SemVer) -> bool {
        match self.from.iter().find(|(major, _)| *major == node.major) {
            Some((_, minor)) => node.minor >= *minor,
            None => self
                .from
                .last()
                .is_none_or(|(major, _)| node.major > *major),
        }
    }
}

/// A Homebrew package.
#[derive(Debug)]
pub struct Brew {
    /// Its folder in `Cellar` or `Caskroom`.
    pub folder: &'static str,
    pub cask: bool,
    /// What `brew` gets, which has the tap in front for packages from a tap.
    pub name: &'static str,
    pub latest: Source,
}

/// A copy that the tool's own installer made and its own command updates.
pub struct Own {
    /// Parts of the resolved path, in lower case. One of them proves the copy.
    pub marks: &'static [&'static str],
    pub args: &'static [&'static str],
}

/// A copy with an official command that BeadSpec+ does not run.
pub struct ByHand {
    pub marks: &'static [&'static str],
    pub reason: &'static str,
    pub command: Option<&'static str>,
}

pub struct Tool {
    pub id: &'static str,
    pub name: &'static str,
    pub binary: &'static str,
    /// Its name on macOS and Windows, if that is another one.
    pub binary_elsewhere: Option<&'static str>,
    pub group: ToolGroup,
    pub description: &'static str,
    pub homepage: &'static str,
    pub release_notes: &'static str,
    pub install_help: &'static str,
    /// The oldest version that BeadSpec+ works with.
    pub min_supported_version: Option<&'static str>,
    /// `None`: BeadSpec+ does not start the program, not even for its version.
    pub version_args: Option<&'static [&'static str]>,
    /// The current package first.
    pub npm: &'static [&'static str],
    pub npm_flags: &'static [&'static str],
    /// What the npm package needs.
    pub node: Option<NodeNeeds>,
    pub brew: &'static [Brew],
    pub winget: Option<&'static str>,
    /// Bucket and app.
    pub scoop: Option<(&'static str, &'static str)>,
    /// The maker's apt and dnf packages.
    pub distro: &'static [Distro],
    pub own: Option<Own>,
    pub by_hand: &'static [ByHand],
    /// The maker's command for a new copy, where no package manager has one.
    pub terminal: &'static [(TargetOs, &'static str)],
    /// Where the newest version is read when the copy has no better source.
    pub latest: Option<Source>,
    /// What the tool does about updates itself.
    pub self_update: Option<&'static str>,
    /// Said before an update while the tool runs. `None`: it only runs for a moment.
    pub running: Option<&'static str>,
    /// First arguments of the runs that count for `running`. Empty: all of them.
    pub running_args: &'static [&'static str],
    /// Parts of a command line, in lower case, that show other programs of this tool.
    pub process_marks: &'static [&'static str],
}

impl Tool {
    pub fn command_on(&self, os: TargetOs) -> &'static str {
        match self.binary_elsewhere {
            Some(name) if os != TargetOs::Linux => name,
            _ => self.binary,
        }
    }
}

/// A package for apt and dnf.
pub struct Distro {
    pub name: &'static str,
    /// Part of the address of the maker's repository. Set when distributions have a package
    /// with the same name, which gets other versions.
    pub only_from: Option<&'static str>,
}

const fn maker_package(name: &'static str) -> Distro {
    Distro {
        name,
        only_from: None,
    }
}

const BASE: Tool = Tool {
    id: "",
    name: "",
    binary: "",
    binary_elsewhere: None,
    group: ToolGroup::Core,
    description: "",
    homepage: "",
    release_notes: "",
    install_help: "",
    min_supported_version: None,
    version_args: Some(&["--version"]),
    npm: &[],
    npm_flags: &[],
    node: None,
    brew: &[],
    winget: None,
    scoop: None,
    distro: &[],
    own: None,
    by_hand: &[],
    terminal: &[],
    latest: None,
    self_update: None,
    running: None,
    running_args: &[],
    process_marks: &[],
};

const fn formula(name: &'static str) -> Brew {
    Brew {
        folder: name,
        cask: false,
        name,
        latest: Source::Formula(name),
    }
}

const fn cask(name: &'static str) -> Brew {
    Brew {
        folder: name,
        cask: true,
        name,
        latest: Source::Cask(name),
    }
}

pub(super) const fn github_releases(repo: &'static str) -> Source {
    Source::Github { repo, prefix: "v" }
}

const fn github(repo: &'static str) -> Option<Source> {
    Some(github_releases(repo))
}

/// Tests of BeadSpec+ run with this version of Beads (`scripts/test-data/install-tools.ts`).
pub const TESTED_BEADS: &str = "1.4.2";

pub static BEADS: Tool = Tool {
    id: "bd",
    name: "Beads",
    binary: "bd",
    description: "Stores your issues and their history. BeadSpec+ needs it to show them.",
    homepage: "https://github.com/gastownhall/beads",
    release_notes: "https://github.com/gastownhall/beads/releases",
    install_help:
        "https://github.com/gastownhall/beads/blob/main/docs/getting-started/installation.md",
    min_supported_version: Some("1.3.0"),
    npm: &["@beads/bd"],
    brew: &[formula("beads")],
    winget: Some("GasTownHall.Beads"),
    scoop: Some(("Main", "beads")),
    latest: github("gastownhall/beads"),
    ..BASE
};

static OPENSPEC: Tool = Tool {
    id: "openspec",
    name: "OpenSpec",
    binary: "openspec",
    description:
        "Keeps written plans for changes, and checks them. Needed to review and create plans.",
    homepage: "https://github.com/Fission-AI/OpenSpec",
    release_notes: "https://github.com/Fission-AI/OpenSpec/releases",
    install_help: "https://openspec.dev/docs/installation",
    npm: &["@fission-ai/openspec"],
    node: Some(NodeNeeds {
        text: "22.20 or newer",
        from: &[(22, 20)],
    }),
    brew: &[formula("openspec")],
    own: Some(Own {
        marks: &["/.local/bin/openspec$", "/programs/openspec/openspec.exe$"],
        args: &["install"],
    }),
    latest: Some(Source::Npm("@fission-ai/openspec")),
    ..BASE
};

static GAS_CITY: Tool = Tool {
    id: "gc",
    name: "Gas City",
    binary: "gc",
    description: "Runs coding agents that work on your issues. Optional.",
    homepage: "https://github.com/gastownhall/gascity",
    release_notes: "https://github.com/gastownhall/gascity/releases",
    install_help: "https://docs.gascity.com/getting-started/installation",
    version_args: Some(&["version", "--json"]),
    brew: &[formula("gascity")],
    latest: github("gastownhall/gascity"),
    running: Some("Gas City is running. Its agents can be working on issues, and the update can interrupt them."),
    running_args: &["supervisor", "start"],
    ..BASE
};

static GITNEXUS: Tool = Tool {
    id: "gitnexus",
    name: "GitNexus",
    binary: "gitnexus",
    description: "Maps your code, to show what a change can affect. Optional.",
    homepage: "https://github.com/abhigyanpatwari/GitNexus",
    release_notes: "https://github.com/abhigyanpatwari/GitNexus/releases",
    install_help: "https://github.com/abhigyanpatwari/GitNexus#readme",
    min_supported_version: Some(crate::gitnexus::error::MIN_VERSION),
    npm: &["gitnexus"],
    node: Some(NodeNeeds {
        text: "22.18 or 24.11 and newer",
        from: &[(22, 18), (24, 11)],
    }),
    latest: Some(Source::Npm("gitnexus")),
    ..BASE
};

const DOLT_SCRIPT: &str = "sudo bash -c 'curl -L https://github.com/dolthub/dolt/releases/latest/download/install.sh | bash'";

static DOLT: Tool = Tool {
    id: "dolt",
    name: "Dolt",
    binary: "dolt",
    group: ToolGroup::Helper,
    description: "The database behind Beads and Gas City. Beads has its own copy, so a separate one is only needed for a database server.",
    homepage: "https://github.com/dolthub/dolt",
    release_notes: "https://github.com/dolthub/dolt/releases",
    install_help: "https://github.com/dolthub/dolt#installation",
    version_args: Some(&["version"]),
    brew: &[formula("dolt")],
    winget: Some("DoltHub.Dolt"),
    scoop: Some(("Main", "dolt")),
    by_hand: &[ByHand {
        marks: &["=/usr/local/bin/dolt"],
        reason: "Dolt's install script writes to this folder and needs an administrator password, which cannot be typed in BeadSpec+.",
        command: Some(DOLT_SCRIPT),
    }],
    terminal: &[
        (TargetOs::Linux, DOLT_SCRIPT),
        (TargetOs::MacOs, DOLT_SCRIPT),
    ],
    latest: github("dolthub/dolt"),
    running: Some("A Dolt database is running. It keeps the old version until it is started again."),
    running_args: &["sql-server"],
    ..BASE
};

static RUFLO: Tool = Tool {
    id: "ruflo",
    name: "Ruflo",
    binary: "ruflo",
    group: ToolGroup::Helper,
    description: "Keeps notes of coding agents. BeadSpec+ shows them in Memory.",
    homepage: "https://github.com/ruvnet/ruflo",
    release_notes: "https://github.com/ruvnet/ruflo/releases",
    install_help: "https://github.com/ruvnet/ruflo#readme",
    npm: &["ruflo"],
    node: Some(NodeNeeds {
        text: "20 or newer",
        from: &[(20, 0)],
    }),
    latest: Some(Source::Npm("ruflo")),
    ..BASE
};

static GH: Tool = Tool {
    id: "gh",
    name: "GitHub CLI",
    binary: "gh",
    group: ToolGroup::Helper,
    description: "Reads pull requests from GitHub for the Code changes tab.",
    homepage: "https://cli.github.com",
    release_notes: "https://github.com/cli/cli/releases",
    install_help: "https://github.com/cli/cli#installation",
    brew: &[formula("gh")],
    winget: Some("GitHub.cli"),
    scoop: Some(("Main", "gh")),
    distro: &[Distro {
        name: "gh",
        only_from: Some("cli.github.com"),
    }],
    latest: github("cli/cli"),
    ..BASE
};

static CLAUDE_CODE: Tool = Tool {
    id: "claude_code",
    name: "Claude Code",
    binary: "claude",
    group: ToolGroup::Agent,
    description: "Coding agent from Anthropic.",
    homepage: "https://claude.com/product/claude-code",
    release_notes: "https://github.com/anthropics/claude-code/releases",
    install_help: "https://code.claude.com/docs/en/setup",
    npm: &["@anthropic-ai/claude-code"],
    brew: &[cask("claude-code"), cask("claude-code@latest")],
    winget: Some("Anthropic.ClaudeCode"),
    scoop: Some(("Main", "claude-code")),
    distro: &[maker_package("claude-code")],
    own: Some(Own {
        marks: &["/.local/share/claude/versions/"],
        args: &["update"],
    }),
    latest: Some(Source::Npm("@anthropic-ai/claude-code")),
    self_update: Some("Copies from Claude Code's own installer or npm update themselves in the background."),
    running: Some("Claude Code is running. Open sessions keep the old version until they are started again, and can be interrupted."),
    ..BASE
};

static CODEX: Tool = Tool {
    id: "codex",
    name: "Codex",
    binary: "codex",
    group: ToolGroup::Agent,
    description: "Coding agent from OpenAI.",
    homepage: "https://developers.openai.com/codex/cli",
    release_notes: "https://github.com/openai/codex/releases",
    install_help: "https://developers.openai.com/codex/cli",
    npm: &["@openai/codex"],
    brew: &[cask("codex")],
    winget: Some("OpenAI.Codex"),
    scoop: Some(("Main", "codex")),
    own: Some(Own {
        marks: &["/.codex/packages/standalone/", "/programs/openai/codex/"],
        args: &["update"],
    }),
    latest: Some(Source::Npm("@openai/codex")),
    running: Some("Codex is running. The update can interrupt its sessions."),
    ..BASE
};

static OPENCODE: Tool = Tool {
    id: "opencode",
    name: "OpenCode",
    binary: "opencode",
    group: ToolGroup::Agent,
    description: "Open source coding agent for many models.",
    homepage: "https://opencode.ai",
    release_notes: "https://github.com/anomalyco/opencode/releases",
    install_help: "https://opencode.ai/docs/",
    npm: &["@opencode/cli", "opencode-ai"],
    brew: &[
        formula("opencode"),
        Brew {
            folder: "opencode-v2",
            cask: false,
            name: "anomalyco/tap/opencode-v2",
            latest: Source::Npm("@opencode/cli"),
        },
    ],
    winget: Some("Anomaly.OpenCode"),
    scoop: Some(("Main", "opencode")),
    own: Some(Own {
        marks: &["/.opencode/bin/"],
        args: &["upgrade"],
    }),
    latest: Some(Source::Npm("@opencode/cli")),
    running: Some("OpenCode is running. Its background server serves all sessions, and the update can interrupt them."),
    ..BASE
};

static ANTIGRAVITY: Tool = Tool {
    id: "antigravity",
    name: "Antigravity",
    binary: "agy",
    group: ToolGroup::Agent,
    description: "Coding agent from Google. This is its command, agy.",
    homepage: "https://antigravity.google/product/antigravity-cli",
    release_notes: "https://github.com/google-antigravity/antigravity-cli/releases",
    install_help: "https://github.com/google-antigravity/antigravity-cli#installation",
    brew: &[cask("antigravity-cli")],
    winget: Some("Google.AntigravityCLI"),
    scoop: Some(("Main", "antigravity-cli")),
    own: Some(Own {
        marks: &["/.local/bin/agy$"],
        args: &["update"],
    }),
    terminal: &[
        (
            TargetOs::Linux,
            "curl -fsSL https://antigravity.google/cli/install.sh | bash",
        ),
        (
            TargetOs::MacOs,
            "curl -fsSL https://antigravity.google/cli/install.sh | bash",
        ),
        (
            TargetOs::Windows,
            "irm https://antigravity.google/cli/install.ps1 | iex",
        ),
    ],
    latest: github("google-antigravity/antigravity-cli"),
    self_update: Some(
        "Copies from Antigravity's own installer update themselves in the background.",
    ),
    running: Some("Antigravity is running. The update can interrupt its sessions."),
    ..BASE
};

static PI: Tool = Tool {
    id: "pi",
    name: "Pi",
    binary: "pi",
    group: ToolGroup::Agent,
    description: "Small open source coding agent that can be extended.",
    homepage: "https://pi.dev",
    release_notes: "https://github.com/earendil-works/pi/releases",
    install_help: "https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/quickstart.md",
    npm: &["@earendil-works/pi-coding-agent"],
    npm_flags: &["--ignore-scripts"],
    node: Some(NodeNeeds {
        text: "22.19 or newer",
        from: &[(22, 19)],
    }),
    brew: &[formula("pi-coding-agent")],
    own: Some(Own {
        marks: &["/.pi/agent/"],
        args: &["update"],
    }),
    by_hand: &[ByHand {
        marks: &["/node_modules/@mariozechner/pi-coding-agent/"],
        reason: "Pi has moved to another npm package, and this one gets no new versions. Remove it first, then install the new package.",
        command: Some("npm uninstall -g @mariozechner/pi-coding-agent && npm install -g --ignore-scripts @earendil-works/pi-coding-agent"),
    }],
    latest: Some(Source::Npm("@earendil-works/pi-coding-agent")),
    running: Some("Pi is running. The update can interrupt its sessions."),
    ..BASE
};

static HERDR: Tool = Tool {
    id: "herdr",
    name: "Herdr",
    binary: "herdr",
    group: ToolGroup::AgentEnvironment,
    description: "Runs several coding agents side by side in the terminal.",
    homepage: "https://herdr.dev",
    release_notes: "https://github.com/herdrdev/herdr/releases",
    install_help: "https://herdr.dev/docs/install/",
    brew: &[formula("herdr")],
    winget: Some("Herdr.Herdr"),
    scoop: Some(("Main", "herdr")),
    own: Some(Own {
        marks: &["/.local/bin/herdr$", "/programs/herdr/"],
        args: &["update"],
    }),
    terminal: &[
        (TargetOs::Linux, "curl -fsSL https://herdr.dev/install.sh | sh"),
        (TargetOs::MacOs, "curl -fsSL https://herdr.dev/install.sh | sh"),
        (TargetOs::Windows, "irm https://herdr.dev/install.ps1 | iex"),
    ],
    latest: github("herdrdev/herdr"),
    self_update: Some("Herdr shows new versions in its window, but does not install them."),
    running: Some("Herdr is running. Its servers keep the old version, and the agents in them, until they are started again."),
    ..BASE
};

static OPENCHAMBER: Tool = Tool {
    id: "openchamber",
    name: "OpenChamber",
    binary: "openchamber",
    group: ToolGroup::AgentEnvironment,
    description: "Window for OpenCode sessions. This is its command-line and web version.",
    homepage: "https://openchamber.dev",
    release_notes: "https://github.com/openchamber/openchamber/releases",
    install_help: "https://github.com/openchamber/openchamber/blob/main/packages/docs/content/docs/updates.mdx",
    npm: &["@openchamber/web"],
    node: Some(NodeNeeds {
        text: "24.14 or newer",
        from: &[(24, 14)],
    }),
    latest: Some(Source::Npm("@openchamber/web")),
    self_update: Some("The desktop app installs its own updates."),
    running: Some("OpenChamber is running. The update can interrupt its sessions."),
    ..BASE
};

static T3_CODE: Tool = Tool {
    id: "t3code",
    name: "T3 Code",
    binary: "t3",
    group: ToolGroup::AgentEnvironment,
    description: "Window for coding agents. This is its command, t3.",
    homepage: "https://t3.codes",
    release_notes: "https://github.com/pingdotgg/t3code/releases",
    install_help: "https://github.com/pingdotgg/t3code/blob/main/docs/user/updating.md",
    by_hand: &[ByHand {
        marks: &["/.t3/runtime/"],
        reason: "T3 Code asks before it restarts its background service, and that question cannot be answered in BeadSpec+.",
        command: Some("t3 update"),
    }],
    terminal: &[
        (TargetOs::Linux, "curl -fsSL https://t3.codes/install.sh | sh"),
        (TargetOs::MacOs, "curl -fsSL https://t3.codes/install.sh | sh"),
        (TargetOs::Windows, "irm https://t3.codes/install.ps1 | iex"),
    ],
    latest: Some(Source::Npm("t3")),
    self_update: Some("The desktop app installs its own updates."),
    running: Some("T3 Code is running. An update restarts its server, and running threads are paused."),
    process_marks: &["/t3 code", "/.t3/runtime/"],
    ..BASE
};

static PASEO: Tool = Tool {
    id: "paseo",
    name: "Paseo",
    binary: "paseo",
    group: ToolGroup::AgentEnvironment,
    description: "Runs coding agents and shows them on other devices. This is its command-line version.",
    homepage: "https://paseo.sh",
    release_notes: "https://github.com/getpaseo/paseo/releases",
    install_help: "https://paseo.sh/docs/installation",
    npm: &["@getpaseo/cli"],
    node: Some(NodeNeeds {
        text: "22.16 or newer",
        from: &[(22, 16)],
    }),
    latest: Some(Source::Npm("@getpaseo/cli")),
    self_update: Some("The desktop app installs its own updates."),
    running: Some("Paseo is running. Its server keeps the old version until it is started again, and the update can interrupt its agents."),
    ..BASE
};

static REX: Tool = Tool {
    id: "rex",
    name: "Rex",
    binary: "rex",
    group: ToolGroup::AgentEnvironment,
    description: "Terminal whose sessions run on a server.",
    homepage: "https://www.superlogical.com/rex",
    release_notes: "https://www.superlogical.com/rex/changelog",
    install_help: "https://www.superlogical.com/rex/docs/linux/upgrading",
    version_args: Some(&["version", "--json"]),
    distro: &[maker_package("rex")],
    by_hand: &[ByHand {
        marks: &["/winget/", "/rex server/"],
        reason: "The server of Rex has to be stopped before an update, which ends the programs in its sessions. If winget installed this copy, the command below updates it.",
        command: Some("winget upgrade --id Superlogical.RexServer --source rex"),
    }],
    self_update: Some("Rex for Mac installs its own updates."),
    running: Some("Rex is running. An update can end every program in its sessions."),
    ..BASE
};

static PARADEV: Tool = Tool {
    id: "paradev",
    name: "Paradev",
    binary: "paradev",
    group: ToolGroup::AgentEnvironment,
    description: "Runs coding agents in separate worktrees. This is its command.",
    homepage: "https://paradev.com",
    release_notes: "https://paradev.com/changelog",
    install_help: "https://docs.paradev.com/cli/getting-started",
    // Its commands can stop old services and rename `~/.superset`.
    version_args: None,
    brew: &[Brew {
        folder: "paradev",
        cask: false,
        name: "paradevai/tap/paradev",
        latest: Source::Github {
            repo: "ParadevAI/Paradev",
            prefix: "desktop-v",
        },
    }],
    by_hand: &[
        ByHand {
            marks: &["/superset/bin/"],
            reason: "BeadSpec+ does not start Paradev to read its version, so it could not check the result of an update.",
            command: Some("paradev update"),
        },
        ByHand {
            marks: &["/.paradev/bin/"],
            reason: "This command belongs to the Paradev app, which installs its own updates.",
            command: None,
        },
    ],
    terminal: &[
        (TargetOs::Linux, "curl -fsSL https://paradev.com/cli/install.sh | sh"),
        (TargetOs::MacOs, "curl -fsSL https://paradev.com/cli/install.sh | sh"),
    ],
    latest: Some(Source::Github {
        repo: "ParadevAI/Paradev",
        prefix: "desktop-v",
    }),
    self_update: Some("The desktop app installs its own updates."),
    running: Some("Paradev is running. The update can interrupt its agents."),
    process_marks: &["/paradev.app/", "superset-host"],
    ..BASE
};

static ORCA: Tool = Tool {
    id: "orca",
    name: "Orca",
    // GNOME's screen reader is called `orca`, and would begin to speak when it is started.
    // `agent_env::find::is_orca` tells them apart.
    binary: "orca-ide",
    binary_elsewhere: Some("orca"),
    group: ToolGroup::AgentEnvironment,
    description: "Runs several coding agents at once, each in a worktree of its own.",
    homepage: "https://orca.dev",
    release_notes: "https://github.com/stablyai/orca/releases",
    install_help: "https://orca.dev/docs/install",
    // The app itself is in `Applications`, so the path does not prove a copy from Homebrew.
    brew: &[Brew {
        folder: "orca",
        cask: true,
        name: "stablyai/orca/orca",
        latest: github_releases("stablyai/orca"),
    }],
    winget: Some("StablyAI.Orca"),
    by_hand: &[
        ByHand {
            marks: &["/orca.app/contents/resources/bin/orca$"],
            reason: "Orca installs its own updates: in Orca, open Settings > General > Updates. If Homebrew installed this copy, the command below updates it as well.",
            command: Some("brew upgrade --cask stablyai/orca/orca"),
        },
        // Its deb and rpm packages come from no repository, so apt and dnf find no update.
        ByHand {
            marks: &["/opt/orca/", "/opt/orca-ide/"],
            reason: "This copy came from a downloaded package. Orca shows new versions in its window, with the command that installs them.",
            command: None,
        },
        ByHand {
            marks: &["/programs/orca/resources/bin/", "/.local/bin/orca-ide$"],
            reason: "Orca installs its own updates: in Orca, open Settings > General > Updates.",
            command: None,
        },
    ],
    latest: github("stablyai/orca"),
    self_update: Some("Orca looks for new versions itself. Copies from a deb or rpm package are updated by hand."),
    running: Some("Orca is running. An update restarts it and can interrupt its agents."),
    process_marks: &["/orca.app/contents/macos/", "/opt/orca/", "/programs/orca/"],
    ..BASE
};

/// The page of the maker names winget, Homebrew and version managers as well.
static NODE: Tool = Tool {
    id: "node",
    name: "Node.js",
    binary: "node",
    group: ToolGroup::Requirement,
    description: "Runs OpenSpec, GitNexus and other tools, and installs them with npm.",
    homepage: "https://nodejs.org",
    release_notes: "https://github.com/nodejs/node/releases",
    install_help: "https://nodejs.org/en/download",
    brew: &[formula("node"), formula("node@24"), formula("node@22")],
    winget: Some("OpenJS.NodeJS.LTS"),
    scoop: Some(("Main", "nodejs-lts")),
    distro: &[Distro {
        name: "nodejs",
        only_from: Some("nodesource.com"),
    }],
    by_hand: &[
        ByHand {
            marks: &["/.nvm/"],
            reason: "This copy came from nvm, which has a separate folder for each version. Tools from npm have to be installed again for a new version.",
            command: Some("nvm install --lts"),
        },
        ByHand {
            marks: &["/fnm/", "/fnm_multishells/"],
            reason: "This copy came from fnm, which has a separate folder for each version. Tools from npm have to be installed again for a new version.",
            command: Some("fnm install --lts"),
        },
        ByHand {
            marks: &["/.volta/"],
            reason: "This copy came from Volta.",
            command: Some("volta install node"),
        },
        ByHand {
            marks: &["=/usr/local/bin/node"],
            reason: "This copy came from the installer of nodejs.org, which needs an administrator password. Download the current installer there.",
            command: None,
        },
    ],
    latest: Some(Source::NodeLts),
    running: Some("Programs that use Node.js are running, such as coding agents. The update can interrupt them."),
    ..BASE
};

static GIT: Tool = Tool {
    id: "git",
    name: "Git",
    binary: "git",
    group: ToolGroup::Requirement,
    description: "Keeps the history of the project. Beads, Gas City and the Code changes tab use it.",
    homepage: "https://git-scm.com",
    release_notes: "https://github.com/git/git/tree/master/Documentation/RelNotes",
    install_help: "https://git-scm.com/downloads",
    brew: &[formula("git")],
    winget: Some("Git.Git"),
    scoop: Some(("Main", "git")),
    distro: &[Distro {
        name: "git",
        only_from: Some("git-core"),
    }],
    by_hand: &[ByHand {
        marks: &["=/usr/bin/git", "/commandlinetools/", "/xcode.app/"],
        reason: "This copy belongs to Apple's command line tools. macOS updates it in System Settings > General > Software Update.",
        command: None,
    }],
    terminal: &[(TargetOs::MacOs, "xcode-select --install")],
    ..BASE
};

static HOMEBREW: Tool = Tool {
    id: "brew",
    name: "Homebrew",
    binary: "brew",
    group: ToolGroup::Requirement,
    description:
        "Installs Gas City with the programs it needs, and many other tools. For macOS and Linux.",
    homepage: "https://brew.sh",
    release_notes: "https://github.com/Homebrew/brew/releases",
    install_help: "https://docs.brew.sh/Installation",
    self_update: Some("Homebrew updates itself when it installs or updates a tool."),
    ..BASE
};

impl ToolId {
    pub const ALL: [Self; 22] = [
        Self::Bd,
        Self::Openspec,
        Self::Gc,
        Self::Gitnexus,
        Self::Dolt,
        Self::Ruflo,
        Self::Gh,
        Self::ClaudeCode,
        Self::Codex,
        Self::Opencode,
        Self::Antigravity,
        Self::Pi,
        Self::Herdr,
        Self::Openchamber,
        Self::T3code,
        Self::Paseo,
        Self::Rex,
        Self::Paradev,
        Self::Orca,
        Self::Brew,
        Self::Git,
        Self::Node,
    ];

    pub fn tool(self) -> &'static Tool {
        match self {
            Self::Bd => &BEADS,
            Self::Openspec => &OPENSPEC,
            Self::Gc => &GAS_CITY,
            Self::Gitnexus => &GITNEXUS,
            Self::Dolt => &DOLT,
            Self::Ruflo => &RUFLO,
            Self::Gh => &GH,
            Self::ClaudeCode => &CLAUDE_CODE,
            Self::Codex => &CODEX,
            Self::Opencode => &OPENCODE,
            Self::Antigravity => &ANTIGRAVITY,
            Self::Pi => &PI,
            Self::Herdr => &HERDR,
            Self::Openchamber => &OPENCHAMBER,
            Self::T3code => &T3_CODE,
            Self::Paseo => &PASEO,
            Self::Rex => &REX,
            Self::Paradev => &PARADEV,
            Self::Orca => &ORCA,
            Self::Brew => &HOMEBREW,
            Self::Git => &GIT,
            Self::Node => &NODE,
        }
    }

    pub fn as_str(self) -> &'static str {
        self.tool().id
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        let wanted = raw.trim();
        Self::ALL
            .into_iter()
            .find(|id| id.as_str() == wanted)
            .ok_or_else(|| format!("Unknown tool '{wanted}'."))
    }
}

#[cfg(test)]
mod tests {
    use super::super::plan::{build_plan, TargetPlatform};
    use super::super::ToolActionKind;
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn every_tool_is_complete_and_has_its_own_id() {
        let ids: HashSet<_> = ToolId::ALL.iter().map(|id| id.as_str()).collect();
        assert_eq!(ids.len(), ToolId::ALL.len());
        for id in ToolId::ALL {
            let tool = id.tool();
            assert_eq!(ToolId::parse(tool.id), Ok(id));
            for text in [tool.name, tool.binary, tool.description] {
                assert!(!text.is_empty(), "{}", tool.id);
            }
            for url in [tool.homepage, tool.release_notes, tool.install_help] {
                assert!(url.starts_with("https://"), "{}: {url}", tool.id);
            }
            let marks = tool.own.iter().flat_map(|own| own.marks);
            let marks = marks.chain(tool.by_hand.iter().flat_map(|hand| hand.marks));
            for mark in marks {
                assert_eq!(*mark, mark.to_ascii_lowercase());
            }
            // What runs for longer can be interrupted, so it needs a warning.
            if matches!(tool.group, ToolGroup::Agent | ToolGroup::AgentEnvironment) {
                assert!(tool.running.is_some(), "{}", tool.id);
            }
        }
    }

    #[test]
    fn a_tool_fits_the_versions_of_nodejs_that_its_maker_names() {
        let fits = |id: ToolId, node: &str| {
            let needs = id.tool().node.as_ref().unwrap();
            needs.fits(&super::super::version::parse_version(node).unwrap())
        };
        for (id, node, expected) in [
            (ToolId::Openspec, "18.19.1", false),
            (ToolId::Openspec, "22.19.0", false),
            (ToolId::Openspec, "22.20.0", true),
            (ToolId::Openspec, "24.0.0", true),
            // 22.18 or 24.11 and newer leaves out all of 23.
            (ToolId::Gitnexus, "22.18.0", true),
            (ToolId::Gitnexus, "23.9.0", false),
            (ToolId::Gitnexus, "24.10.0", false),
            (ToolId::Gitnexus, "26.0.0", true),
        ] {
            assert_eq!(fits(id, node), expected, "{id:?} {node}");
        }
    }

    /// The pages about agent environments name these commands in their steps.
    #[test]
    fn the_pages_about_environments_have_the_same_commands() {
        let facts = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../src/lib/agentEnvironments/facts.ts"
        );
        let facts = std::fs::read_to_string(facts).unwrap();
        for id in [ToolId::Herdr, ToolId::Orca] {
            let mac = TargetPlatform::new(TargetOs::MacOs, "arm64");
            let brew = ["brew".to_owned()];
            let plan = build_plan(id, ToolActionKind::Install, &mac, &brew, None, None).plan;
            assert!(plan.supported);
            let command = format!("text: '{}'", plan.command_preview);
            assert!(facts.contains(&command), "{command}");
        }
    }

    #[test]
    fn beads_is_tested_with_the_version_that_the_tests_install() {
        let script = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../scripts/test-data/install-tools.ts"
        );
        let script = std::fs::read_to_string(script).unwrap();
        assert!(script.contains(&format!("/beads/releases/download/v{TESTED_BEADS}/")));
    }
}
