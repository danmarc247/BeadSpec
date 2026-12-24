//! Work for agents from Slack, Discord and GitHub: looks at what is set up, stores the tokens and runs
//! the commands that the user confirmed.
//!
//! Rules this module keeps:
//! - The tokens of Slack go into one file on the computer of the city, as input of a shell. They are never
//!   an argument, never in a log and never sent back to the window.
//! - Values and agents that Gas City's background service has already are kept.
mod discord;
mod facts;
mod github;
mod log;
pub mod model;
mod plan;
mod script;

use crate::bd::runner::{spawn_managed_full, ManagedOutput};
use crate::tools::exec::clean_output;
use crate::tools::probe::{local_path, TargetEnvironment, TARGET_PATH_SCRIPT};
use crate::wsl::quote_posix;
use facts::Facts;
use model::*;
use plan::Plan;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::sync::Mutex;

const LOOK_TIMEOUT: Duration = Duration::from_secs(60);
/// Adding the pack downloads its repository.
const CHANGE_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const OUTPUT_LIMIT: usize = 4 * 1024 * 1024;

/// Tests replace the home folder and the search path.
#[derive(Debug, Default)]
pub struct Chat {
    home: Option<PathBuf>,
    path: Option<String>,
    /// Two changes at the same time would write the same files.
    changing: Mutex<()>,
}

/// A credential that cannot be printed by accident.
#[derive(Clone, Default)]
struct Secret(String);

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(hidden)")
    }
}

impl Secret {
    /// None for an empty field, which keeps the stored value.
    fn read(text: &str, prefix: &str, problem: &str) -> Result<Option<Self>, String> {
        let text = text.trim();
        if text.is_empty() {
            return Ok(None);
        }
        let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.');
        if text.starts_with(prefix)
            && (prefix.len() + 8..=512).contains(&text.len())
            && text.chars().all(plain)
        {
            Ok(Some(Self(text.to_owned())))
        } else {
            Err(problem.into())
        }
    }
}

fn workspace_id(text: &str) -> Result<Option<String>, String> {
    let text = text.trim();
    let valid = text.starts_with('T')
        && (6..=32).contains(&text.len())
        && text
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    match text {
        "" => Ok(None),
        _ if valid => Ok(Some(text.to_owned())),
        _ => Err("A workspace ID starts with T and has only capital letters and digits.".into()),
    }
}

fn environment_label(target: &TargetEnvironment) -> String {
    match target {
        TargetEnvironment::Local => "This computer".into(),
        TargetEnvironment::Wsl(wsl) => format!("WSL · {}", wsl.distro),
        TargetEnvironment::Ssh(ssh) => format!("SSH · {}", ssh.host_label()),
    }
}

/// The folder of the city, as the computer that has it names it.
fn folder<'a>(target: &'a TargetEnvironment, city_path: &'a str) -> &'a str {
    match target {
        TargetEnvironment::Local => city_path,
        TargetEnvironment::Wsl(wsl) => &wsl.linux_path,
        TargetEnvironment::Ssh(ssh) => &ssh.path,
    }
}

impl Chat {
    /// Runs a script on the computer of the city. The script is the input of the shell; the
    /// braces make the shell read all of it before a program in it could.
    async fn run(
        &self,
        target: &TargetEnvironment,
        city_path: &str,
        body: &str,
        limit: Duration,
    ) -> Result<ManagedOutput, String> {
        let set = format!(
            "city_path={}\nours={}\n",
            quote_posix(folder(target, city_path)),
            quote_posix(&script::NAMES.join(" ")),
        );
        let common = script::COMMON;
        let script = |kind: &str, path: &str| {
            format!(
                "{{\n{path}set -- {kind}\n{TARGET_PATH_SCRIPT}{set}{common}{body}\nexit\n}} </dev/null\n"
            )
        };
        match target {
            TargetEnvironment::Ssh(ssh) => {
                let remote = ssh.with_path("/")?;
                remote
                    .run_script(&script("ssh", ""), limit, OUTPUT_LIMIT)
                    .await
            }
            TargetEnvironment::Wsl(wsl) => {
                let script = script("wsl", &wsl.path_script().await);
                wsl.run_script_bytes(script.as_bytes(), limit, OUTPUT_LIMIT)
                    .await
            }
            TargetEnvironment::Local => {
                let path = match &self.path {
                    Some(path) => path.clone(),
                    None => local_path().to_string_lossy().into_owned(),
                };
                let mut env = vec![("PATH", path.as_str())];
                let home = self.home.as_ref().map(|home| home.to_string_lossy());
                if let Some(home) = &home {
                    env.extend([
                        ("HOME", home.as_ref()),
                        ("GC_HOME", ""),
                        ("XDG_CONFIG_HOME", ""),
                    ]);
                }
                spawn_managed_full(
                    "/bin/sh",
                    &[],
                    &std::env::temp_dir(),
                    limit,
                    &env,
                    OUTPUT_LIMIT,
                    Some(script("local", "").as_bytes()),
                )
                .await
                .map_err(|error| error.to_string())
            }
        }
    }

