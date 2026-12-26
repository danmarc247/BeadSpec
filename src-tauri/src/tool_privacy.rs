//! Keeps the tools that BeadSpec+ starts from sending usage statistics or asking for updates.
//!
//! Only the command that BeadSpec+ starts gets these variables, together with the programs that
//! the command starts itself, such as the database server of `bd`. The settings of the user and
//! the commands in their own terminal stay as they are. Programs that the user opens from
//! BeadSpec+, such as an agent environment, do not get them.

/// Every switch is in the documentation or the source of its tool.
pub(crate) const OPT_OUT: [(&str, &str); 21] = [
    // The shared convention: bd, gc, gh, openspec, bun, and the install script in GitNexus.
    ("DO_NOT_TRACK", "1"),
    // bd sends the names of its commands to gastownhall-eventsapi.com.
    ("BD_DISABLE_METRICS", "1"),
    // Dolt sends the kinds of its commands to eventsapi.dolthub.com, its server a daily sign
    // of life, and the copy of Dolt inside bd one event a day.
    ("DOLT_DISABLE_EVENT_FLUSH", "1"),
    ("DOLT_EVENTS_EMITTER", "null"),
    ("DOLT_METRICS_DISABLED", "1"),
    ("DOLT_DISABLE_VERSION_CHECKS", "1"),
    ("OPENSPEC_TELEMETRY", "0"),
    ("OPENSPEC_NO_UPDATE_CHECK", "1"),
    ("GC_DISABLE_USAGE_METRICS", "1"),
    ("GITNEXUS_NO_UPDATE_NOTIFIER", "1"),
    // Counts installs of GitNexus.
    ("SCARF_ANALYTICS", "false"),
    ("RUFLO_FUNNEL", "0"),
    ("CLAUDE_FLOW_AUTO_UPDATE", "false"),
    // Goes before DO_NOT_TRACK in gh, so a value from the user's shell would win without it.
    ("GH_TELEMETRY", "false"),
    ("GH_NO_UPDATE_NOTIFIER", "1"),
    ("HOMEBREW_NO_ANALYTICS", "1"),
    ("NPM_CONFIG_UPDATE_NOTIFIER", "false"),
    // Coding agents spawned by BeadSpec+ (Claude Code, OpenCode, etc.).
    ("DISABLE_TELEMETRY", "1"),
    ("DISABLE_ERROR_REPORTING", "1"),
    ("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1"),
    ("OPENCODE_DISABLE_AUTOUPDATE", "1"),
];

/// Variables that `gc metrics` inspects to report the user's own usage-report setting.
pub(crate) const GC_METRICS_VARS: [&str; 2] = ["DO_NOT_TRACK", "GC_DISABLE_USAGE_METRICS"];

pub(crate) trait WithoutStatistics {
    /// Call this before the command gets variables of its own, so that those win.
    fn without_statistics(&mut self) -> &mut Self;

    /// Restores the parent process's values for `names`, so a command that inspects the user's
    /// own setting (such as `gc metrics`) sees it unchanged.
    fn keep_user_env(&mut self, names: &[&str]) -> &mut Self;
}

impl WithoutStatistics for tokio::process::Command {
    fn without_statistics(&mut self) -> &mut Self {
        self.envs(OPT_OUT)
    }

    fn keep_user_env(&mut self, names: &[&str]) -> &mut Self {
        for name in names {
            match std::env::var_os(name) {
                Some(value) => {
                    self.env(name, value);
                }
                None => {
                    self.env_remove(name);
                }
            }
        }
        self
    }
}

impl WithoutStatistics for std::process::Command {
    fn without_statistics(&mut self) -> &mut Self {
        self.envs(OPT_OUT)
    }

    fn keep_user_env(&mut self, names: &[&str]) -> &mut Self {
        for name in names {
            match std::env::var_os(name) {
                Some(value) => {
                    self.env(name, value);
                }
                None => {
                    self.env_remove(name);
                }
            }
        }
        self
    }
}

/// `NAME=value` for `env`, which starts a program on another computer or in WSL. Those do not
/// get the variables of this process.
pub(crate) fn assignments() -> impl Iterator<Item = String> {
    OPT_OUT
        .iter()
        .map(|(name, value)| format!("{name}={value}"))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::bd::runner::{spawn_managed, spawn_managed_keeping};
    use std::time::Duration;

    fn assert_all_set(environment: &[u8]) {
        let text = String::from_utf8_lossy(environment);
        let lines: Vec<&str> = text.lines().collect();
        for assignment in assignments() {
            assert!(
                lines.contains(&&*assignment),
                "{assignment} is not in {text}"
            );
        }
    }

    #[tokio::test]
    async fn a_tool_on_this_computer_gets_every_switch() {
        let folder = std::env::temp_dir();
        let limit = Duration::from_secs(60);
        let output = spawn_managed("env", &[], &folder, limit, &[]).await;
        assert_all_set(&output.unwrap().stdout);

        let own = [("DOLT_EVENTS_EMITTER", "logger")];
        let output = spawn_managed("env", &[], &folder, limit, &own).await;
        let output = String::from_utf8(output.unwrap().stdout).unwrap();
        assert!(output.contains("DOLT_EVENTS_EMITTER=logger\n"));

        let kept =
            spawn_managed_keeping("env", &[], &folder, limit, &[], &GC_METRICS_VARS, 1_048_576)
                .await;
        let kept = String::from_utf8(kept.unwrap().stdout).unwrap();
        assert!(kept.contains("BD_DISABLE_METRICS=1\n"));
        for name in GC_METRICS_VARS {
            let expected = std::env::var(name).ok().map(|v| format!("{name}={v}"));
            let actual = kept
                .lines()
                .find(|line| line.starts_with(&format!("{name}=")))
                .map(str::to_owned);
            assert_eq!(actual, expected, "{name}");
        }
    }

    #[test]
    fn a_tool_on_an_ssh_host_gets_every_switch() {
        let command = crate::ssh::remote_command("/", &["env"]).unwrap();
        let output = std::process::Command::new("sh")
            .args(["-c", &command])
            .output()
            .unwrap();
        assert_all_set(&output.stdout);
    }

    #[test]
    fn a_tool_in_wsl_gets_every_switch() {
        let argv = crate::wsl::wsl_exec_argv("Ubuntu", "/bin/sh", &["-c", "env"]).unwrap();
        assert_eq!(argv[..3], ["-d", "Ubuntu", "--exec"]);
        let output = std::process::Command::new(&argv[3])
            .args(&argv[4..])
            .output()
            .unwrap();
        assert_all_set(&output.stdout);
    }
}
