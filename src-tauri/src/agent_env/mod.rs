//! T3 Code, Paseo, Herdr, Rex, Paradev and OpenChamber: programs in which people run
//! coding agents. BeadSpec looks whether they are there and opens a project or an issue
//! in them when the user asks. It never installs, starts or changes them on its own.

pub mod find;
pub mod open;

use serde::{Deserialize, Serialize};

/// One program. Herdr is three: its terminal app and its desktop app do not share
/// agents, and the core only serves the desktop app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentApp {
    T3code,
    Paseo,
    HerdrTerminal,
    HerdrDesktop,
    HerdrCore,
    Rex,
    Paradev,
    Openchamber,
}

impl AgentApp {
    const ALL: [Self; 8] = [
        Self::T3code,
        Self::Paseo,
        Self::HerdrTerminal,
        Self::HerdrDesktop,
        Self::HerdrCore,
        Self::Rex,
        Self::Paradev,
        Self::Openchamber,
    ];

    /// The name of the command, which is also the key in the remote script's output.
    const fn command(self) -> &'static str {
        match self {
            Self::T3code => "t3",
            Self::Paseo => "paseo",
            Self::HerdrTerminal => "herdr",
            Self::HerdrDesktop => "herdr-app",
            Self::HerdrCore => "herdr-core",
            Self::Rex => "rex",
            Self::Paradev => "paradev",
            Self::Openchamber => "openchamber",
        }
    }

    const fn name(self) -> &'static str {
        match self {
            Self::T3code => "T3 Code",
            Self::Paseo => "Paseo",
            Self::HerdrTerminal => "Herdr in the terminal",
            Self::HerdrDesktop => "the Herdr desktop app",
            Self::HerdrCore => "herdr-core",
            Self::Rex => "Rex",
            Self::Paradev => "Paradev",
            Self::Openchamber => "OpenChamber",
        }
    }

    /// Whether the program may be asked for its version. The source of each `true` prints
    /// the version and ends, before it starts a server or touches a file.
    ///
    /// - herdr-core: its short name `hc` starts the core with any command.
    /// - Paradev: its commands can stop old services and rename `~/.superset`.
    const fn tells_version(self) -> bool {
        !matches!(self, Self::HerdrCore | Self::Paradev)
    }
}