    async fn look(
        &self,
        target: &TargetEnvironment,
        city_path: &str,
        body: &str,
    ) -> Result<Vec<u8>, String> {
        let body = format!("{}{body}", script::PARTS);
        let output = self.run(target, city_path, &body, LOOK_TIMEOUT).await?;
        if output.exit_code != Some(0) || output.truncated {
            return Err(format!(
                "Could not look at the city: {}",
                clean_output(&String::from_utf8_lossy(&output.stderr))
            ));
        }
        Ok(output.stdout)
    }

    async fn facts(&self, target: &TargetEnvironment, city_path: &str) -> Result<Facts, String> {
        Facts::read(&self.look(target, city_path, script::INSPECT).await?)
    }

    async fn github(
        &self,
        target: &TargetEnvironment,
        city_path: &str,
    ) -> Result<github::GitHubFacts, String> {
        github::read(&self.look(target, city_path, script::INSPECT_GITHUB).await?)
    }

    /// What the GitHub pack of a city can do. Asks the pack, and starts nothing.
    pub async fn inspect_github(&self, city_path: &str) -> Result<GitHubSetup, String> {
        let target = supported(city_path)?;
        Ok(self.github(&target, city_path).await?.shown)
    }

    /// Reads files and asks `gc` for its configuration and services. Starts nothing.
    pub async fn inspect(&self, city_path: &str) -> Result<CityChat, String> {
        let target = TargetEnvironment::resolve(Some(city_path))?;
        let label = environment_label(&target);
        if cfg!(windows) && matches!(target, TargetEnvironment::Local) {
            return Ok(on_windows(city_path, label));
        }
        let facts = self.facts(&target, city_path).await?;
        Ok(facts.into_chat(city_path, label))
    }

    /// Stores the values for the Slack service. An empty field keeps the stored value.
    pub async fn save_values(
        &self,
        city_path: &str,
        bot_token: &str,
        app_token: &str,
        workspace: &str,
    ) -> Result<CityChat, String> {
        let bot = Secret::read(
            bot_token,
            "xoxb-",
            "This is not a bot token. A bot token starts with xoxb-.",
        )?;
        let app = Secret::read(
            app_token,
            "xapp-",
            "This is not an app-level token. An app-level token starts with xapp-.",
        )?;
        let workspace = workspace_id(workspace)?;
        let _change = self.changing.lock().await;
        let target = supported(city_path)?;
        let facts = self.facts(&target, city_path).await?;
        if facts.city_file.is_empty() {
            return Err("There is no city in this folder.".into());
        }
        facts.owns_values()?;
        let stored = &facts.values;
        if (bot.is_none() && !stored.bot_token)
            || (app.is_none() && !stored.app_token)
            || (workspace.is_none() && stored.workspace.is_none())
        {
            return Err("Fill in the bot token, the app-level token and the workspace ID.".into());
        }
        let mut lines = vec![
            ("GC_CITY_NAME", facts.city_name.clone()),
            ("GC_API_BASE_URL", facts.api.clone()),
        ];
        lines.extend(bot.map(|token| ("SLACK_BOT_TOKEN", token.0)));
        lines.extend(app.map(|token| ("SLACK_APP_TOKEN", token.0)));
        lines.extend(workspace.map(|id| ("SLACK_WORKSPACE_ID", id)));
        let body = store_script(&lines, &[]);
        self.change(&target, city_path, &body).await?;
        self.inspect(city_path).await
    }

