//! New agents, and the reminders that wait for the ones there are.
use super::operations::target;
use super::read::time;
use super::*;
use reqwest::Method;
use serde_json::json;
use std::io::Write;

const MAX_PROMPT: usize = 256 * 1024;
const MAX_REMINDERS: usize = 200;

impl GasCity {
    /// Adds an agent. gc 1.5.3 has no single call for the prompt and the provider together, so
    /// the agent stays paused until both are set.
    pub async fn create_agent(&self, city_path: &str, new: &NewAgent) -> Result<(), String> {
        let agent = target(&new.name)?;
        if agent.contains('/') {
            return Err("Enter the name without a rig. New agents belong to the city.".into());
        }
        let provider = match new.provider.trim() {
            "" => None,
            provider => Some(target(provider)?),
        };
        let prompt = new.prompt.trim();
        if prompt.len() > MAX_PROMPT || prompt.contains('\0') {
            return Err("The instructions are too long.".into());
        }
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        if !city.still_runs().await {
            return Err("The city is no longer running.".into());
        }
        let mut args = vec!["agent", "add", "--name", agent, "--suspended", "--json"];
        // gc copies the file into the folder of the agent.
        let file = (!prompt.is_empty())
            .then(|| prompt_file(prompt))
            .transpose()?;
        let path = file
            .as_ref()
            .map(|file| file.path().to_string_lossy().into_owned());
        if let Some(path) = &path {
            args.extend(["--prompt-template", path]);
        }
        city.host
            .gc_json(city.gc.as_deref(), Some(&city.files.path), &args)
            .await
            .map_err(|failure| failure.message)?;
        // Also when nothing else is set: gc lists the agent once it has read its settings again.
        let mut change = json!({ "suspended": new.paused });
        if let Some(provider) = provider {
            change["provider"] = json!(provider);
        }
        api.change(Method::PATCH, name, &["agent", agent], &[], Some(&change))
            .await
            .map(drop)
            .map_err(|error| {
                format!(
                    "{agent} was added and is paused, but its settings were not saved: {}",
                    error.message
                )
            })
    }

    /// Messages that wait until a session can read them, and those that never arrived.
    /// Reads a file of the city, so it starts nothing.
    pub async fn reminders(&self, city_path: &str) -> Result<CityReminders, String> {
        let city = self.open(city_path).await?;
        let path = detect::join(&city.files.path, ".gc/nudges/state.json");
        let file = city.host.read_files(&[path]).await?.pop().flatten();
        let queue: Value = match &file {
            Some(text) => serde_json::from_str(text)
                .map_err(|error| format!("The list of reminders could not be read: {error}"))?,
            // gc writes the file with the first reminder.
            None => Value::Null,
        };
        let mut reminders: Vec<_> = [
            ("dead", ReminderState::Failed),
            ("in_flight", ReminderState::Sending),
            ("pending", ReminderState::Waiting),
        ]
        .into_iter()
        .flat_map(|(key, state)| {
            list(&queue, key)
                .iter()
                .filter_map(move |row| reminder(row, state))
        })
        .collect();
        let truncated = reminders.len() > MAX_REMINDERS;
        reminders.truncate(MAX_REMINDERS);
        Ok(CityReminders {
            reminders,
            truncated,
        })
    }
}

fn prompt_file(prompt: &str) -> Result<tempfile::NamedTempFile, String> {
    let problem = |error: std::io::Error| format!("The instructions could not be saved: {error}");
    let mut file = tempfile::Builder::new()
        .prefix("beadspec-prompt-")
        .suffix(".md")
        .tempfile()
        .map_err(problem)?;
    file.write_all(prompt.as_bytes()).map_err(problem)?;
    file.write_all(b"\n").map_err(problem)?;
    file.flush().map_err(problem)?;
    Ok(file)
}

fn reminder(row: &Value, state: ReminderState) -> Option<CityReminder> {
    Some(CityReminder {
        id: text(row, "id")?,
        state,
        agent: text(row, "agent").unwrap_or_default(),
        session_id: text(row, "session_id"),
        text: text(row, "message").unwrap_or_default(),
        created_at: time(row, "created_at"),
        deliver_after: time(row, "deliver_after"),
        expires_at: time(row, "expires_at"),
        attempts: number(row, "attempts").unwrap_or(0),
        problem: text(row, "last_error"),
    })
}