    /// Deletes the stored values. Gas City's background service keeps them until it is changed.
    pub async fn delete_values(&self, city_path: &str) -> Result<CityChat, String> {
        let _change = self.changing.lock().await;
        let target = supported(city_path)?;
        self.facts(&target, city_path).await?.owns_values()?;
        self.change(&target, city_path, &store_script(&[], &script::NAMES))
            .await?;
        self.inspect(city_path).await
    }

    async fn change(
        &self,
        target: &TargetEnvironment,
        city_path: &str,
        body: &str,
    ) -> Result<String, String> {
        let output = self.run(target, city_path, body, CHANGE_TIMEOUT).await?;
        let text = printed(&output);
        if output.exit_code == Some(0) {
            Ok(text)
        } else if text.is_empty() {
            Err("The change failed without a message.".into())
        } else {
            Err(text)
        }
    }

    async fn plan(&self, city_path: &str, action: &ChatAction) -> Result<Plan, String> {
        let target = supported(city_path)?;
        if let ChatAction::Github { change } = action {
            let facts = self.github(&target, city_path).await?;
            return github::plan(&facts, folder(&target, city_path), change);
        }
        let facts = self.facts(&target, city_path).await?;
        plan::plan(&facts, folder(&target, city_path), action)
    }

    pub async fn preview(&self, city_path: &str, action: &ChatAction) -> Result<ChatPlan, String> {
        self.plan(city_path, action).await.map(|plan| plan.shown)
    }

    /// Runs the commands the user confirmed, and nothing else.
    pub async fn perform(
        &self,
        city_path: &str,
        action: &ChatAction,
        token: &str,
        confirmed_command: &str,
    ) -> Result<ChatResult, String> {
        let token = match action {
            ChatAction::Discord { change } if discord::needs_token(change) => {
                Secret::read(token, "", "This is not a bot token of Discord.")?
                    .ok_or("Enter the bot token.")?
            }
            _ => Secret::default(),
        };
        let _change = self
            .changing
            .try_lock()
            .map_err(|_| "Another change is still running. Wait until it has finished.")?;
        let plan = self.plan(city_path, action).await?;
        if plan.shown.command != confirmed_command {
            return Err(
                "Something changed since the command was shown. Nothing was run. Check again."
                    .into(),
            );
        }
        let target = supported(city_path)?;
        let script = format!("token={}\n{}", quote_posix(&token.0), plan.script);
        let output = self
            .run(&target, city_path, &script, CHANGE_TIMEOUT)
            .await?;
        let text = printed(&output);
        let succeeded = output.exit_code == Some(0);
        let message = if succeeded {
            plan.done
        } else {
            plan::explain(&text)
                .unwrap_or("The command failed.")
                .to_owned()
        };
        Ok(ChatResult {
            succeeded,
            message,
            output: text,
            chat: match action {
                ChatAction::Github { .. } => None,
                _ => self.inspect(city_path).await.ok(),
            },
        })
    }
}

fn printed(output: &ManagedOutput) -> String {
    let text = [&output.stdout, &output.stderr]
        .map(|bytes| String::from_utf8_lossy(bytes).trim().to_owned())
        .join("\n");
    clean_output(&text)
}

fn supported(city_path: &str) -> Result<TargetEnvironment, String> {
    let target = TargetEnvironment::resolve(Some(city_path))?;
    if cfg!(windows) && matches!(target, TargetEnvironment::Local) {
        return Err("Gas City needs Linux, macOS or WSL.".into());
    }
    Ok(target)
}

fn on_windows(city_path: &str, label: String) -> CityChat {
    let mut chat = Facts::default().into_chat(city_path, label);
    chat.blocker = Some(ChatBlocker::Windows);
    chat.city_name = Path::new(city_path)
        .file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
    chat
}

/// Shell lines that replace the given values and delete those in `delete`.
fn store_script(lines: &[(&str, String)], delete: &[&str]) -> String {
    let names: Vec<&str> = lines.iter().map(|(name, _)| *name).collect();
    let text: String = lines
        .iter()
        .map(|(name, value)| format!("{name}={value}\n"))
        .collect();
    format!(
        "{}replace={}\nlines={}\nstore || exit 1\n",
        script::STORE,
        quote_posix(&[&names, delete].concat().join(" ")),
        quote_posix(&text),
    )
}

#[cfg(test)]
mod tests;
